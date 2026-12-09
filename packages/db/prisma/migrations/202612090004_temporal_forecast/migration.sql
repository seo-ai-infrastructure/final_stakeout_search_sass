CREATE TABLE IF NOT EXISTS "TemporalForecast" (
  "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "scanId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL, "keyword" TEXT NOT NULL, "rowIdx" INTEGER NOT NULL,
  "colIdx" INTEGER NOT NULL, "horizonDays" INTEGER NOT NULL,
  "asOfTimestamp" TIMESTAMP(3) NOT NULL, "targetTimestamp" TIMESTAMP(3) NOT NULL,
  "modelVersion" TEXT NOT NULL, "metrics" JSONB NOT NULL, "evidence" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "TemporalForecast_revision_key" ON "TemporalForecast" ("scanId","rowIdx","colIdx","horizonDays","asOfTimestamp","modelVersion");
CREATE INDEX IF NOT EXISTS "TemporalForecast_userId_campaignId_asOfTimestamp_idx" ON "TemporalForecast" ("userId","campaignId","asOfTimestamp");
CREATE INDEX IF NOT EXISTS "TemporalForecast_scanId_idx" ON "TemporalForecast" ("scanId");
