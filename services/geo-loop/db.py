"""
Stakeout GEO - Postgres persistence layer
Uses psycopg2. Connection string via DATABASE_URL env var.
"""
from __future__ import annotations

import os
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import numpy as np
import psycopg2
from psycopg2.extras import Json, RealDictCursor

from bandit import PolicyState
from memory import EditOp, PreferenceProfile, StrategyMemoryEntry, parse_edit_ops

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass


_PRISMA_ONLY_QUERY_PARAMS = frozenset({
    "pgbouncer",
    "connection_limit",
    "pool_timeout",
    "schema",
    "statement_cache_size",
})


def _sanitize_dsn(url: str) -> str:
    """Strip Prisma-only query params (e.g. pgbouncer=true) that libpq/psycopg2 reject."""
    if not url or "://" not in url:
        return url
    parts = urlsplit(url)
    if not parts.query:
        return url
    filtered = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in _PRISMA_ONLY_QUERY_PARAMS
    ]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(filtered), parts.fragment))


def _database_url() -> str:
    raw = os.getenv("DATABASE_URL") or os.getenv("DATABASE_URL_UNPOOLED") or "postgresql://localhost/stakeout"
    return _sanitize_dsn(raw)


@contextmanager
def get_conn():
    conn = psycopg2.connect(_database_url())
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_active_lock(
    target_url: str,
    gbp_place_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Return an active locked intervention context if one exists for the same
    target_url (or gbp_place_id), enforcing the single-arm 14-day window rule.
    """
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if gbp_place_id:
                cur.execute(
                    """
                    SELECT context_id, target_url, gbp_place_id, locked_until
                    FROM geo_intervention_contexts
                    WHERE status = 'locked'
                      AND locked_until > now()
                      AND (target_url = %s OR gbp_place_id = %s)
                    ORDER BY locked_until DESC
                    LIMIT 1
                    """,
                    (target_url, gbp_place_id),
                )
            else:
                cur.execute(
                    """
                    SELECT context_id, target_url, gbp_place_id, locked_until
                    FROM geo_intervention_contexts
                    WHERE status = 'locked'
                      AND locked_until > now()
                      AND target_url = %s
                    ORDER BY locked_until DESC
                    LIMIT 1
                    """,
                    (target_url,),
                )
            row = cur.fetchone()
            return dict(row) if row else None


def create_context(
    target_url: str,
    target_query: str,
    vertical_slug: str,
    intent_class: str,
    org_id: Optional[str] = None,
    gbp_place_id: Optional[str] = None,
    baseline: Optional[Dict[str, float]] = None,
    feature_vector: Optional[List[float]] = None,
) -> str:
    context_id = str(uuid.uuid4())
    baseline = baseline or {}

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO geo_intervention_contexts (
                    context_id, target_url, target_query, vertical_slug, intent_class,
                    org_id, gbp_place_id,
                    base_aio_cite_rate, base_aio_prominence, base_map_solv, base_turn2_retain,
                    base_organic_pos, feature_vector
                ) VALUES (
                    %s, %s, %s, %s, %s,
                    %s, %s,
                    %s, %s, %s, %s,
                    %s, %s
                )
                """,
                (
                    context_id,
                    target_url,
                    target_query,
                    vertical_slug,
                    intent_class,
                    org_id,
                    gbp_place_id,
                    baseline.get("cite"),
                    baseline.get("prom"),
                    baseline.get("map"),
                    baseline.get("turn2"),
                    baseline.get("organic_pos"),
                    feature_vector,
                ),
            )
    return context_id


