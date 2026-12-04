import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import '@/components/marketing/fonts';
import { db } from '@stakeout/db';
import { IntelligenceHub } from '@/components/marketing/Intelligence';
import { CATEGORIES, type BriefingCategory } from '@/lib/intelligence';

/** /intelligence: the research hub. Open to everyone. */
export const metadata: Metadata = {
  title: 'Stakeout Intelligence | Stakeout Search',
  description: 'Device-observed SERP telemetry, split-test variance audits and predictive models, built on searches run on real Android phones.',
  alternates: { canonical: '/intelligence' },
};
/** Searches kept with their screen recording, rounded down to the hundred, read at most once an hour. A total only: no scan or customer is named. */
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
