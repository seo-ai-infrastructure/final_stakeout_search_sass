-- Stakeout Office v1: additive migration. Apply before enabling the Office worker.
-- Canonical platform client tables and platform_product_access are initialized separately.
BEGIN;
CREATE TABLE IF NOT EXISTS "OfficeWorkOrder" (
    "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "actorId" TEXT, "clientId" TEXT, "locationId" TEXT, "scanId" TEXT NOT NULL, "baselineScanId" TEXT,
    "workflowVersion" TEXT NOT NULL, "requestKey" TEXT NOT NULL,
    "status" TEXT NOT NULL CHECK ("status" IN ('QUEUED','RUNNING','COMPLETED','COMPLETED_WITH_GAPS','FAILED','CANCELLED')),
    "inputJson" JSONB NOT NULL, "inputHash" TEXT NOT NULL, "reportJson" JSONB,
    "targetBusiness" TEXT NOT NULL, "keyword" TEXT NOT NULL, "city" TEXT NOT NULL, "stateCode" TEXT NOT NULL,
    "errorCode" TEXT, "errorMessage" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "completedAt" TIMESTAMPTZ, "cancelledAt" TIMESTAMPTZ,
    UNIQUE ("userId", "requestKey")
  );

CREATE INDEX IF NOT EXISTS "OfficeWorkOrder_owner_created" ON "OfficeWorkOrder" ("userId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "OfficeWorkOrder_client" ON "OfficeWorkOrder" ("userId", "clientId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "OfficeWorkOrderStep" (
    "id" TEXT PRIMARY KEY, "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
    "key" TEXT NOT NULL CHECK ("key" IN ('SNAPSHOT','COMPUTE','PUBLISH')), "position" INTEGER NOT NULL,
    "status" TEXT NOT NULL CHECK ("status" IN ('WAITING','READY','RUNNING','RETRY_WAIT','SUCCEEDED','FAILED','CANCELLED')),
    "attempts" INTEGER NOT NULL DEFAULT 0, "fence" INTEGER NOT NULL DEFAULT 0,
    "dispatchGeneration" INTEGER NOT NULL DEFAULT 0, "nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "leaseUntil" TIMESTAMPTZ, "lastDispatchedAt" TIMESTAMPTZ, "startedAt" TIMESTAMPTZ,
    "heartbeatAt" TIMESTAMPTZ, "completedAt" TIMESTAMPTZ, "outputJson" JSONB, "lastError" TEXT,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE ("workOrderId", "key")
  );

CREATE INDEX IF NOT EXISTS "OfficeWorkOrderStep_runnable" ON "OfficeWorkOrderStep" ("status", "nextAttemptAt");

CREATE TABLE IF NOT EXISTS "OfficeDispatch" (
    "id" TEXT PRIMARY KEY, "stepId" TEXT NOT NULL REFERENCES "OfficeWorkOrderStep"("id") ON DELETE CASCADE,
    "generation" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "leaseToken" TEXT, "leaseUntil" TIMESTAMPTZ, "publishedAt" TIMESTAMPTZ,
    UNIQUE ("stepId", "generation")
  );

CREATE INDEX IF NOT EXISTS "OfficeDispatch_pending" ON "OfficeDispatch" ("createdAt") WHERE "publishedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "OfficeProgressEvent" (
    "id" BIGSERIAL PRIMARY KEY, "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
    "stepKey" TEXT, "kind" TEXT NOT NULL, "message" TEXT NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

CREATE INDEX IF NOT EXISTS "OfficeProgressEvent_order" ON "OfficeProgressEvent" ("workOrderId", "id");

CREATE TABLE IF NOT EXISTS "OfficeRuntimeHeartbeat" ("name" TEXT PRIMARY KEY, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW());
COMMIT;