def insert_fast_eval(
    context_id: str,
    arm_key: str,
    result: Any,  # FastLoopResult
    scores: Dict[str, float],
    edit_ops: Optional[List[EditOp]] = None,
) -> str:
    eval_id = str(uuid.uuid4())
    ops_payload = Json([op.to_dict() for op in edit_ops]) if edit_ops else None
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO geo_fast_loop_evals (
                    eval_id, context_id, arm_key,
                    bge_m3_maxsim_pre, bge_m3_maxsim_post,
                    bge_reranker_pre, bge_reranker_post,
                    eeatr_delta,
                    fidelity_pre, fidelity_post, attribution_delta,
                    unverified_claim_count, nap_preserved, schema_preserved,
                    edit_ops_json,
                    safety_veto, veto_reason, passed_gate
                ) VALUES (
                    %s, %s, %s,
                    %s, %s, %s, %s,
                    %s,
                    %s, %s, %s,
                    %s, %s, %s,
                    %s,
                    %s, %s, %s
                )
                """,
                (
                    eval_id,
                    context_id,
                    arm_key,
                    scores.get("pre_maxsim"),
                    scores.get("post_maxsim"),
                    scores.get("pre_reranker"),
                    scores.get("post_reranker"),
                    result.eeatr_delta,
                    getattr(result, "fidelity_pre", None),
                    getattr(result, "fidelity_post", None),
                    getattr(result, "attribution_delta", 0.0),
                    getattr(result, "unverified_claim_count", 0),
                    getattr(result, "nap_preserved", True),
                    getattr(result, "schema_preserved", True),
                    ops_payload,
                    result.safety_veto,
                    result.veto_reason,
                    result.passed_gate,
                ),
            )
    return eval_id


def load_fast_eval_ops(eval_id: str) -> List[EditOp]:
    """Load saved atomic EditOps for a Fast Loop eval so winners can be promoted after 14 days."""
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT edit_ops_json FROM geo_fast_loop_evals
                WHERE eval_id = %s
                """,
                (eval_id,),
            )
            row = cur.fetchone()
    if not row or not row.get("edit_ops_json"):
        return []
    return parse_edit_ops(row["edit_ops_json"])


def _deserialize_array(raw: Any) -> Optional[np.ndarray]:
    if raw is None:
        return None
    return np.asarray(raw, dtype=float)


def _serialize_array(arr: Optional[np.ndarray]) -> Any:
    if arr is None:
        return None
    return Json(arr.tolist())


def load_policy_states(vertical: str, intent: str) -> Dict[str, PolicyState]:
    states: Dict[str, PolicyState] = {}
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT * FROM geo_bandit_policy_state
                WHERE vertical_slug = %s AND intent_class = %s
                """,
                (vertical, intent),
            )
            rows = cur.fetchall()

    for row in rows:
        state = PolicyState(
            vertical_slug=row["vertical_slug"],
            intent_class=row["intent_class"],
            arm_key=row["arm_key"],
            observation_count=row["observation_count"],
            mean_reward=float(row["mean_empirical_rew"] or 0.0),
            prior_mean=float(row.get("prior_mean") or 0.0),
            prior_weight=float(row["prior_weight_kappa"] or 5.0),
            explore_alpha=float(row["explore_alpha"] or 0.35),
            safety_breach_rate=float(row["safety_breach_rate"] or 0.0),
            A=_deserialize_array(row.get("matrix_a_json")),
            b=_deserialize_array(row.get("vector_b_json")),
            theta=_deserialize_array(row.get("theta_hat_json")),
        )
        states[row["arm_key"]] = state
    return states


def save_policy_state(state: PolicyState):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO geo_bandit_policy_state (
                    vertical_slug, intent_class, arm_key,
                    observation_count, mean_empirical_rew,
                    prior_mean, prior_weight_kappa, explore_alpha,
                    safety_breach_rate,
                    matrix_a_json, vector_b_json, theta_hat_json,
                    updated_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now())
                ON CONFLICT (vertical_slug, intent_class, arm_key)
                DO UPDATE SET
                    observation_count = EXCLUDED.observation_count,
                    mean_empirical_rew = EXCLUDED.mean_empirical_rew,
                    prior_mean = EXCLUDED.prior_mean,
                    prior_weight_kappa = EXCLUDED.prior_weight_kappa,
                    explore_alpha = EXCLUDED.explore_alpha,
                    safety_breach_rate = EXCLUDED.safety_breach_rate,
                    matrix_a_json = EXCLUDED.matrix_a_json,
                    vector_b_json = EXCLUDED.vector_b_json,
                    theta_hat_json = EXCLUDED.theta_hat_json,
                    updated_at = now()
                """,
                (
                    state.vertical_slug,
                    state.intent_class,
                    state.arm_key,
                    state.observation_count,
                    state.mean_reward,
                    state.prior_mean,
                    state.prior_weight,
                    state.explore_alpha,
                    state.safety_breach_rate,
                    _serialize_array(state.A),
                    _serialize_array(state.b),
                    _serialize_array(state.theta),
                ),
            )


