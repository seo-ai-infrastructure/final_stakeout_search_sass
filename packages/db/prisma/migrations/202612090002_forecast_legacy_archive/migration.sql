CREATE TABLE IF NOT EXISTS "ForecastLegacyArchive" (
  "forecastId" TEXT PRIMARY KEY,
  "archivedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "original" JSONB NOT NULL
);
INSERT INTO "ForecastLegacyArchive" ("forecastId","original")
SELECT f.id,to_jsonb(f) FROM "Forecast" f
WHERE f."modelVersion" IN ('v3-overlap','v4-volatility','v5-competition')
ON CONFLICT ("forecastId") DO NOTHING;
