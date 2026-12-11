-- Additive migration for Stakeout Office subscriptions
CREATE TABLE IF NOT EXISTS "OfficeSubscription" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "customerId" TEXT NOT NULL,
  "subscriptionId" TEXT UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'none',
  "billingInterval" TEXT NOT NULL DEFAULT 'month',
  "periodStart" TIMESTAMPTZ,
  "periodEnd" TIMESTAMPTZ,
  "cancelAtEnd" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "OfficeSubscription_status_idx" ON "OfficeSubscription" ("status");
