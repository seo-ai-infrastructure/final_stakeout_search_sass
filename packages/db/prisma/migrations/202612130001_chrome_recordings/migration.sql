CREATE TABLE IF NOT EXISTS "ChromeRecording" (
  "pinId" text PRIMARY KEY REFERENCES "GridPin"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "source" text NOT NULL,
  "phase" text NOT NULL DEFAULT 'pending',
  "attempt" integer NOT NULL DEFAULT 0,
  "nextAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "manifest" jsonb,
  "version" integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS "ChromeRecording_phase_nextAt_idx" ON "ChromeRecording" ("phase","nextAt");
