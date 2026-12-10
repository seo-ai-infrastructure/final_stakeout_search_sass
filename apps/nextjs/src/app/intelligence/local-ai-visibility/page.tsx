import type { Metadata } from 'next';
import StaticMarketingPage from '@/components/marketing/StaticMarketingPage';

export const dynamic = 'force-static';

const title = 'Local AI Visibility: Business Inclusion, Display Order and Source Attribution';
const description = 'An observational analysis of 69 mobile Google Search scans, 973 readable business rosters and 1,047 parsed presence records. Six figures examine card inclusion, display order, website attribution and local placement.';
const url = 'https://www.stakeoutsearch.com/intelligence/local-ai-visibility';
const published = '2026-12-10';

export const metadata: Metadata = {
  title: title + ' | Stakeout Intelligence',
  description,
  alternates: { canonical: url },
  authors: [{ name: 'Stakeout Search Intelligence' }],
  robots: { index: true, follow: true },
  openGraph: {
    title, description, url, siteName: 'Stakeout Search', type: 'article',
    publishedTime: published, modifiedTime: published,
  },
  twitter: { card: 'summary', title, description },
};

const structuredData = {
  '@context': 'https://schema.org',
  '@type': 'ScholarlyArticle',
  '@id': url + '#article',
  headline: title,
  description,
  url,
  mainEntityOfPage: url,
  inLanguage: 'en-US',
  datePublished: published,
  dateModified: published,
  author: { '@type': 'Organization', name: 'Stakeout Search Intelligence', url: 'https://www.stakeoutsearch.com/intelligence' },
  publisher: { '@type': 'Organization', name: 'Stakeout Search', url: 'https://www.stakeoutsearch.com' },
  isAccessibleForFree: true,
  articleSection: 'Local AI search',
  keywords: ['Google AI Overviews', 'local search', 'business visibility', 'source attribution', 'observational analysis'],
  citation: [
    'https://developers.google.com/search/docs/fundamentals/ai-optimization-guide',
    'https://developers.google.com/search/docs/fundamentals/gen-ai-attribution-factuality',
    'https://support.google.com/business/answer/7091?hl=en',
    'https://doi.org/10.18653/v1/2023.findings-emnlp.467',
    'https://doi.org/10.1371/journal.pmed.0040297',
  ],
};

/** Public research; account navigation is supplied by the shared static-article shell. */
export default function Page() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }} />
    <StaticMarketingPage source="intelligence/local-ai-visibility/index.html" allowInlineRuntime />
  </>;
}
