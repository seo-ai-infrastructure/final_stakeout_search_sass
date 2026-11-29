-- Every call an account's AI agent makes: the tool, the listing or scan it was about, how it ended,
-- the phone sessions it spent, and what undoing it takes.
CREATE TABLE IF NOT EXISTS "AgentCall" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "via" TEXT NOT NULL,
  "tool" TEXT NOT NULL,
  "write" BOOLEAN NOT NULL DEFAULT false,
  "preview" BOOLEAN NOT NULL DEFAULT false,
  "ok" BOOLEAN NOT NULL,
  "error" TEXT,
  "summary" TEXT,
  "profileId" TEXT,
  "locationId" TEXT,
  "listing" TEXT,
  "scanId" TEXT,
  "sessions" INTEGER NOT NULL DEFAULT 0,
  "undo" JSONB,
  "undoneAt" TIMESTAMP(3),
  "ms" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentCall_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AgentCall_userId_createdAt_idx" ON "AgentCall"("userId", "createdAt");
