"""
Stakeout GEO Control Loop - Production FastAPI HTTP Service
Runs on Railway alongside Stakeout Search's Neon Postgres database.
Includes Bearer auth, dry-run & locked Fast Loop ColBERT scoring, Dual-UCB
arm selection, 14-day Slow Loop DiD finalization, and a background auto-finalizer.
"""
from __future__ import annotations

import asyncio
import hmac
import logging
import os
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field

from bandit import init_policy_state, select_arm
from cloudflare_ai import ai_credentials_configured, score_candidates
from db import get_conn, get_geo_overview, load_policy_states
from rewards import evaluate_fast_loop, resolve_organic_drop
from slow_loop_cron import run_due_slow_loop
from worker_db import ActiveLockError, StakeoutGeoWorker

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

logger = logging.getLogger("stakeout-geo-api")
logging.basicConfig(level=logging.INFO)

_worker = StakeoutGeoWorker()


def _verify_auth(authorization: Optional[str] = Header(default=None)) -> None:
    secret = os.getenv("GEO_API_SECRET", "").strip()
    if not secret:
        if os.getenv("STAKEOUT_ALLOW_OPEN_LOCAL", "").strip().lower() in ("1", "true", "yes"):
            return
        raise HTTPException(
            status_code=503,
            detail="GEO_API_SECRET is not configured on the GEO service.",
        )
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token.")
    token = authorization[len("Bearer ") :].strip()
    if not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=403, detail="Invalid Bearer token.")


