-- Future-only verified Office briefs. Apply before OFFICE_AUTOMATION_ENABLED=true.
-- No scans, model calls, or historical backfills are initiated by this migration.
BEGIN;
CREATE TABLE IF NOT EXISTS "OfficeAssignment" (
    id TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,"actorId" TEXT,
    "sourceScanId" TEXT NOT NULL,"campaignId" TEXT NOT NULL,"clientId" TEXT NOT NULL,"locationId" TEXT,
    "targetBusiness" TEXT NOT NULL,keyword TEXT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,version INTEGER NOT NULL DEFAULT 1,
    "activatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"lastRunAt" TIMESTAMPTZ,
    UNIQUE("userId","campaignId"), FOREIGN KEY("userId","clientId") REFERENCES platform_clients(user_id,id),
    FOREIGN KEY("userId","clientId","locationId") REFERENCES platform_locations(user_id,client_id,id)
  );

CREATE TABLE IF NOT EXISTS "OfficeScanEvent" (
    id TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,"scanId" TEXT NOT NULL,"campaignId" TEXT NOT NULL,
    revision INTEGER NOT NULL,"resultIdentity" TEXT NOT NULL,"resultStatus" TEXT NOT NULL,
    eligibility TEXT NOT NULL CHECK(eligibility IN ('READY','UNSUPPORTED','FAILED')),
    "snapshotJson" JSONB,"snapshotHash" TEXT,reason TEXT,city TEXT NOT NULL DEFAULT '',"stateCode" TEXT NOT NULL DEFAULT '',
    "sourceCompletedAt" TIMESTAMPTZ NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE("scanId",revision),UNIQUE("scanId","resultIdentity")
  );

CREATE INDEX IF NOT EXISTS "OfficeScanEvent_owner_campaign" ON "OfficeScanEvent"("userId","campaignId","createdAt");

CREATE TABLE IF NOT EXISTS "OfficeAutoDispatch" (
    id TEXT PRIMARY KEY,"ruleId" TEXT NOT NULL REFERENCES "OfficeAssignment"(id) ON DELETE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,"eventId" TEXT NOT NULL REFERENCES "OfficeScanEvent"(id) ON DELETE CASCADE,
    "ruleVersion" INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('PENDING','DEFERRED','ADMITTED','SKIPPED')),
    "workOrderId" TEXT REFERENCES "OfficeWorkOrder"(id),reason TEXT,"nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("ruleId","eventId")
  );

CREATE INDEX IF NOT EXISTS "OfficeAutoDispatch_due" ON "OfficeAutoDispatch"("nextAttemptAt") WHERE status IN ('PENDING','DEFERRED');
COMMIT;
