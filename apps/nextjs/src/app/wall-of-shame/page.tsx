import type { Metadata } from 'next';
import StaticMarketingPage from '@/components/marketing/StaticMarketingPage';

export const dynamic = 'force-static';
const title = 'The Rank Tracker Wall of Shame | Stakeout Search';
const description = 'Head-to-head benchmarks on identical GPS coordinates: what legacy map-grid rank trackers reported against what real 5G Android phones showed, with the unedited screen recordings.';
const url = 'https://www.stakeoutsearch.com/wall-of-shame';
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: { title, description, type: 'article', url, images: [{ url: url + '/wall-hero.jpg', width: 1774, height: 887 }] },
  twitter: { card: 'summary_large_image' },
};

export default function Page() {
  return <StaticMarketingPage source="wall-of-shame/index.html" headerClass="gh" allowInlineRuntime />;
}
