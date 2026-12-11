"""
Idempotent database migration runner for Stakeout GEO Control Loop.
Applies schema.sql and additive column upgrades on container startup.
"""
from __future__ import annotations

import logging
from pathlib import Path

from db import get_conn

logger = logging.getLogger(__name__)

ADDITIVE_UPGRADES = [
    "ALTER TABLE geo_strategy_arms ADD COLUMN IF NOT EXISTS is_bundle BOOLEAN NOT NULL DEFAULT FALSE;",
    "ALTER TABLE geo_strategy_arms ADD COLUMN IF NOT EXISTS component_arms TEXT[];",
    "ALTER TABLE geo_intervention_contexts ADD COLUMN IF NOT EXISTS window_days INTEGER NOT NULL DEFAULT 14;",
    "ALTER TABLE geo_intervention_contexts ADD COLUMN IF NOT EXISTS pre_window_start TIMESTAMPTZ;",
    "ALTER TABLE geo_intervention_contexts ADD COLUMN IF NOT EXISTS pre_window_end TIMESTAMPTZ;",
    "ALTER TABLE geo_intervention_contexts ADD COLUMN IF NOT EXISTS pre_scan_ids TEXT[];",
    "ALTER TABLE geo_intervention_contexts ADD COLUMN IF NOT EXISTS raw_pre_telemetry_json JSONB;",
    "ALTER TABLE geo_bandit_policy_state ADD COLUMN IF NOT EXISTS prior_mean NUMERIC(6,4) DEFAULT 0.0000;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS fidelity_pre NUMERIC(6,4);",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS fidelity_post NUMERIC(6,4);",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS attribution_delta NUMERIC(6,4);",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS unverified_claim_count INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS nap_preserved BOOLEAN NOT NULL DEFAULT TRUE;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS schema_preserved BOOLEAN NOT NULL DEFAULT TRUE;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS edit_ops_json JSONB;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS gate_phase TEXT NOT NULL DEFAULT 'phase1_kill_gate';",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS calibrator_id UUID;",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS post_window_start TIMESTAMPTZ;",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS post_window_end TIMESTAMPTZ;",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS post_scan_ids TEXT[];",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS comp_review_vel_delta NUMERIC(6,2);",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS did_map_solv_lift NUMERIC(6,4);",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS did_turn2_lift NUMERIC(6,4);",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS raw_post_telemetry_json JSONB;",
    "ALTER TABLE geo_slow_loop_rewards ADD COLUMN IF NOT EXISTS competitor_controls_json JSONB;",
]


def run_migrations() -> None:
    schema_path = Path(__file__).with_name("schema.sql")
    schema_sql = schema_path.read_text(encoding="utf-8")
    # Apply additive column upgrades on existing tables before views in schema.sql reference them
    with get_conn() as conn:
        with conn.cursor() as cur:
            # First run base DDL (or if tables already exist, apply additive columns first)
            cur.execute("SELECT to_regclass('public.geo_slow_loop_rewards');")
            existing = cur.fetchone()[0] is not None
            if existing:
                for stmt in ADDITIVE_UPGRADES:
                    cur.execute(stmt)
            cur.execute(schema_sql)
            if not existing:
                for stmt in ADDITIVE_UPGRADES:
                    cur.execute(stmt)
    logger.info("Stakeout GEO schema migrations applied successfully.")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run_migrations()
