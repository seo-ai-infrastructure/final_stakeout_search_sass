-- Compatibility-only migration. Existing orders, scans, model settings, and source records stay intact.
BEGIN;
ALTER TABLE "OfficeWorkOrder" ALTER COLUMN "scanId" DROP NOT NULL;
CREATE TABLE IF NOT EXISTS "OfficeActionExecution" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
  "draftId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "inputHash" TEXT NOT NULL,
  "status" TEXT NOT NULL CHECK ("status" IN ('RUNNING','SUCCEEDED','FAILED','UNKNOWN')),
  "resultJson" JSONB,
  "errorMessage" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("userId","requestKey"),
  UNIQUE ("workOrderId","draftId")
);
COMMIT;