async def _slow_loop_background_task(stop_event: asyncio.Event) -> None:
    poll_seconds = max(300, int(os.getenv("SLOW_LOOP_POLL_SECONDS", "21600")))
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=poll_seconds)
            break
        except asyncio.TimeoutError:
            try:
                summary = await asyncio.to_thread(run_due_slow_loop, _worker)
                if summary["due_count"] > 0:
                    logger.info("Automated 14-day Slow Loop sweep: %s", summary)
            except Exception:
                logger.exception("Automated 14-day Slow Loop sweep failed")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop_event = asyncio.Event()
    task: Optional[asyncio.Task] = None
    if os.getenv("DISABLE_SLOW_LOOP_BG", "").strip().lower() not in ("1", "true", "yes"):
        task = asyncio.create_task(_slow_loop_background_task(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title="Stakeout GEO Control Loop API",
    version="1.0.0",
    lifespan=lifespan,
)


# ----------------------------------------------------------------------
# Request Models
# ----------------------------------------------------------------------
class EditOpModel(BaseModel):
    edit_type: str = "Evidence"
    target_span: str = "page_body"
    op_pattern: str
    rationale: str = ""


class CandidateRewriteModel(BaseModel):
    arm_key: str
    post_text: str
    eeatr_delta: float = 0.0
    fidelity_pre: Optional[float] = None
    fidelity_post: Optional[float] = None
    attribution_delta: float = 0.0
    unverified_claim_count: int = 0
    nap_preserved: bool = True
    schema_preserved: bool = True
    edit_ops: Optional[List[EditOpModel]] = None


class EvaluateRequest(BaseModel):
    target_url: str
    target_query: str
    vertical_slug: str
    intent_class: str
    pre_text: str
    candidate_rewrites: List[CandidateRewriteModel] = Field(min_length=1)
    baseline: Optional[Dict[str, float]] = None
    gbp_place_id: Optional[str] = None
    feature_vector: Optional[List[float]] = None
    dry_run: bool = False


class FinalizeRequest(BaseModel):
    context_id: str
    arm_key: str
    vertical_slug: str
    intent_class: str
    pre: Dict[str, float]
    post: Dict[str, float]
    comp_cite_delta: float = 0.0
    organic_drop: Optional[float] = None
    eval_id: Optional[str] = None
    feature_vector: Optional[List[float]] = None
    edit_ops: Optional[List[EditOpModel]] = None


class PlanningContextRequest(BaseModel):
    vertical_slug: str
    intent_class: str
    arm_key: Optional[str] = None
    engine_id: str = "google_aio_mobile"
    top_k: int = 5


class PreferenceProfileRequest(BaseModel):
    vertical_slug: str
    intent_class: str
    engine_id: str = "google_aio_mobile"
    sample_pins: int = 0
    format_preferences: List[str] = Field(default_factory=list)
    content_preferences: List[str] = Field(default_factory=list)
    risk_constraints: List[str] = Field(default_factory=list)
    style_preferences: List[str] = Field(default_factory=list)
    citation_stats: Dict[str, Any] = Field(default_factory=dict)
    summary: str = ""


# ----------------------------------------------------------------------
# Endpoints
# ----------------------------------------------------------------------
@app.get("/health")
def health() -> Dict[str, Any]:
    db_ok = False
    db_error: Optional[str] = None
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                db_ok = True
    except Exception as exc:
        db_error = str(exc)

    return {
        "ok": db_ok,
        "service": "stakeout-geo-loop",
        "db_connected": db_ok,
        "db_error": db_error,
        "cf_ai_configured": ai_credentials_configured(),
        "scoring_mode": "chunked_maxsim_bge_m3_and_reranker",
    }


@app.get("/api/geo/overview", dependencies=[Depends(_verify_auth)])
def geo_overview(
    vertical_slug: Optional[str] = Query(default=None),
    intent_class: Optional[str] = Query(default=None),
    limit: int = Query(default=12, ge=1, le=50),
) -> Dict[str, Any]:
    data = get_geo_overview(
        vertical_slug=vertical_slug,
        intent_class=intent_class,
        limit=limit,
    )
    data["cf_ai_configured"] = ai_credentials_configured()
    return jsonable_encoder(data)


@app.post("/api/geo/planning-context", dependencies=[Depends(_verify_auth)])
def geo_planning_context(req: PlanningContextRequest) -> Dict[str, Any]:
    return jsonable_encoder(
        _worker.get_planning_context(
            vertical_slug=req.vertical_slug,
            intent_class=req.intent_class,
            arm_key=req.arm_key,
            engine_id=req.engine_id,
            top_k=req.top_k,
        )
    )


@app.post("/api/geo/preference-profile", dependencies=[Depends(_verify_auth)])
def geo_preference_profile(req: PreferenceProfileRequest) -> Dict[str, Any]:
    return jsonable_encoder(
        _worker.save_preference_profile(
            vertical_slug=req.vertical_slug,
            intent_class=req.intent_class,
            engine_id=req.engine_id,
            sample_pins=req.sample_pins,
            format_preferences=req.format_preferences,
            content_preferences=req.content_preferences,
            risk_constraints=req.risk_constraints,
            style_preferences=req.style_preferences,
            citation_stats=req.citation_stats,
            summary=req.summary,
        )
    )


@app.post("/api/geo/evaluate-and-select", dependencies=[Depends(_verify_auth)])
def geo_evaluate_and_select(req: EvaluateRequest) -> Dict[str, Any]:
    candidates = [c.model_dump() for c in req.candidate_rewrites]

    # Dry-run mode: execute real chunked MaxSim + BGE Reranker + Fidelity/NAP/Schema
    # kill-gate + Dual-UCB scoring without persisting a 14-day entity lock.
    if req.dry_run:
        post_texts = [c["post_text"] for c in candidates]
        batch_scores = score_candidates(req.target_query, req.pre_text, post_texts)
        evaluations = []
        passed_arms = []
        vetoed = set()
        veto_reasons: Dict[str, str] = {}

        for cand, (pre_ms, post_ms, pre_rr, post_rr) in zip(candidates, batch_scores):
            res = evaluate_fast_loop(
                arm_key=cand["arm_key"],
                pre_maxsim=pre_ms,
                post_maxsim=post_ms,
                pre_reranker=pre_rr,
                post_reranker=post_rr,
                eeatr_delta=float(cand.get("eeatr_delta", 0.0)),
                fidelity_pre=cand.get("fidelity_pre"),
                fidelity_post=cand.get("fidelity_post"),
                attribution_delta=float(cand.get("attribution_delta", 0.0)),
                unverified_claim_count=int(cand.get("unverified_claim_count", 0)),
                nap_preserved=bool(cand.get("nap_preserved", True)),
                schema_preserved=bool(cand.get("schema_preserved", True)),
            )
            evaluations.append(
                {
                    "arm_key": cand["arm_key"],
                    "pre_maxsim": round(pre_ms, 4),
                    "post_maxsim": round(post_ms, 4),
                    "maxsim_delta": round(res.bge_m3_delta, 4),
                    "pre_reranker": round(pre_rr, 4),
                    "post_reranker": round(post_rr, 4),
                    "reranker_delta": round(res.reranker_delta, 4),
                    "eeatr_delta": round(res.eeatr_delta, 4),
                    "passed_gate": res.passed_gate,
                    "safety_veto": res.safety_veto,
                    "veto_reason": res.veto_reason,
                }
            )
            if res.passed_gate:
                passed_arms.append(cand["arm_key"])
            else:
                vetoed.add(cand["arm_key"])
                if res.veto_reason:
                    veto_reasons[cand["arm_key"]] = res.veto_reason

        try:
            all_states = load_policy_states(req.vertical_slug, req.intent_class)
        except Exception:
            all_states = {}

        feature_dim = len(req.feature_vector) if req.feature_vector else 0
        cand_states = {
            arm: all_states.get(
                arm, init_policy_state(req.vertical_slug, req.intent_class, arm, feature_dim=feature_dim)
            )
            for arm in passed_arms
        }
        total_t = max(sum(s.observation_count for s in all_states.values()) + 1, 2)
        chosen, score = select_arm(
            cand_states, t=total_t, feature_vector=req.feature_vector, vetoed_arms=vetoed
        )
        return jsonable_encoder(
            {
                "dry_run": True,
                "chosen_arm": chosen,
                "score": round(score, 4) if score is not None else None,
                "passed": passed_arms,
                "vetoed": list(vetoed),
                "veto_reasons": veto_reasons,
                "evaluations": evaluations,
                "cf_ai_configured": ai_credentials_configured(),
            }
        )

    try:
        result = _worker.evaluate_and_select(
            target_url=req.target_url,
            target_query=req.target_query,
            vertical_slug=req.vertical_slug,
            intent_class=req.intent_class,
            pre_text=req.pre_text,
            candidate_rewrites=candidates,
            baseline=req.baseline,
            gbp_place_id=req.gbp_place_id,
            feature_vector=req.feature_vector,
        )
        result["dry_run"] = False
        result["cf_ai_configured"] = ai_credentials_configured()
        return jsonable_encoder(result)
    except ActiveLockError as exc:
        return jsonable_encoder(
            {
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
        )


@app.post("/api/geo/finalize-reward", dependencies=[Depends(_verify_auth)])
def geo_finalize_reward(req: FinalizeRequest) -> Dict[str, Any]:
    resolved_drop = resolve_organic_drop(pre=req.pre, post=req.post, organic_drop=req.organic_drop)
    reward = _worker.finalize_reward(
        context_id=req.context_id,
        arm_key=req.arm_key,
        vertical_slug=req.vertical_slug,
        intent_class=req.intent_class,
        pre=req.pre,
        post=req.post,
        comp_cite_delta=req.comp_cite_delta,
        organic_drop=resolved_drop,
        eval_id=req.eval_id,
        feature_vector=req.feature_vector,
        edit_ops=[op.model_dump() for op in req.edit_ops] if req.edit_ops else None,
    )
    return jsonable_encoder(
        {
            "composite_reward": reward,
            "organic_drop": resolved_drop,
            "organic_guardrail_breach": resolved_drop > 2.0,
        }
    )


@app.post("/api/geo/finalize-due", dependencies=[Depends(_verify_auth)])
def geo_finalize_due(limit: int = Query(default=50, ge=1, le=200)) -> Dict[str, Any]:
    return jsonable_encoder(run_due_slow_loop(_worker, limit=limit))
