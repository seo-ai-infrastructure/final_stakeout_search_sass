"""
Stakeout GEO - Worker with Postgres + Cloudflare AI + MAGEO-style Memory & Fidelity Gate
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Set

from bandit import dual_ucb_score, init_policy_state, select_arm, update_policy
from cloudflare_ai import score_candidates
from eeatr import compare_eeatr, compute_deficit_priors, score_eeatr
from db import (
    complete_context,
    create_context,
    get_active_lock,
    insert_fast_eval,
    insert_slow_reward,
    load_fast_eval_ops,
    load_policy_states,
    load_preference_profile,
    lock_context,
    promote_strategy_memory,
    retrieve_strategy_memory,
    save_policy_state,
    upsert_preference_profile,
)
from memory import PreferenceProfile, parse_edit_ops, should_promote_to_memory
from rewards import compute_composite_reward, evaluate_fast_loop


class ActiveLockError(RuntimeError):
    """Raised when an entity already has an active 14-day intervention lock."""

    def __init__(self, target_url: str, context_id: str, locked_until: Any):
        self.target_url = target_url
        self.context_id = str(context_id)
        self.locked_until = (
            locked_until.isoformat()
            if hasattr(locked_until, "isoformat")
            else str(locked_until)
        )
        super().__init__(
            f"Active 14-day lock on {target_url} (context_id={self.context_id}, locked_until={self.locked_until})"
        )


class StakeoutGeoWorker:
    def __init__(self):
        self._ensure_policy_seed()

    def _ensure_policy_seed(self):
        """Seed empty policy rows for known arms if missing (optional)."""
        pass

    # ------------------------------------------------------------------
    # Preference Profile + Hierarchical Strategy Memory (Pre-Planning)
    # ------------------------------------------------------------------
    def save_preference_profile(
        self,
        vertical_slug: str,
        intent_class: str,
        engine_id: str = "google_aio_mobile",
        sample_pins: int = 0,
        format_preferences: Optional[List[str]] = None,
        content_preferences: Optional[List[str]] = None,
        risk_constraints: Optional[List[str]] = None,
        style_preferences: Optional[List[str]] = None,
        citation_stats: Optional[Dict[str, Any]] = None,
        summary: str = "",
    ) -> Dict[str, Any]:
        profile = PreferenceProfile(
            vertical_slug=vertical_slug,
            intent_class=intent_class,
            engine_id=engine_id,
            sample_pins=sample_pins,
            format_preferences=format_preferences or [],
            content_preferences=content_preferences or [],
            risk_constraints=risk_constraints or [],
            style_preferences=style_preferences or [],
            citation_stats=citation_stats or {},
            summary=summary,
        )
        profile_id = upsert_preference_profile(profile)
        return {"profile_id": profile_id, **profile.to_dict()}

    def get_planning_context(
        self,
        vertical_slug: str,
        intent_class: str,
        arm_key: Optional[str] = None,
        engine_id: str = "google_aio_mobile",
        top_k: int = 5,
    ) -> Dict[str, Any]:
        """
        Retrieve empirical AIO Preference Profile, top verified 5G winning EditOps
        from hierarchical strategy memory, and current Dual-UCB arm rankings.
        """
        profile = load_preference_profile(vertical_slug, intent_class, engine_id=engine_id)
        memories = retrieve_strategy_memory(vertical_slug, intent_class, arm_key=arm_key, limit=top_k)
        states = load_policy_states(vertical_slug, intent_class)
        total_t = max(sum(s.observation_count for s in states.values()) + 1, 2)

        ranked_arms = sorted(
            [
                {
                    "arm_key": key,
                    "dual_ucb_score": round(dual_ucb_score(st, total_t), 4),
                    "mean_reward": round(st.mean_reward, 4),
                    "observation_count": st.observation_count,
                    "safety_breach_rate": round(st.safety_breach_rate, 4),
                }
                for key, st in states.items()
            ],
            key=lambda item: item["dual_ucb_score"],
            reverse=True,
        )

        return {
            "vertical_slug": vertical_slug,
            "intent_class": intent_class,
            "engine_id": engine_id,
            "preference_profile": profile.to_dict() if profile else None,
            "winning_strategies": [m.to_dict() for m in memories],
            "ranked_arms": ranked_arms,
        }

    # ------------------------------------------------------------------
    # Full evaluation cycle
    # ------------------------------------------------------------------
    def evaluate_and_select(
        self,
        target_url: str,
        target_query: str,
        vertical_slug: str,
        intent_class: str,
        pre_text: str,
        candidate_rewrites: List[Dict[str, Any]],
        baseline: Optional[Dict[str, float]] = None,
        gbp_place_id: Optional[str] = None,
        feature_vector: Optional[List[float]] = None,
    ) -> Dict[str, Any]:
        """
        1. Enforce single-arm 14-day lock on target_url / gbp_place_id
        2. Create context
        3. Run Fast Loop + Fidelity/Attribution/NAP/Schema Gate via Cloudflare AI (batched)
        4. Select best non-vetoed arm among evaluated candidates only
        5. Lock context for 14 days
        """
        existing_lock = get_active_lock(target_url, gbp_place_id=gbp_place_id)
        if existing_lock:
            raise ActiveLockError(
                target_url=target_url,
                context_id=existing_lock["context_id"],
                locked_until=existing_lock["locked_until"],
            )

        context_id = create_context(
            target_url=target_url,
            target_query=target_query,
            vertical_slug=vertical_slug,
            intent_class=intent_class,
            gbp_place_id=gbp_place_id,
            baseline=baseline,
            feature_vector=feature_vector,
        )

        passed_arms: List[str] = []
        vetoed: Set[str] = set()
        veto_reasons: Dict[str, str] = {}
        eval_ids: Dict[str, str] = {}

        post_texts = [cand["post_text"] for cand in candidate_rewrites]
        batch_scores = score_candidates(target_query, pre_text, post_texts)
        pre_eeatr_report = score_eeatr(pre_text, query=target_query)
        deficit_priors = compute_deficit_priors(
            pre_eeatr_report,
            arm_keys=[c["arm_key"] for c in candidate_rewrites],
        )
        eeatr_diffs: Dict[str, Dict[str, Any]] = {}

        for cand, (pre_ms, post_ms, pre_rr, post_rr) in zip(
            candidate_rewrites, batch_scores
        ):
            arm_key = cand["arm_key"]
            nap_ok = bool(cand.get("nap_preserved", True))
            schema_ok = bool(cand.get("schema_preserved", True))
            diff = compare_eeatr(
                pre_text,
                cand["post_text"],
                query=target_query,
                nap_preserved=nap_ok,
                schema_preserved=schema_ok,
            )
            eeatr_diffs[arm_key] = diff
            explicit_eeatr = cand.get("eeatr_delta")
            eeatr_delta = (
                float(explicit_eeatr)
                if explicit_eeatr is not None
                else float(diff["deltas"]["normalized_delta"])
            )
            edit_ops = parse_edit_ops(cand.get("edit_ops"))

            result = evaluate_fast_loop(
                arm_key=arm_key,
                pre_maxsim=pre_ms,
                post_maxsim=post_ms,
                pre_reranker=pre_rr,
                post_reranker=post_rr,
                eeatr_delta=eeatr_delta,
                fidelity_pre=cand.get("fidelity_pre"),
                fidelity_post=cand.get("fidelity_post"),
                attribution_delta=float(cand.get("attribution_delta", 0.0)),
                unverified_claim_count=int(cand.get("unverified_claim_count", 0)),
                nap_preserved=nap_ok,
                schema_preserved=schema_ok,
                pre_word_count=diff["pre_word_count"],
                post_word_count=diff["post_word_count"],
            )

            eval_id = insert_fast_eval(
                context_id,
                arm_key,
                result,
                {
                    "pre_maxsim": pre_ms,
                    "post_maxsim": post_ms,
                    "pre_reranker": pre_rr,
                    "post_reranker": post_rr,
                },
                edit_ops=edit_ops,
            )
            eval_ids[arm_key] = eval_id

            if result.passed_gate:
                passed_arms.append(arm_key)
            else:
                vetoed.add(arm_key)
                if result.veto_reason:
                    veto_reasons[arm_key] = result.veto_reason

        # Policy selection: strictly restrict to candidates that passed Fast Loop
        all_states = load_policy_states(vertical_slug, intent_class)
        feature_dim = len(feature_vector) if feature_vector else 0
        candidate_states = {}
        for arm in passed_arms:
            if arm in all_states:
                candidate_states[arm] = all_states[arm]
            else:
                candidate_states[arm] = init_policy_state(
                    vertical_slug, intent_class, arm, feature_dim=feature_dim
                )

        total_t = max(
            sum(s.observation_count for s in all_states.values()) + 1,
            2,
        )
        chosen, score = select_arm(
            candidate_states,
            t=total_t,
            feature_vector=feature_vector,
            vetoed_arms=vetoed,
            agent_priors=deficit_priors,
        )

        if chosen:
            lock_context(context_id, days=14)

        return {
            "context_id": context_id,
            "chosen_arm": chosen,
            "chosen_eval_id": eval_ids.get(chosen) if chosen else None,
            "eval_ids": eval_ids,
            "score": score,
            "passed": passed_arms,
            "vetoed": list(vetoed),
            "veto_reasons": veto_reasons,
            "deficit_priors": deficit_priors,
            "eeatr_diffs": eeatr_diffs,
        }

    def finalize_reward(
        self,
        context_id: str,
        arm_key: str,
        vertical_slug: str,
        intent_class: str,
        pre: Dict[str, float],
        post: Dict[str, float],
        comp_cite_delta: float = 0.0,
        organic_drop: Optional[float] = None,
        eval_id: Optional[str] = None,
        feature_vector: Optional[List[float]] = None,
        edit_ops: Optional[List[Dict[str, Any]]] = None,
    ) -> float:
        """
        Call after the 14-day window with real 5G telemetry.
        Updates Dual-UCB policy, marks context completed, and promotes winning
        EditOps into hierarchical strategy memory ONLY when real DiD lift is
        positive and organic guardrails were respected.
        """
        reward_data = compute_composite_reward(
            pre_cite=pre.get("cite", 0.0),
            post_cite=post.get("cite", 0.0),
            pre_prom=pre.get("prom", 0.0),
            post_prom=post.get("prom", 0.0),
            pre_map=pre.get("map", 0.0),
            post_map=post.get("map", 0.0),
            pre_turn2=pre.get("turn2", 0.0),
            post_turn2=post.get("turn2", 0.0),
            comp_cite_delta=comp_cite_delta,
            organic_drop=organic_drop,
            pre_organic_pos=pre.get("organic_pos"),
            post_organic_pos=post.get("organic_pos"),
        )
        reward_data["comp_cite_delta"] = comp_cite_delta

        insert_slow_reward(context_id, arm_key, eval_id, reward_data, pre, post)

        # Update policy
        states = load_policy_states(vertical_slug, intent_class)
        feature_dim = len(feature_vector) if feature_vector else 0
        if arm_key not in states:
            states[arm_key] = init_policy_state(
                vertical_slug, intent_class, arm_key, feature_dim=feature_dim
            )

        state = states[arm_key]
        old_n = state.observation_count
        update_policy(
            state,
            reward_data["composite_reward"],
            feature_vector=feature_vector,
        )
        breach_val = 1.0 if reward_data["organic_guardrail_breach"] else 0.0
        state.safety_breach_rate = (
            state.safety_breach_rate * old_n + breach_val
        ) / state.observation_count

        save_policy_state(state)

        # Promote verified winning EditOps into reusable hierarchical strategy memory
        if should_promote_to_memory(
            reward_data["composite_reward"],
            reward_data["organic_guardrail_breach"],
        ):
            ops_to_promote = parse_edit_ops(edit_ops)
            if not ops_to_promote and eval_id:
                ops_to_promote = load_fast_eval_ops(eval_id)
            if ops_to_promote:
                promote_strategy_memory(
                    vertical_slug=vertical_slug,
                    intent_class=intent_class,
                    arm_key=arm_key,
                    edit_ops=ops_to_promote,
                    composite_reward=reward_data["composite_reward"],
                    did_cite_lift=reward_data["did_aio_cite_lift"],
                    context_id=context_id,
                )

        complete_context(context_id)
        return reward_data["composite_reward"]


# ----------------------------------------------------------------------
# Example (requires DATABASE_URL + optional CF tokens)
# ----------------------------------------------------------------------
if __name__ == "__main__":
    worker = StakeoutGeoWorker()

    result = worker.evaluate_and_select(
        target_url="https://example.com/lakeland-plumber",
        target_query="emergency plumber lakeland fl",
        vertical_slug="plumbing",
        intent_class="emergency_service",
        pre_text="We fix pipes in Lakeland. Call us.",
        candidate_rewrites=[
            {
                "arm_key": "l2_proof_of_presence",
                "post_text": "Lakeland emergency plumber. We've completed 200+ jobs near Lake Mirror and the Polk Parkway. Licensed #CFC123456. Same-day service.",
                "eeatr_delta": 0.07,
                "fidelity_pre": 0.92,
                "fidelity_post": 0.94,
                "unverified_claim_count": 0,
                "nap_preserved": True,
                "schema_preserved": True,
                "edit_ops": [
                    {
                        "edit_type": "Evidence",
                        "target_span": "intro_h2",
                        "op_pattern": "inject_local_landmarks_and_license_id",
                        "rationale": "Anchors local proof-of-presence without altering NAP.",
                    }
                ],
            },
            {
                "arm_key": "l2_direct_answer_blocks",
                "post_text": "Need an emergency plumber in Lakeland FL? We arrive within 60 minutes. Average cost $150-400. Call now.",
                "eeatr_delta": 0.03,
            },
        ],
        baseline={"cite": 0.10, "prom": 0.20, "map": 0.15, "turn2": 0.25},
    )
    print(result)
