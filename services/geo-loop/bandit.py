"""
Stakeout GEO - Core bandit logic (Dual-UCB + contextual LinUCB)
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Dict, Optional, Sequence, Set, Tuple, Union

import numpy as np

FeatureVector = Union[np.ndarray, Sequence[float]]


@dataclass
class PolicyState:
    vertical_slug: str
    intent_class: str
    arm_key: str
    observation_count: int = 0
    mean_reward: float = 0.0
    prior_mean: float = 0.0
    prior_weight: float = 5.0
    explore_alpha: float = 0.35
    safety_breach_rate: float = 0.0
    # LinUCB matrices (optional)
    A: Optional[np.ndarray] = None  # d x d
    b: Optional[np.ndarray] = None  # d x 1
    theta: Optional[np.ndarray] = None


def dual_ucb_score(
    state: PolicyState,
    t: int,
    feature_vector: Optional[FeatureVector] = None,
    agent_prior_override: Optional[float] = None,
) -> float:
    """
    Agent2UCB (Algorithm 1) Dual-UCB score with optional contextual LinUCB.

    First UCB:
      U1_k = mu_bar_k + alpha * sqrt(log(t) / n_k)
    Second UCB (prior-regularized with pseudo-count n_aux = kappa):
      U2_k = (n_k * mu_bar_k + kappa * mu_agt_k) / (n_k + kappa)
             + alpha * sqrt(log(t) / (n_k + kappa))
    Score = min(U1_k, U2_k)

    When `agent_prior_override` is provided (per-page EEAT-R deficit prior),
    it blends 50/50 with the pooled vertical x intent `prior_mean` so cold-start
    pages benefit from both vertical priors and item-level deficits.
    """
    n = state.observation_count
    kappa = max(state.prior_weight, 0.0)
    mu_agt = (
        state.prior_mean
        if agent_prior_override is None
        else (
            agent_prior_override
            if state.prior_mean == 0.0
            else 0.5 * state.prior_mean + 0.5 * agent_prior_override
        )
    )
    log_t = math.log(max(t, 2))

    # Contextual LinUCB path when features and initialized matrices match
    if (
        feature_vector is not None
        and state.A is not None
        and state.theta is not None
    ):
        x = np.asarray(feature_vector, dtype=float).reshape(-1, 1)
        if x.shape[0] == state.A.shape[0]:
            try:
                a_inv_x = np.linalg.solve(state.A, x)
                variance = max(float((x.T @ a_inv_x).item()), 0.0)
            except np.linalg.LinAlgError:
                variance = 1.0
            lin_exploration = state.explore_alpha * math.sqrt(variance)
            if n == 0:
                return mu_agt + lin_exploration
            lin_mean = float((x.T @ state.theta).item())
            blended = (lin_mean * n + mu_agt * kappa) / (n + kappa)
            shrink = math.sqrt(n / (n + kappa)) if (n + kappa) > 0 else 1.0
            return min(lin_mean + lin_exploration, blended + lin_exploration * shrink)

    if n == 0:
        # Algorithm 1 cold start with auxiliary prior pseudo-count kappa
        denom = max(kappa, 1.0)
        return mu_agt + state.explore_alpha * math.sqrt(log_t / denom)

    # First UCB (pure empirical)
    empirical = state.mean_reward
    u1 = empirical + state.explore_alpha * math.sqrt(log_t / n)

    # Second UCB (prior-blended with tighter confidence radius sqrt(log t / (n + kappa)))
    blended_mean = (empirical * n + mu_agt * kappa) / (n + kappa)
    u2 = blended_mean + state.explore_alpha * math.sqrt(log_t / (n + kappa))

    return min(u1, u2)


def select_arm(
    states: Dict[str, PolicyState],
    t: int,
    feature_vector: Optional[FeatureVector] = None,
    vetoed_arms: Optional[Set[str]] = None,
    max_breach_rate: float = 0.15,
    min_breach_obs: int = 3,
    agent_priors: Optional[Dict[str, float]] = None,
) -> Tuple[Optional[str], Optional[float]]:
    """
    Pick the arm with the highest Dual-UCB score among safe, non-vetoed arms.
    Enforces a hard safety-prior constraint: any arm whose historical
    organic/EEAT breach rate exceeds `max_breach_rate` (after at least
    `min_breach_obs` observations) is hard-blocked so an exploratory UCB bonus
    can never push a risky rewrite onto a money page.
    Returns (None, None) if no eligible arm remains.
    """
    vetoed_arms = vetoed_arms or set()
    agent_priors = agent_priors or {}
    best_arm: Optional[str] = None
    best_score: Optional[float] = None

    for arm_key, state in states.items():
        if arm_key in vetoed_arms:
            continue
        if (
            state.observation_count >= min_breach_obs
            and state.safety_breach_rate > max_breach_rate
        ):
            continue
        score = dual_ucb_score(
            state,
            t,
            feature_vector=feature_vector,
            agent_prior_override=agent_priors.get(arm_key),
        )
        if best_score is None or score > best_score:
            best_score = score
            best_arm = arm_key

    return best_arm, best_score


def update_policy(
    state: PolicyState,
    reward: float,
    feature_vector: Optional[FeatureVector] = None,
) -> PolicyState:
    """Online update of mean reward (and LinUCB matrices if features provided)."""
    n = state.observation_count
    new_n = n + 1
    # Incremental mean
    new_mean = state.mean_reward + (reward - state.mean_reward) / new_n

    state.observation_count = new_n
    state.mean_reward = new_mean

    # Optional LinUCB update
    if feature_vector is not None:
        x = np.asarray(feature_vector, dtype=float).reshape(-1, 1)
        dim = x.shape[0]
        if state.A is None or state.b is None:
            state.A = np.eye(dim)
            state.b = np.zeros((dim, 1))
            state.theta = np.zeros((dim, 1))
        if state.A.shape[0] == dim:
            state.A = state.A + x @ x.T
            state.b = state.b + reward * x
            try:
                state.theta = np.linalg.solve(state.A, state.b)
            except np.linalg.LinAlgError:
                pass

    return state


def init_policy_state(
    vertical: str,
    intent: str,
    arm_key: str,
    prior_mean: float = 0.0,
    feature_dim: int = 0,
) -> PolicyState:
    state = PolicyState(
        vertical_slug=vertical,
        intent_class=intent,
        arm_key=arm_key,
        prior_mean=prior_mean,
    )
    if feature_dim > 0:
        state.A = np.eye(feature_dim)
        state.b = np.zeros((feature_dim, 1))
        state.theta = np.zeros((feature_dim, 1))
    return state
