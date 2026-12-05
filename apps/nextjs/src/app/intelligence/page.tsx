import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import '@/components/marketing/fonts';
import { db } from '@stakeout/db';
import { IntelligenceHub } from '@/components/marketing/Intelligence';
import { CATEGORIES, type BriefingCategory } from '@/lib/intelligence';

/** /intelligence: the research hub. Open to everyone. */
const title = 'Mobile Search Research | Stakeout Intelligence';
const description = 'Explore archived mobile AI Overview audits and local call-click forecasting studies, with source evidence, explicit sample sizes, methods and limitations.';
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: 'https://www.stakeoutsearch.com/intelligence' },
  openGraph: { title, description, type: 'website', url: 'https://www.stakeoutsearch.com/intelligence', siteName: 'Stakeout Search' },
  twitter: { card: 'summary', title, description },
};
/** Searches with a saved recording URL, rounded down to the hundred, read at most once an hour. This does not verify each recording or its device/network metadata. No scan or customer is named. */
const receiptCount = unstable_cache(
  async (): Promise<number | null> => {
    try {
      const n = await db.gridPin.count({ where: { videoUrl: { not: null } } });
      return n >= 100 ? Math.floor(n / 100) * 100 : null;
    } catch {
      return null;
    }
  },
  ['intelligence-receipts'],
  { revalidate: 3600 },
);

export default async function Page({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category } = await searchParams;
  const filter = CATEGORIES.find((c) => !c.soon && c.key === category)?.key ?? null;
  return <IntelligenceHub receipts={await receiptCount()} filter={filter as BriefingCategory | null} />;
}
