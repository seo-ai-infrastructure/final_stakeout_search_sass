import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import IntelligenceIndex from '@/components/marketing/IntelligenceIndex';
import { BRIEFINGS, CATEGORIES, briefingStatus, type BriefingCategory } from '@/lib/intelligence';

/** /intelligence: the research hub. Open to everyone. */
const title = 'Stakeout Intelligence | Original Search Research';
const description = 'Search moves. We keep the receipts. Explore original research on local search, AI Overviews and forecasting, with source captures, datasets and methods open to inspection.';
const canonical = 'https://www.stakeoutsearch.com/intelligence';
const shareImage = { url: canonical + '/opengraph-image', width: 1200, height: 630, alt: 'Stakeout Intelligence. Original research on AI Overview openings and local call-click forecasting.' };
export const metadata: Metadata = {
  metadataBase: new URL('https://www.stakeoutsearch.com'),
  title,
  description,
  alternates: { canonical },
  openGraph: { title, description, type: 'website', url: canonical, siteName: 'Stakeout Search', images: [shareImage] },
  twitter: { card: 'summary_large_image', title, description, images: [shareImage] },
};

/** The publication lists completed studies only; the research desk is explicitly separate. */
const published = BRIEFINGS.filter(briefing => briefingStatus(briefing) === 'published');
const schema = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'CollectionPage', '@id': canonical + '#collection', url: canonical, name: 'Stakeout Intelligence', description, inLanguage: 'en-US', publisher: { '@id': 'https://www.stakeoutsearch.com/#organization' }, mainEntity: { '@id': canonical + '#published-research' } },
    { '@type': 'ItemList', '@id': canonical + '#published-research', name: 'Published Stakeout Intelligence research', numberOfItems: published.length, itemListElement: published.map((briefing, index) => ({ '@type': 'ListItem', position: index + 1, url: canonical + '/' + briefing.slug, name: briefing.title })) },
  ],
};

export default async function Page({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category } = await searchParams;
  const filter = CATEGORIES.find((c) => !c.soon && c.key === category)?.key ?? null;
  return <><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} /><IntelligenceIndex filter={filter as BriefingCategory | null} /></>;
}
