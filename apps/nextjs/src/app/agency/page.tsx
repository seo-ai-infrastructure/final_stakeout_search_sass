import type { Metadata } from 'next';
import StaticMarketingPage from '@/components/marketing/StaticMarketingPage';

export const dynamic = 'force-static';
export const metadata: Metadata = {
  title: 'Stakeout Search — Agency Rescue Sprints',
  description: "Bring us the account where you've already tried everything. We identify the visibility gap, implement the recovery work, and deliver white-label proof your client can actually believe.",
  alternates: { canonical: 'https://www.stakeoutsearch.com/agency' },
};

export default function Page() {
  return <StaticMarketingPage source="agency/index.html" headerClass="gh" allowInlineRuntime />;
}