def insert_slow_reward(
    context_id: str,
    arm_key: str,
    eval_id: Optional[str],
    reward_data: Dict[str, Any],
    pre: Dict[str, float],
    post: Dict[str, float],
) -> str:
    reward_id = str(uuid.uuid4())
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO geo_slow_loop_rewards (
                    reward_id, context_id, eval_id, arm_key,
                    post_aio_cite_rate, post_aio_prominence,
                    post_map_solv, post_turn2_retain, post_organic_pos,
                    comp_aio_cite_delta,
                    did_aio_cite_lift, did_prominence_lift,
                    organic_guardrail_breach, composite_reward
                ) VALUES (
                    %s, %s, %s, %s,
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s
                )
                """,
                (
                    reward_id,
                    context_id,
                    eval_id,
                    arm_key,
                    post.get("cite"),
                    post.get("prom"),
                    post.get("map"),
                    post.get("turn2"),
                    post.get("organic_pos"),
                    reward_data.get("comp_cite_delta", 0),
                    reward_data.get("did_aio_cite_lift"),
                    reward_data.get("did_prominence_lift"),
                    reward_data.get("organic_guardrail_breach"),
                    reward_data.get("composite_reward"),
                ),
            )
    return reward_id


def lock_context(context_id: str, days: int = 14):
    until = datetime.now(timezone.utc) + timedelta(days=days)
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE geo_intervention_contexts
                SET status = 'locked', locked_until = %s
                WHERE context_id = %s
                """,
                (until, context_id),
            )


def complete_context(context_id: str):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE geo_intervention_contexts
                SET status = 'completed'
                WHERE context_id = %s
                """,
                (context_id,),
            )


# ----------------------------------------------------------------------
# Empirical Preference Profiles & Hierarchical Strategy Memory
# ----------------------------------------------------------------------
def upsert_preference_profile(profile: PreferenceProfile) -> str:
    profile_id = str(uuid.uuid4())
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO geo_preference_profiles (
                    profile_id, vertical_slug, intent_class, engine_id,
                    sample_pins, format_preferences, content_preferences,
                    risk_constraints, style_preferences, citation_stats_json,
                    summary, updated_at
                ) VALUES (
                    %s, %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, now()
                )
                ON CONFLICT (vertical_slug, intent_class, engine_id)
                DO UPDATE SET
                    sample_pins = EXCLUDED.sample_pins,
                    format_preferences = EXCLUDED.format_preferences,
                    content_preferences = EXCLUDED.content_preferences,
                    risk_constraints = EXCLUDED.risk_constraints,
                    style_preferences = EXCLUDED.style_preferences,
                    citation_stats_json = EXCLUDED.citation_stats_json,
                    summary = EXCLUDED.summary,
                    updated_at = now()
                RETURNING profile_id
                """,
                (
                    profile_id,
                    profile.vertical_slug,
                    profile.intent_class,
                    profile.engine_id,
                    profile.sample_pins,
                    Json(profile.format_preferences),
                    Json(profile.content_preferences),
                    Json(profile.risk_constraints),
                    Json(profile.style_preferences),
                    Json(profile.citation_stats),
                    profile.summary,
                ),
            )
            row = cur.fetchone()
    return str(row[0]) if row else profile_id


