"""
Stakeout GEO MCP Tools & Server
Exposes the control loop, empirical Preference Profiles, and Hierarchical Strategy Memory
so Neon Orchestrator / Hydrogen workers / Verifier can call them via MCP.

Run as a stdio MCP server:
    python mcp_tools.py
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from rewards import resolve_organic_drop
from worker_db import ActiveLockError, StakeoutGeoWorker

_worker: Optional[StakeoutGeoWorker] = None


def _get_worker() -> StakeoutGeoWorker:
    global _worker
    if _worker is None:
        _worker = StakeoutGeoWorker()
    return _worker


def geo_get_planning_context(
    vertical_slug: str,
    intent_class: str,
    arm_key: Optional[str] = None,
    engine_id: str = "google_aio_mobile",
    top_k: int = 5,
) -> Dict[str, Any]:
    """
    Retrieve the empirical Google AIO Preference Profile, top proven EditOps
    from hierarchical strategy memory (promoted from real 5G wins), and current
    Dual-UCB arm rankings for planning the next single-arm intervention.
    """
    return _get_worker().get_planning_context(
        vertical_slug=vertical_slug,
        intent_class=intent_class,
        arm_key=arm_key,
        engine_id=engine_id,
        top_k=top_k,
    )


def geo_upsert_preference_profile(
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
    """
    Save or update an empirical AIO Preference Profile derived from real 5G
    GridPin captures for a vertical x intent slice.
    """
    return _get_worker().save_preference_profile(
        vertical_slug=vertical_slug,
        intent_class=intent_class,
        engine_id=engine_id,
        sample_pins=sample_pins,
        format_preferences=format_preferences,
        content_preferences=content_preferences,
        risk_constraints=risk_constraints,
        style_preferences=style_preferences,
        citation_stats=citation_stats,
        summary=summary,
    )


def geo_evaluate_and_select(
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
    Run Fast Loop + Fidelity/Attribution/NAP/Schema Gate on candidates, select
    the best arm via Dual-UCB, and enforce the 14-day single-arm entity lock.
    """
    try:
        return _get_worker().evaluate_and_select(
            target_url=target_url,
            target_query=target_query,
            vertical_slug=vertical_slug,
            intent_class=intent_class,
            pre_text=pre_text,
            candidate_rewrites=candidate_rewrites,
            baseline=baseline,
            gbp_place_id=gbp_place_id,
            feature_vector=feature_vector,
        )
    except ActiveLockError as exc:
        return {
            "blocked_by_lock": True,
            "error": str(exc),
            "locked_context_id": exc.context_id,
            "locked_until": exc.locked_until,
            "chosen_arm": None,
            "score": None,
            "passed": [],
            "vetoed": [],
            "veto_reasons": {},
        }


def geo_finalize_reward(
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
) -> Dict[str, Any]:
    """
    Record the 14-day Slow Loop ground-truth reward from 5G fleet telemetry,
    update the Dual-UCB policy state, promote verified winning EditOps into
    hierarchical strategy memory, and mark the context completed.
    """
    resolved_drop = resolve_organic_drop(pre=pre, post=post, organic_drop=organic_drop)
    reward = _get_worker().finalize_reward(
        context_id=context_id,
        arm_key=arm_key,
        vertical_slug=vertical_slug,
        intent_class=intent_class,
        pre=pre,
        post=post,
        comp_cite_delta=comp_cite_delta,
        organic_drop=resolved_drop,
        eval_id=eval_id,
        feature_vector=feature_vector,
        edit_ops=edit_ops,
    )
    return {
        "composite_reward": reward,
        "organic_drop": resolved_drop,
        "organic_guardrail_breach": resolved_drop > 2.0,
    }


