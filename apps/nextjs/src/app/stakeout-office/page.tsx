import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import StakeoutOfficePage from '@/components/marketing/StakeoutOfficePage';
import { OFFICE_PLAN, officeYearCents } from '@stakeout/core/officePlan';
import { usd } from '@/lib/pricing';

export const metadata: Metadata = {
  title: 'Stakeout Office | Proprietary AI Search Infrastructure — Built From Bare Metal Up',
  description: `We built our own AI infrastructure — physical 5G Android phones, ColBERT pre-deploy scoring, our own contextual multi-armed bandit, and two feedback loops. Nothing on the market comes close. ${usd(OFFICE_PLAN.monthlyCents)}/month (${usd(officeYearCents())}/year) or included free with Agency Max.`,
};

export default function Page() {
  return <StakeoutOfficePage />;
}
