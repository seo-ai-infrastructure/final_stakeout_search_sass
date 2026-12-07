-- Stakeout Office optional AI interpretation. No existing evidence or orders are rewritten.
-- Apply with the model-vault/ledger migration before enabling OFFICE_MODEL_ENABLED.
-- The step-key constraint is widened to admit ENRICH.
BEGIN;
ALTER TABLE "OfficeWorkOrder" ADD COLUMN IF NOT EXISTS "modelStatus" TEXT NOT NULL DEFAULT 'not_requested';

ALTER TABLE "OfficeWorkOrder" ADD COLUMN IF NOT EXISTS "modelJson" JSONB;

ALTER TABLE "OfficeWorkOrderStep" DROP CONSTRAINT IF EXISTS "OfficeWorkOrderStep_key_check";

ALTER TABLE "OfficeWorkOrderStep" ADD CONSTRAINT "OfficeWorkOrderStep_key_check" CHECK ("key" IN ('SNAPSHOT','COMPUTE','ENRICH','PUBLISH'));
COMMIT;
