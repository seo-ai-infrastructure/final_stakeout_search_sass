import { ACCOUNT_PLANS, ACCOUNT_PLAN_ORDER } from '@stakeout/core/gbpPlans';
import { POCKET } from '@/lib/pricing';

const SITE = 'https://www.stakeoutsearch.com';

/**
 * Who we are and what the software is, for search engines (homepage only: never on shared reports
 * or an agency's own domain). Only facts the site itself states; prices come from the price list.
 */
export default function OrganizationSchema({ pocket }: { pocket: boolean }) {
  const prices = [...(pocket ? [POCKET.cents] : []), ...ACCOUNT_PLAN_ORDER.map((p) => ACCOUNT_PLANS[p].tiers[0].cents)];
  const usd = (c: number) => (c / 100).toFixed(2);
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization', '@id': SITE + '/#organization', name: 'Stakeout Search', legalName: 'Marketing Divine LLC', url: SITE, email: 'support@stakeoutsearch.com',
        logo: { '@type': 'ImageObject', url: SITE + '/brand/stakeout-logo.png', width: 900, height: 569 },
        address: { '@type': 'PostalAddress', addressLocality: 'Lakeland', addressRegion: 'FL', addressCountry: 'US' },
      },
      {
        '@type': 'SoftwareApplication', '@id': SITE + '/#software', name: 'Stakeout Search', applicationCategory: 'BusinessApplication', applicationSubCategory: 'Local SEO & AI Search Intelligence Software',
        operatingSystem: 'Web', url: SITE, publisher: { '@id': SITE + '/#organization' },
        featureList: [
          'Local map grid rank tracking run on real Android phones, with a screen recording of every point',
          'Google AI Overview monitoring: when one appears, whom it names and which sites it cites',
          'Google Business Profile, Search Console and Google Analytics reporting in one place',
          'Google Business Profile post scheduling',
          'Model Context Protocol (MCP) server for Claude and ChatGPT',
        ],
        offers: { '@type': 'AggregateOffer', priceCurrency: 'USD', lowPrice: usd(Math.min(...prices)), highPrice: usd(Math.max(...prices)), offerCount: prices.length, url: SITE + '/pricing' },
      },
    ],
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />;
}