def load_preference_profile(
    vertical_slug: str,
    intent_class: str,
    engine_id: str = "google_aio_mobile",
) -> Optional[PreferenceProfile]:
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT * FROM geo_preference_profiles
                WHERE vertical_slug = %s AND intent_class = %s AND engine_id = %s
                """,
                (vertical_slug, intent_class, engine_id),
            )
            row = cur.fetchone()
    if not row:
        return None
    return PreferenceProfile(
        vertical_slug=row["vertical_slug"],
        intent_class=row["intent_class"],
        engine_id=row["engine_id"],
        sample_pins=int(row["sample_pins"] or 0),
        format_preferences=list(row.get("format_preferences") or []),
        content_preferences=list(row.get("content_preferences") or []),
        risk_constraints=list(row.get("risk_constraints") or []),
        style_preferences=list(row.get("style_preferences") or []),
        citation_stats=dict(row.get("citation_stats_json") or {}),
        summary=str(row.get("summary") or ""),
    )


def promote_strategy_memory(
    vertical_slug: str,
    intent_class: str,
    arm_key: str,
    edit_ops: List[EditOp],
    composite_reward: float,
    did_cite_lift: float,
    context_id: Optional[str] = None,
) -> int:
    """
    Promote verified 14-day winning EditOps into cross-client strategy memory.
    Updates incremental averages on conflict so recurring winners rise to the top.
    """
    if not edit_ops:
        return 0
    promoted = 0
    with get_conn() as conn:
        with conn.cursor() as cur:
            for op in edit_ops:
                if not op.op_pattern:
                    continue
                cur.execute(
                    """
                    INSERT INTO geo_strategy_memory (
                        memory_id, vertical_slug, intent_class, arm_key,
                        edit_type, target_span, op_pattern, rationale,
                        win_count, attempt_count, avg_composite_reward, avg_did_cite_lift,
                        last_context_id, promoted_at, updated_at
                    ) VALUES (
                        %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        1, 1, %s, %s,
                        %s, now(), now()
                    )
                    ON CONFLICT (vertical_slug, intent_class, arm_key, edit_type, target_span, op_pattern)
                    DO UPDATE SET
                        win_count = geo_strategy_memory.win_count + 1,
                        attempt_count = geo_strategy_memory.attempt_count + 1,
                        avg_composite_reward = (
                            geo_strategy_memory.avg_composite_reward * geo_strategy_memory.attempt_count + EXCLUDED.avg_composite_reward
                        ) / (geo_strategy_memory.attempt_count + 1),
                        avg_did_cite_lift = (
                            geo_strategy_memory.avg_did_cite_lift * geo_strategy_memory.attempt_count + EXCLUDED.avg_did_cite_lift
                        ) / (geo_strategy_memory.attempt_count + 1),
                        rationale = COALESCE(NULLIF(EXCLUDED.rationale, ''), geo_strategy_memory.rationale),
                        last_context_id = EXCLUDED.last_context_id,
                        updated_at = now()
                    """,
                    (
                        str(uuid.uuid4()),
                        vertical_slug,
                        intent_class,
                        arm_key,
                        op.edit_type,
                        op.target_span,
                        op.op_pattern,
                        op.rationale,
                        composite_reward,
                        did_cite_lift,
                        context_id,
                    ),
                )
                promoted += 1
    return promoted


def retrieve_strategy_memory(
    vertical_slug: str,
    intent_class: str,
    arm_key: Optional[str] = None,
    limit: int = 5,
) -> List[StrategyMemoryEntry]:
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if arm_key:
                cur.execute(
                    """
                    SELECT * FROM geo_strategy_memory
                    WHERE vertical_slug = %s AND intent_class = %s AND arm_key = %s
                    ORDER BY avg_composite_reward DESC, win_count DESC
                    LIMIT %s
                    """,
                    (vertical_slug, intent_class, arm_key, limit),
                )
            else:
                cur.execute(
                    """
                    SELECT * FROM geo_strategy_memory
                    WHERE vertical_slug = %s AND intent_class = %s
                    ORDER BY avg_composite_reward DESC, win_count DESC
                    LIMIT %s
                    """,
                    (vertical_slug, intent_class, limit),
                )
            rows = cur.fetchall()

    return [
        StrategyMemoryEntry(
            vertical_slug=row["vertical_slug"],
            intent_class=row["intent_class"],
            arm_key=row["arm_key"],
            edit_type=row["edit_type"],
            target_span=row["target_span"],
            op_pattern=row["op_pattern"],
            rationale=str(row.get("rationale") or ""),
            win_count=int(row["win_count"] or 0),
            attempt_count=int(row["attempt_count"] or 0),
            avg_composite_reward=float(row["avg_composite_reward"] or 0.0),
            avg_did_cite_lift=float(row["avg_did_cite_lift"] or 0.0),
            last_context_id=str(row["last_context_id"]) if row.get("last_context_id") else None,
        )
        for row in rows
    ]


def list_due_locked_contexts(limit: int = 50) -> List[Dict[str, Any]]:
    """
    Return locked intervention contexts whose 14-day attribution window has closed
    along with the passing Fast Loop eval (arm_key + eval_id) that won selection.
    """
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    c.context_id,
                    c.org_id,
                    c.gbp_place_id,
                    c.target_url,
                    c.target_query,
                    c.vertical_slug,
                    c.intent_class,
                    c.base_aio_cite_rate,
                    c.base_aio_prominence,
                    c.base_map_solv,
                    c.base_turn2_retain,
                    c.base_organic_pos,
                    c.feature_vector,
                    c.created_at,
                    c.locked_until,
                    e.eval_id,
                    e.arm_key
                FROM geo_intervention_contexts c
                LEFT JOIN LATERAL (
                    SELECT eval_id, arm_key
                    FROM geo_fast_loop_evals
                    WHERE context_id = c.context_id AND passed_gate = TRUE
                    ORDER BY evaluated_at DESC
                    LIMIT 1
                ) e ON TRUE
                WHERE c.status = 'locked'
                  AND c.locked_until IS NOT NULL
                  AND c.locked_until <= now()
                ORDER BY c.locked_until ASC
                LIMIT %s
                """,
                (limit,),
            )
            return [dict(r) for r in cur.fetchall()]