# MCP tool schema (for manual or custom host registration)
MCP_TOOLS = [
    {
        "name": "geo_get_planning_context",
        "description": "Retrieve empirical AIO Preference Profile, top verified winning EditOps from hierarchical memory, and Dual-UCB arm rankings.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "vertical_slug": {"type": "string"},
                "intent_class": {"type": "string"},
                "arm_key": {"type": "string"},
                "engine_id": {"type": "string"},
                "top_k": {"type": "integer"},
            },
            "required": ["vertical_slug", "intent_class"],
        },
    },
    {
        "name": "geo_upsert_preference_profile",
        "description": "Store or update an empirical Google AIO Preference Profile derived from real 5G GridPin captures.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "vertical_slug": {"type": "string"},
                "intent_class": {"type": "string"},
                "engine_id": {"type": "string"},
                "sample_pins": {"type": "integer"},
                "format_preferences": {"type": "array", "items": {"type": "string"}},
                "content_preferences": {"type": "array", "items": {"type": "string"}},
                "risk_constraints": {"type": "array", "items": {"type": "string"}},
                "style_preferences": {"type": "array", "items": {"type": "string"}},
                "citation_stats": {"type": "object"},
                "summary": {"type": "string"},
            },
            "required": ["vertical_slug", "intent_class"],
        },
    },
    {
        "name": "geo_evaluate_and_select",
        "description": "Create context, run Fast Loop + Fidelity/Attribution/NAP/Schema gate on candidates, select best arm with Dual-UCB, and lock for 14 days.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target_url": {"type": "string"},
                "target_query": {"type": "string"},
                "vertical_slug": {"type": "string"},
                "intent_class": {"type": "string"},
                "pre_text": {"type": "string"},
                "candidate_rewrites": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "arm_key": {"type": "string"},
                            "post_text": {"type": "string"},
                            "eeatr_delta": {"type": "number"},
                            "fidelity_pre": {"type": "number"},
                            "fidelity_post": {"type": "number"},
                            "attribution_delta": {"type": "number"},
                            "unverified_claim_count": {"type": "integer"},
                            "nap_preserved": {"type": "boolean"},
                            "schema_preserved": {"type": "boolean"},
                            "edit_ops": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "edit_type": {"type": "string"},
                                        "target_span": {"type": "string"},
                                        "op_pattern": {"type": "string"},
                                        "rationale": {"type": "string"},
                                    },
                                    "required": ["edit_type", "target_span", "op_pattern"],
                                },
                            },
                        },
                        "required": ["arm_key", "post_text"],
                    },
                },
                "baseline": {"type": "object"},
                "gbp_place_id": {"type": "string"},
                "feature_vector": {"type": "array", "items": {"type": "number"}},
            },
            "required": [
                "target_url",
                "target_query",
                "vertical_slug",
                "intent_class",
                "pre_text",
                "candidate_rewrites",
            ],
        },
    },
    {
        "name": "geo_finalize_reward",
        "description": "Record 14-day Slow Loop DiD reward from real-device telemetry, update bandit policy, and promote winning EditOps to strategy memory.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "context_id": {"type": "string"},
                "arm_key": {"type": "string"},
                "vertical_slug": {"type": "string"},
                "intent_class": {"type": "string"},
                "pre": {"type": "object"},
                "post": {"type": "object"},
                "comp_cite_delta": {"type": "number"},
                "organic_drop": {"type": "number"},
                "eval_id": {"type": "string"},
                "feature_vector": {"type": "array", "items": {"type": "number"}},
                "edit_ops": {"type": "array", "items": {"type": "object"}},
            },
            "required": [
                "context_id",
                "arm_key",
                "vertical_slug",
                "intent_class",
                "pre",
                "post",
            ],
        },
    },
]


# Runnable FastMCP server (supports official `mcp` SDK or standalone `fastmcp`)
def create_mcp_server():
    FastMCP = None
    try:
        from mcp.server.fastmcp import FastMCP as _FastMCP

        FastMCP = _FastMCP
    except ImportError:
        try:
            from fastmcp import FastMCP as _FastMCP

            FastMCP = _FastMCP
        except ImportError:
            return None

    server = FastMCP("stakeout-geo")
    server.tool()(geo_get_planning_context)
    server.tool()(geo_upsert_preference_profile)
    server.tool()(geo_evaluate_and_select)
    server.tool()(geo_finalize_reward)
    return server


mcp = create_mcp_server()


if __name__ == "__main__":
    if mcp is None:
        raise SystemExit(
            "No MCP server package installed. Install with: pip install 'mcp>=1.0'"
        )
    mcp.run()
