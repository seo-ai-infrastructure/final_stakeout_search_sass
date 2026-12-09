CREATE TABLE IF NOT EXISTS "ScanDynamics" (
 "id" TEXT PRIMARY KEY, "scanId" TEXT NOT NULL, "userId" TEXT NOT NULL,
 "asOfTimestamp" TIMESTAMP(3) NOT NULL, "modelVersion" TEXT NOT NULL,
 "summary" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "ScanDynamics_scanId_asOfTimestamp_modelVersion_key" ON "ScanDynamics" ("scanId","asOfTimestamp","modelVersion");
CREATE INDEX IF NOT EXISTS "ScanDynamics_userId_asOfTimestamp_idx" ON "ScanDynamics" ("userId","asOfTimestamp");
CREATE INDEX IF NOT EXISTS "ScanDynamics_asOfTimestamp_modelVersion_idx" ON "ScanDynamics" ("asOfTimestamp","modelVersion");
