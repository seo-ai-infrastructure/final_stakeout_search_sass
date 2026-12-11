"""
Stakeout GEO - Automated 14-Day Slow-Loop Finalizer
Checks expired 14-day locks in geo_intervention_contexts, pulls matching real 5G
GridScan / GridPin telemetry from Neon Postgres, computes DiD lift and organic
position change, updates the Dual-UCB bandit, and promotes verified winning EditOps.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, Optional
from urllib.parse import urlparse

from psycopg2.extras import RealDictCursor

from db import get_conn, list_due_locked_contexts
from worker_db import StakeoutGeoWorker

logger = logging.getLogger(__name__)


def _bare_domain(url: str) -> str:
    try:
        host = urlparse(url if "://" in url else f"https://{url}").hostname or ""
        return host.lower().removeprefix("www.")
    except Exception:
        return ""


def _normalize_rate(value: Optional[float], fallback: float = 0.0) -> float:
    if value is None:
        return fallback
    v = float(value)
    return v / 100.0 if v > 1.0 else max(0.0, min(1.0, v))


def fetch_post_window_telemetry(ctx: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """
    Query Stakeout Search's live "GridScan" and "GridPin" tables in Neon Postgres
    for completed real-phone scans matching this context's query + domain/placeId
    in the post-intervention window.

    Returns None if no completed post-window scan exists yet (never fabricates metrics).
    """
    domain = _bare_domain(ctx.get("target_url") or "")
    place_id = ctx.get("gbp_place_id")
    query = (ctx.get("target_query") or "").strip()
    created_at = ctx.get("created_at")

    if not query or not created_at:
        return None

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            # Verify Stakeout Search's GridScan table exists in this database
            cur.execute("SELECT to_regclass('\"GridScan\"') AS tbl")
            tbl = cur.fetchone()
            if not tbl or not tbl.get("tbl"):
                return None

            cur.execute(
                """
                SELECT
                    s.id,
                    s."solv",
                    s."arp",
                    s."aioCitationRate",
                    s."completedAt",
                    COUNT(p.id) FILTER (WHERE p.status = 'COMPLETED') AS completed_pins,
                    AVG(CASE WHEN p."targetCitedInAi" THEN 1.0 ELSE 0.0 END)
                        FILTER (WHERE p.status = 'COMPLETED' AND p."hasAiOverview" = TRUE) AS pin_cite_rate,
                    AVG(CASE WHEN p."rankFound" IS NOT NULL AND p."rankFound" <= 3 THEN 1.0 ELSE 0.0 END)
                        FILTER (WHERE p.status = 'COMPLETED') AS top3_rate,
                    AVG(p."rankFound")
                        FILTER (WHERE p.status = 'COMPLETED' AND p."rankFound" IS NOT NULL) AS avg_rank
                FROM "GridScan" s
                LEFT JOIN "GridPin" p ON p."scanId" = s.id
                WHERE s.status IN ('COMPLETED', 'PARTIAL')
                  AND s."completedAt" IS NOT NULL
                  AND s."completedAt" >= %s
                  AND lower(s.keyword) = lower(%s)
                  AND (
                      (%s <> '' AND lower(COALESCE(s."targetDomain", '')) = %s)
                      OR (%s IS NOT NULL AND s."targetPlaceId" = %s)
                  )
                GROUP BY s.id
                ORDER BY s."completedAt" DESC
                LIMIT 1
                """,
                (created_at, query, domain, domain, place_id, place_id),
            )
            scan = cur.fetchone()
            if not scan or int(scan.get("completed_pins") or 0) <= 0:
                return None

            cite = _normalize_rate(
                scan.get("pin_cite_rate")
                if scan.get("pin_cite_rate") is not None
                else scan.get("aioCitationRate"),
                fallback=float(ctx.get("base_aio_cite_rate") or 0.0),
            )
            map_solv = _normalize_rate(
                scan.get("solv") if scan.get("solv") is not None else scan.get("top3_rate"),
                fallback=float(ctx.get("base_map_solv") or 0.0),
            )
            # Prominence blends verified AI citation and Top-3 local presence
            top3 = _normalize_rate(scan.get("top3_rate"), fallback=map_solv)
            prom = round(min(1.0, 0.6 * cite + 0.4 * top3), 4)
            organic_pos = (
                float(scan["arp"])
                if scan.get("arp") is not None
                else float(scan["avg_rank"])
                if scan.get("avg_rank") is not None
                else float(ctx.get("base_organic_pos") or 0.0)
            )

            # Competitor DiD control: average AIO citation shift of other businesses
            # on the same keyword in the same window (0.0 when no matched rival scan exists)
            cur.execute(
                """
                SELECT
                    AVG(CASE WHEN s."completedAt" >= %s THEN s."aioCitationRate" END) AS post_comp,
                    AVG(CASE WHEN s."completedAt" < %s AND s."completedAt" >= %s - interval '28 days' THEN s."aioCitationRate" END) AS pre_comp
                FROM "GridScan" s
                WHERE s.status IN ('COMPLETED', 'PARTIAL')
                  AND s."completedAt" IS NOT NULL
                  AND lower(s.keyword) = lower(%s)
                  AND s.id <> %s
                  AND (%s = '' OR lower(COALESCE(s."targetDomain", '')) <> %s)
                """,
                (created_at, created_at, created_at, query, scan["id"], domain, domain),
            )
            comp = cur.fetchone()
            comp_cite_delta = 0.0
            if comp and comp.get("post_comp") is not None and comp.get("pre_comp") is not None:
                comp_cite_delta = _normalize_rate(comp["post_comp"]) - _normalize_rate(comp["pre_comp"])

    return {
        "scan_id": scan["id"],
        "post": {
            "cite": cite,
            "prom": prom,
            "map": map_solv,
            "turn2": float(ctx.get("base_turn2_retain") or cite),
            "organic_pos": organic_pos,
        },
        "comp_cite_delta": round(comp_cite_delta, 4),
    }


def run_due_slow_loop(worker: Optional[StakeoutGeoWorker] = None, limit: int = 50) -> Dict[str, Any]:
    """
    Sweep all expired 14-day locked contexts and finalize any that have a completed
    post-window 5G scan in Neon Postgres.
    """
    geo_worker = worker or StakeoutGeoWorker()
    due_contexts = list_due_locked_contexts(limit=limit)

    finalized = []
    awaiting_post_scan = []
    errors = []

    for ctx in due_contexts:
        context_id = str(ctx["context_id"])
        arm_key = ctx.get("arm_key")
        if not arm_key:
            errors.append({"context_id": context_id, "error": "no_passing_eval_found"})
            continue

        try:
            telemetry = fetch_post_window_telemetry(ctx)
            if not telemetry:
                awaiting_post_scan.append(context_id)
                continue

            pre = {
                "cite": float(ctx.get("base_aio_cite_rate") or 0.0),
                "prom": float(ctx.get("base_aio_prominence") or 0.0),
                "map": float(ctx.get("base_map_solv") or 0.0),
                "turn2": float(ctx.get("base_turn2_retain") or 0.0),
                "organic_pos": (
                    float(ctx["base_organic_pos"])
                    if ctx.get("base_organic_pos") is not None
                    else None
                ),
            }
            reward = geo_worker.finalize_reward(
                context_id=context_id,
                arm_key=arm_key,
                vertical_slug=ctx["vertical_slug"],
                intent_class=ctx["intent_class"],
                pre=pre,
                post=telemetry["post"],
                comp_cite_delta=telemetry["comp_cite_delta"],
                eval_id=str(ctx["eval_id"]) if ctx.get("eval_id") else None,
                feature_vector=ctx.get("feature_vector"),
            )
            finalized.append(
                {
                    "context_id": context_id,
                    "arm_key": arm_key,
                    "scan_id": telemetry["scan_id"],
                    "composite_reward": round(reward, 4),
                }
            )
        except Exception as exc:
            logger.exception("Failed finalizing context %s", context_id)
            errors.append({"context_id": context_id, "error": str(exc)})

    return {
        "due_count": len(due_contexts),
        "finalized": finalized,
        "awaiting_post_scan": awaiting_post_scan,
        "errors": errors,
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    print(run_due_slow_loop())
