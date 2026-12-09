-- Supports fresh environments and existing Forecast tables, preserving historical rows.
CREATE TABLE IF NOT EXISTS "Forecast" (
  "id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "scanId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL, "keyword" TEXT NOT NULL, "targetBusiness" TEXT NOT NULL,
  "rowIdx" INTEGER NOT NULL, "colIdx" INTEGER NOT NULL, "lat" DOUBLE PRECISION NOT NULL, "lng" DOUBLE PRECISION NOT NULL,
  "horizonDays" INTEGER NOT NULL DEFAULT 7, "asOfTimestamp" TIMESTAMP(3) NOT NULL,
  "features" JSONB NOT NULL, "receiptLineage" JSONB NOT NULL,
  "rankQ10" INTEGER, "rankQ50" INTEGER, "rankQ90" INTEGER,
  "soLvQ50" DOUBLE PRECISION, "aioProb" DOUBLE PRECISION, "oneBoxProb" DOUBLE PRECISION,
  "competitorBreakoutProb" DOUBLE PRECISION, "topDrivers" JSONB,
  "baselineMethod" TEXT, "baselineRank" DOUBLE PRECISION, "baselineSoLv" DOUBLE PRECISION,
  "uncertaintyReason" TEXT, "modelVersion" TEXT NOT NULL DEFAULT 'v1-gamma-poisson',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "Forecast"
  ADD COLUMN IF NOT EXISTS "soLvQ10" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "soLvQ90" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "scanCountInPool" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "shrinkageWeight" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  ADD COLUMN IF NOT EXISTS "priorSurfaceLabel" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Forecast_scanId_keyword_rowIdx_colIdx_horizonDays_key" ON "Forecast" ("scanId","keyword","rowIdx","colIdx","horizonDays");
CREATE INDEX IF NOT EXISTS "Forecast_userId_campaignId_keyword_rowIdx_colIdx_asOfTimes_idx" ON "Forecast" ("userId","campaignId","keyword","rowIdx","colIdx","asOfTimestamp");
CREATE INDEX IF NOT EXISTS "Forecast_scanId_idx" ON "Forecast" ("scanId");
