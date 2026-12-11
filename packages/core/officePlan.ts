/**
 * Stakeout Office subscription SKU and entitlement rules.
 * One flat subscription per account (monthly or yearly with two months free),
 * also included at no extra charge on Agency Max (`P_MAX`).
 */
export type OfficeBillingInterval = 'month' | 'year';

export const OFFICE_PLAN = {
  key: 'office',
  name: 'Stakeout Office',
  /** Flat monthly price in US cents ($97/month). Change here to update pricing + checkout together. */
  monthlyCents: 9700,
  /** Months billed on an annual subscription (10 paid for 12 months = 2 months free). */
  annualMonthsPaid: 10,
  monthlyLookupKey: 'stakeout_office_monthly_v1',
  yearlyLookupKey: 'stakeout_office_yearly_v1',
  /** Account plans that automatically include Stakeout Office at no extra cost. */
  includedInAccountPlans: ['P_MAX'] as const,
  tagline: 'Seven specialist desks on your saved Stakeout evidence — zero extra phone sessions.',
} as const;

export const OFFICE_ACTIVE_STATUSES = new Set(['active', 'trialing']);
export const OFFICE_ENDED_STATUSES = new Set(['canceled', 'unpaid', 'incomplete_expired']);

export function officeYearCents(): number {
  return OFFICE_PLAN.monthlyCents * OFFICE_PLAN.annualMonthsPaid;
}

export function officeYearlyMonthlyCents(): number {
  return Math.round(officeYearCents() / 12);
}

export function officePlanCents(interval: OfficeBillingInterval): number {
  return interval === 'year' ? officeYearCents() : OFFICE_PLAN.monthlyCents;
}

export function officeLookupKey(interval: OfficeBillingInterval): string {
  return interval === 'year' ? OFFICE_PLAN.yearlyLookupKey : OFFICE_PLAN.monthlyLookupKey;
}

export function isOfficeBillingInterval(value: unknown): value is OfficeBillingInterval {
  return value === 'month' || value === 'year';
}

export function planIncludesOffice(accountPlan: string | null | undefined): boolean {
  if (!accountPlan) return false;
  return (OFFICE_PLAN.includedInAccountPlans as readonly string[]).includes(accountPlan);
}

export function isOfficeSubActive(status: string | null | undefined): boolean {
  return Boolean(status && OFFICE_ACTIVE_STATUSES.has(status));
}

export const OFFICE_BILLING_SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS "OfficeSubscription" (
    "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    "customerId" TEXT NOT NULL,
    "subscriptionId" TEXT UNIQUE,
    "status" TEXT NOT NULL DEFAULT 'none',
    "billingInterval" TEXT NOT NULL DEFAULT 'month',
    "periodStart" TIMESTAMPTZ,
    "periodEnd" TIMESTAMPTZ,
    "cancelAtEnd" BOOLEAN NOT NULL DEFAULT FALSE,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeSubscription_status_idx" ON "OfficeSubscription" ("status")`,
] as const;