def get_geo_overview(
    vertical_slug: Optional[str] = None,
    intent_class: Optional[str] = None,
    limit: int = 12,
) -> Dict[str, Any]:
    """Read-only dashboard overview for Stakeout Office's GEO Control Loop panel."""
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            # Active 14-day locks
            cur.execute(
                """
                SELECT
                    c.context_id,
                    c.target_url,
                    c.target_query,
                    c.vertical_slug,
                    c.intent_class,
                    c.status,
                    c.created_at,
                    c.locked_until,
                    e.eval_id,
                    e.arm_key,
                    e.bge_m3_maxsim_pre,
                    e.bge_m3_maxsim_post,
                    e.bge_reranker_pre,
                    e.bge_reranker_post
                FROM geo_intervention_contexts c
                LEFT JOIN LATERAL (
                    SELECT eval_id, arm_key, bge_m3_maxsim_pre, bge_m3_maxsim_post,
                           bge_reranker_pre, bge_reranker_post
                    FROM geo_fast_loop_evals
                    WHERE context_id = c.context_id AND passed_gate = TRUE
                    ORDER BY evaluated_at DESC
                    LIMIT 1
                ) e ON TRUE
                WHERE c.status = 'locked'
                ORDER BY c.locked_until ASC
                LIMIT %s
                """,
                (limit,),
            )
            active_locks = [dict(r) for r in cur.fetchall()]

            # Recent Fast Loop evaluations
            cur.execute(
                """
                SELECT
                    e.eval_id,
                    e.context_id,
                    e.arm_key,
                    c.target_url,
                    c.target_query,
                    c.vertical_slug,
                    c.intent_class,
                    e.bge_m3_maxsim_pre,
                    e.bge_m3_maxsim_post,
                    e.bge_reranker_pre,
                    e.bge_reranker_post,
                    e.eeatr_delta,
                    e.fidelity_post,
                    e.unverified_claim_count,
                    e.nap_preserved,
                    e.schema_preserved,
                    e.safety_veto,
                    e.veto_reason,
                    e.passed_gate,
                    e.evaluated_at
                FROM geo_fast_loop_evals e
                JOIN geo_intervention_contexts c ON c.context_id = e.context_id
                ORDER BY e.evaluated_at DESC
                LIMIT %s
                """,
                (limit,),
            )
            recent_evals = [dict(r) for r in cur.fetchall()]

            # Recent Slow Loop 14-day DiD rewards
            cur.execute(
                """
                SELECT
                    r.reward_id,
                    r.context_id,
                    r.arm_key,
                    c.target_url,
                    c.target_query,
                    c.vertical_slug,
                    c.intent_class,
                    r.did_aio_cite_lift,
                    r.did_prominence_lift,
                    r.organic_guardrail_breach,
                    r.composite_reward,
                    r.finalized_at
                FROM geo_slow_loop_rewards r
                JOIN geo_intervention_contexts c ON c.context_id = r.context_id
                ORDER BY r.finalized_at DESC
                LIMIT %s
                """,
                (limit,),
            )
            recent_rewards = [dict(r) for r in cur.fetchall()]

            # Bandit leaderboard
            if vertical_slug and intent_class:
                cur.execute(
                    """
                    SELECT vertical_slug, intent_class, arm_key, observation_count,
                           mean_empirical_rew, safety_breach_rate, updated_at
                    FROM geo_bandit_policy_state
                    WHERE vertical_slug = %s AND intent_class = %s
                    ORDER BY mean_empirical_rew DESC, observation_count DESC
                    LIMIT %s
                    """,
                    (vertical_slug, intent_class, limit),
                )
            else:
                cur.execute(
                    """
                    SELECT vertical_slug, intent_class, arm_key, observation_count,
                           mean_empirical_rew, safety_breach_rate, updated_at
                    FROM geo_bandit_policy_state
                    ORDER BY mean_empirical_rew DESC, observation_count DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
            bandit_arms = [dict(r) for r in cur.fetchall()]

            # Promoted strategy memory
            if vertical_slug and intent_class:
                cur.execute(
                    """
                    SELECT vertical_slug, intent_class, arm_key, edit_type, target_span,
                           op_pattern, rationale, win_count, attempt_count,
                           avg_composite_reward, avg_did_cite_lift, updated_at
                    FROM geo_strategy_memory
                    WHERE vertical_slug = %s AND intent_class = %s
                    ORDER BY avg_composite_reward DESC, win_count DESC
                    LIMIT %s
                    """,
                    (vertical_slug, intent_class, limit),
                )
            else:
                cur.execute(
                    """
                    SELECT vertical_slug, intent_class, arm_key, edit_type, target_span,
                           op_pattern, rationale, win_count, attempt_count,
                           avg_composite_reward, avg_did_cite_lift, updated_at
                    FROM geo_strategy_memory
                    ORDER BY avg_composite_reward DESC, win_count DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
            strategy_memory = [dict(r) for r in cur.fetchall()]

            # Arms library
            cur.execute(
                """
                SELECT arm_key, level, name, description, target_surface, safety_veto_risk
                FROM geo_strategy_arms
                WHERE is_active = TRUE
                ORDER BY level ASC, arm_key ASC
                """
            )
            arms_library = [dict(r) for r in cur.fetchall()]

    return {
        "active_locks": active_locks,
        "recent_evals": recent_evals,
        "recent_rewards": recent_rewards,
        "bandit_arms": bandit_arms,
        "strategy_memory": strategy_memory,
        "arms_library": arms_library,
    }
