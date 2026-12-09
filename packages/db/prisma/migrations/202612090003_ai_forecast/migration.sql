CREATE TABLE IF NOT EXISTS "AiForecast" (
  "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "scanId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL, "keyword" TEXT NOT NULL, "rowIdx" INTEGER NOT NULL,
  "colIdx" INTEGER NOT NULL, "horizonDays" INTEGER NOT NULL, "asOfTimestamp" TIMESTAMP(3) NOT NULL,
  "observed" JSONB NOT NULL, "metrics" JSONB NOT NULL, "sampleScans" INTEGER NOT NULL,
  "modelVersion" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "AiForecast_scanId_rowIdx_colIdx_horizonDays_key" ON "AiForecast" ("scanId","rowIdx","colIdx","horizonDays");
CREATE INDEX IF NOT EXISTS "AiForecast_userId_campaignId_asOfTimestamp_idx" ON "AiForecast" ("userId","campaignId","asOfTimestamp");
CREATE INDEX IF NOT EXISTS "AiForecast_scanId_idx" ON "AiForecast" ("scanId");
