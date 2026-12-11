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
    "ALTER TABLE geo_bandit_policy_state ADD COLUMN IF NOT EXISTS prior_mean NUMERIC(6,4) DEFAULT 0.0000;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS fidelity_pre NUMERIC(6,4);",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS fidelity_post NUMERIC(6,4);",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS attribution_delta NUMERIC(6,4);",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS unverified_claim_count INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS nap_preserved BOOLEAN NOT NULL DEFAULT TRUE;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS schema_preserved BOOLEAN NOT NULL DEFAULT TRUE;",
    "ALTER TABLE geo_fast_loop_evals ADD COLUMN IF NOT EXISTS edit_ops_json JSONB;",
]


def run_migrations() -> None:
    schema_path = Path(__file__).with_name("schema.sql")
    schema_sql = schema_path.read_text(encoding="utf-8")
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(schema_sql)
            for stmt in ADDITIVE_UPGRADES:
                cur.execute(stmt)
    logger.info("Stakeout GEO schema migrations applied successfully.")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run_migrations()
