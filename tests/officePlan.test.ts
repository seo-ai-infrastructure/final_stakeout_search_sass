import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCOUNT_PLANS } from '../packages/core/gbpPlans';
import {
  OFFICE_PLAN,
  isOfficeBillingInterval,
  isOfficeSubActive,
  officeLookupKey,
  officePlanCents,
  officeYearCents,
  planIncludesOffice,
} from '../packages/core/officePlan';

test('Stakeout Office pricing and Agency Max bundle rules stay consistent', () => {
  assert.equal(OFFICE_PLAN.monthlyCents, 9700);
  assert.equal(officeYearCents(), 97000);
  assert.equal(officePlanCents('month'), 9700);
  assert.equal(officePlanCents('year'), 97000);
  assert.equal(officeLookupKey('month'), 'stakeout_office_monthly_v1');
  assert.equal(officeLookupKey('year'), 'stakeout_office_yearly_v1');
  assert.equal(isOfficeBillingInterval('month'), true);
  assert.equal(isOfficeBillingInterval('year'), true);
  assert.equal(isOfficeBillingInterval('weekly'), false);

  assert.equal(planIncludesOffice('P_MAX'), true);
  assert.equal(planIncludesOffice('P_SCALE'), false);
  assert.equal(planIncludesOffice('P_AGENCY'), false);
  assert.equal(planIncludesOffice('P_SCOUT'), false);
  assert.equal(planIncludesOffice(null), false);

  assert.equal(ACCOUNT_PLANS.P_MAX.includesOffice, true);
  assert.equal(ACCOUNT_PLANS.P_SCALE.includesOffice, false);
  assert.equal(ACCOUNT_PLANS.P_AGENCY.includesOffice, false);
  assert.equal(ACCOUNT_PLANS.P_SCOUT.includesOffice, false);
});

test('Stakeout Office active subscription status checks only paying states', () => {
  assert.equal(isOfficeSubActive('active'), true);
  assert.equal(isOfficeSubActive('trialing'), true);
  assert.equal(isOfficeSubActive('past_due'), false);
  assert.equal(isOfficeSubActive('canceled'), false);
  assert.equal(isOfficeSubActive('none'), false);
  assert.equal(isOfficeSubActive(null), false);
});

test('OfficeExperience uses the dark Intelligence Desk UI with no 3D cartoon scene', () => {
  const src = readFileSync(
    new URL('../apps/nextjs/src/components/office3d/OfficeExperience.tsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(src, /OfficeScene3D/);
  assert.match(src, /STAKEOUT OFFICE \/\/ SEVEN SPECIALIST DESKS/);
});
