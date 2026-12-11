"""
Stakeout GEO - Fast Loop (simulator + fidelity/grounding gate) and Slow Loop (DiD reward)
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Optional


@dataclass
class FastLoopResult:
    arm_key: str
    bge_m3_delta: float
    reranker_delta: float
    eeatr_delta: float
    safety_veto: bool
    veto_reason: Optional[str]
    passed_gate: bool
    calibrated_lift_pred: Optional[float] = None
    fidelity_pre: Optional[float] = None
    fidelity_post: Optional[float] = None
    attribution_delta: float = 0.0
    unverified_claim_count: int = 0
    nap_preserved: bool = True
    schema_preserved: bool = True
    pre_word_count: Optional[int] = None
    post_word_count: Optional[int] = None
    truncation_ratio: float = 0.0


def evaluate_fast_loop(
    arm_key: str,
    pre_maxsim: float,
    post_maxsim: float,
    pre_reranker: float,
    post_reranker: float,
    eeatr_delta: float,
    reranker_drop_threshold: float = 0.04,
    eeatr_drop_threshold: float = 0.08,
    fidelity_pre: Optional[float] = None,
    fidelity_post: Optional[float] = None,
    fidelity_floor: float = 0.85,
    fidelity_epsilon: float = 0.02,
    attribution_delta: float = 0.0,
    attribution_drop_threshold: float = 0.02,
    unverified_claim_count: int = 0,
    nap_preserved: bool = True,
    schema_preserved: bool = True,
    pre_word_count: Optional[int] = None,
    post_word_count: Optional[int] = None,
    max_truncation_ratio: float = 0.30,
    min_truncation_words: int = 25,
) -> FastLoopResult:
    """
    Phase 1: hard negative kill-gate + Fidelity, Attribution & Truncation Gate.
    Vetoes any candidate that:
      - breaks NAP consistency or drops existing structured schema (AGENTS.md Rule 4)
      - introduces unverified/hallucinated claims (unverified_claim_count > 0)
      - aggressively truncates copy (> 30% word-count drop on pages >= 25 words; Agent2UCB Table I guard)
      - violates faithfulness floor (< fidelity_floor) or regresses fidelity (> fidelity_epsilon)
      - regresses attribution accuracy (> attribution_drop_threshold)
      - drops BGE reranker score > 0.04 or regresses EEAT-R > 0.08 (AGENTS.md Rule 2)
    """
    maxsim_delta = post_maxsim - pre_maxsim
    reranker_delta = post_reranker - pre_reranker
    truncation_ratio = (
        round((pre_word_count - post_word_count) / pre_word_count, 4)
        if pre_word_count is not None and post_word_count is not None and pre_word_count > 0
        else 0.0
    )

    veto = False
    reason: Optional[str] = None

    if not nap_preserved:
        veto = True
        reason = "nap_consistency_violation"
    elif not schema_preserved:
        veto = True
        reason = "schema_preservation_violation"
    elif unverified_claim_count > 0:
        veto = True
        reason = f"unverified_claims_{unverified_claim_count}"
    elif (
        pre_word_count is not None
        and post_word_count is not None
        and pre_word_count >= min_truncation_words
        and truncation_ratio > max_truncation_ratio
    ):
        veto = True
        reason = f"word_count_truncation_gt_{int(max_truncation_ratio * 100)}pct"
    elif fidelity_post is not None and fidelity_post < fidelity_floor:
        veto = True
        reason = f"fidelity_below_floor_{fidelity_floor}"
    elif (
        fidelity_pre is not None
        and fidelity_post is not None
        and (fidelity_post - fidelity_pre) < -fidelity_epsilon
    ):
        veto = True
        reason = f"fidelity_regression_gt_{fidelity_epsilon}"
    elif attribution_delta < -attribution_drop_threshold:
        veto = True
        reason = f"attribution_regression_gt_{attribution_drop_threshold}"
    elif reranker_delta < -reranker_drop_threshold:
        veto = True
        reason = f"reranker_drop_gt_{reranker_drop_threshold}"
    elif eeatr_delta < -eeatr_drop_threshold:
        veto = True
        reason = "eeatr_regression"

    passed = not veto

    return FastLoopResult(
        arm_key=arm_key,
        bge_m3_delta=maxsim_delta,
        reranker_delta=reranker_delta,
        eeatr_delta=eeatr_delta,
        safety_veto=veto,
        veto_reason=reason,
        passed_gate=passed,
        fidelity_pre=fidelity_pre,
        fidelity_post=fidelity_post,
        attribution_delta=attribution_delta,
        unverified_claim_count=unverified_claim_count,
        nap_preserved=nap_preserved,
        schema_preserved=schema_preserved,
        pre_word_count=pre_word_count,
        post_word_count=post_word_count,
        truncation_ratio=truncation_ratio,
    )


def resolve_organic_drop(
    pre: Optional[Dict[str, float]] = None,
    post: Optional[Dict[str, float]] = None,
    organic_drop: Optional[float] = None,
) -> float:
    """
    Resolve organic position drop (positive = rank worsened, e.g. pos 3 -> pos 6 = +3.0).
    Uses explicit organic_drop when provided; otherwise derives from pre/post organic_pos.
    """
    if organic_drop is not None:
        return float(organic_drop)
    if pre and post and pre.get("organic_pos") is not None and post.get("organic_pos") is not None:
        return float(post["organic_pos"]) - float(pre["organic_pos"])
    return 0.0


def compute_composite_reward(
    pre_cite: float,
    post_cite: float,
    pre_prom: float,
    post_prom: float,
    pre_map: float,
    post_map: float,
    pre_turn2: float,
    post_turn2: float,
    comp_cite_delta: float = 0.0,
    organic_drop: Optional[float] = None,
    pre_organic_pos: Optional[float] = None,
    post_organic_pos: Optional[float] = None,
    weights: tuple = (0.45, 0.25, 0.15, 0.15),
    safety_lambda: float = 1.0,
) -> dict:
    """
    Difference-in-Differences composite reward.
    Organic drop (> 2.0 spots) applies a hard safety penalty.
    """
    resolved_drop = resolve_organic_drop(
        pre={"organic_pos": pre_organic_pos} if pre_organic_pos is not None else None,
        post={"organic_pos": post_organic_pos} if post_organic_pos is not None else None,
        organic_drop=organic_drop,
    )

    did_cite = (post_cite - pre_cite) - comp_cite_delta
    did_prom = post_prom - pre_prom
    did_map = post_map - pre_map
    did_turn2 = post_turn2 - pre_turn2

    w1, w2, w3, w4 = weights
    raw = w1 * did_cite + w2 * did_prom + w3 * did_map + w4 * did_turn2

    # Hard safety penalty
    organic_breach = resolved_drop > 2.0
    penalty = safety_lambda if organic_breach else 0.0
    composite = raw - penalty

    return {
        "did_aio_cite_lift": did_cite,
        "did_prominence_lift": did_prom,
        "organic_drop": resolved_drop,
        "organic_guardrail_breach": organic_breach,
        "composite_reward": composite,
    }
