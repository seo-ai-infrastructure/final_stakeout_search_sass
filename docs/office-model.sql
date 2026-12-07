-- Additive Office model vault and separate usage ledger. USD micros = 1,000,000 per dollar.
CREATE TABLE IF NOT EXISTS "OfficeModelCredential" (
    "id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "provider" TEXT NOT NULL CHECK ("provider" IN ('openai','anthropic')),"sealedKey" TEXT,"last4" TEXT NOT NULL,
    "version" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"revokedAt" TIMESTAMPTZ
  );

CREATE UNIQUE INDEX IF NOT EXISTS "OfficeModelCredential_active" ON "OfficeModelCredential" ("userId","provider") WHERE "revokedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "OfficeModelSettings" (
    "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    "fundingMode" TEXT NOT NULL CHECK ("fundingMode" IN ('managed','byok')),
    "provider" TEXT NOT NULL CHECK ("provider" IN ('openai','anthropic')),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

CREATE TABLE IF NOT EXISTS "OfficeModelUsage" (
    "id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
    "stepId" TEXT NOT NULL REFERENCES "OfficeWorkOrderStep"("id") ON DELETE CASCADE,
    "attempt" INTEGER NOT NULL CHECK ("attempt">0 AND "attempt"<=3),"fence" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,"model" TEXT NOT NULL,"fundingMode" TEXT NOT NULL,"credentialId" TEXT,
    "credentialVersion" TEXT NOT NULL,"profileVersion" TEXT NOT NULL,
    "state" TEXT NOT NULL CHECK ("state" IN ('RESERVED','SETTLED','RELEASED','HELD_UNCERTAIN')),
    "reservedMicros" BIGINT NOT NULL CHECK ("reservedMicros">=0),"costMicros" BIGINT NOT NULL DEFAULT 0 CHECK ("costMicros">=0),
    "inputTokens" INTEGER NOT NULL DEFAULT 0 CHECK ("inputTokens">=0),"outputTokens" INTEGER NOT NULL DEFAULT 0 CHECK ("outputTokens">=0),
    "outcome" TEXT,"providerRequestId" TEXT,"resultJson" JSONB,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"finishedAt" TIMESTAMPTZ,
    UNIQUE ("stepId","attempt")
  );

CREATE INDEX IF NOT EXISTS "OfficeModelUsage_owner_time" ON "OfficeModelUsage" ("userId","createdAt");

CREATE INDEX IF NOT EXISTS "OfficeModelUsage_order" ON "OfficeModelUsage" ("workOrderId","stepId");

-- Deployment: apply these additive tables first. Provision one random 32-byte base64
-- OFFICE_VAULT_KEY on web and worker. OFFICE_MODEL_ENABLED must be explicitly 'true'
-- only after both support ENRICH; saving encrypted keys is allowed before activation.
-- Managed inference is opt-in via OFFICE_OPENAI_API_KEY / OFFICE_ANTHROPIC_API_KEY.
-- Generic provider keys are intentionally ignored. BYOK never falls back to managed.
-- Pricing profile office-model.v1 is frozen in code and must be versioned if changed.
-- https://developers.openai.com/api/docs/models/gpt-5.4-mini
-- https://platform.claude.com/docs/en/models/haiku-4-5/overview
-- https://developers.openai.com/api/docs/guides/structured-outputs
-- https://platform.claude.com/docs/en/build-with-claude/structured-outputs
-- Standard list estimates: GPT-5.4 mini $0.75 input / $4.50 output per million;
-- Claude Haiku 4.5 $1 input / $5 output per million. Cached-input discounts are not
-- assumed. If cache creation is reported, the higher one-hour premium is reserved.
-- Cost records are estimated API usage, not a customer invoice or phone-session debit.
-- Account daily allowance is UTC. Unknown reservations remain held across day changes.
