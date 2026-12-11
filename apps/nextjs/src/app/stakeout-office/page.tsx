import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import StakeoutOfficePage from '@/components/marketing/StakeoutOfficePage';
import { OFFICE_PLAN, officeYearCents } from '@stakeout/core/officePlan';
import { usd } from '@/lib/pricing';

export const metadata: Metadata = {
  title: 'Stakeout Office | Closed-Loop GEO — ColBERT Scoring, Multi-Armed Bandit & 14-Day 5G Telemetry',
  description: `You don't need another AI rewriter or prompt. Stakeout Office pairs seven specialist desks with ColBERT-style pre-deploy scoring, a contextual multi-armed bandit, and fast + 14-day real-phone feedback loops. ${usd(OFFICE_PLAN.monthlyCents)}/month (${usd(officeYearCents())}/year) or included free with Agency Max.`,
};

export default function Page() {
  return <StakeoutOfficePage />;
}
