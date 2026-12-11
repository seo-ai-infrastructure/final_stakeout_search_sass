import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import StakeoutOfficePage from '@/components/marketing/StakeoutOfficePage';
import { OFFICE_PLAN, officeYearCents } from '@stakeout/core/officePlan';
import { usd } from '@/lib/pricing';

export const metadata: Metadata = {
  title: 'Stakeout Office | Proprietary AI Search Infrastructure',
  description: `Stop shipping blind AI rewrites on rented scrapers. Real 5G Android device captures, pre-deploy ColBERT + reranker kill-gates, contextual Dual-UCB / LinUCB selection, and 14-day isolated DiD attribution. ${usd(OFFICE_PLAN.monthlyCents)}/month (${usd(officeYearCents())}/year) or included free with Agency Max.`,
};

export default function Page() {
  return <StakeoutOfficePage />;
}
