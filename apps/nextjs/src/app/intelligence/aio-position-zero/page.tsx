import type { Metadata } from 'next';
import StaticMarketingPage from '@/components/marketing/StaticMarketingPage';

export const dynamic = 'force-static';
const title = 'AIO Position Zero: Who gets named before the cards?';
const description = 'Explore 1,794 completed mobile search captures across 149 scans and 9 industries. Original recordings, archived screenshots, AI Answer receipts, and audited opening mentions.';
const url = 'https://www.stakeoutsearch.com/intelligence/aio-position-zero';
export const metadata: Metadata = {
  title: title + ' | Stakeout Intelligence',
  description,
  alternates: { canonical: url },
  openGraph: { title, description, type: 'article', url },
};

/** The article stays public and static; only its shared navigation checks the visitor's session. */
export default function Page() {
  return <StaticMarketingPage source="intelligence/aio-position-zero/index.html" />;
}
