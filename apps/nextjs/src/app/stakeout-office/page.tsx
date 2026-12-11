import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import StakeoutOfficePage from '@/components/marketing/StakeoutOfficePage';
import { OFFICE_PLAN, officeYearCents } from '@stakeout/core/officePlan';
import { usd } from '@/lib/pricing';

export const metadata: Metadata = {
  title: 'Stakeout Office | Seven Specialist Desks on Real-Phone Evidence',
  description: `Turn saved real-phone scans, Google Business Profiles, Search Console, and GA4 into client-ready intelligence briefs — zero extra phone sessions. ${usd(OFFICE_PLAN.monthlyCents)}/month (${usd(officeYearCents())}/year) or included free with Agency Max.`,
};

export default function Page() {
  return <StakeoutOfficePage />;
}
