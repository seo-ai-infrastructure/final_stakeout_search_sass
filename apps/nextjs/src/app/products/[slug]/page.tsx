import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import '@/components/marketing/fonts';
import '@/components/marketing/marketing.css';
import { SiteHeader, SiteFooter } from '@/components/marketing/SiteChrome';
import { HREF } from '@/components/marketing/links';
import { ACCOUNT_PLANS } from '@stakeout/core/gbpPlans';
import { getSettings } from '@stakeout/core/settings';
import { PRODUCTS, productOf } from '@/lib/products';
import { BUSINESS } from '@/lib/business';

const SITE = 'https://www.stakeoutsearch.com';
const money = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });

export const revalidate = 60;
export const generateStaticParams = () => PRODUCTS.map((p) => ({ slug: p.slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = productOf((await params).slug);
  if (!p) return {};
  const d = ACCOUNT_PLANS[p.plan];
  return {
    title: p.title,
    description: `${p.title}. ${money(p.cents)} for one year: ${d.points.toLocaleString('en-US')} phone sessions a month of local rank scans run on real phones. Instant digital delivery.`,
    alternates: { canonical: `${SITE}/products/${p.slug}` },
    openGraph: { title: p.title, images: [SITE + p.image], url: `${SITE}/products/${p.slug}` },
  };
}

/** One product, one price, one buy button: the page a Google Merchant Center item links to. */
export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = productOf((await params).slug);
  // The plans must be on sale for the page to exist.
  if (!p || !(await getSettings().catch(() => null))?.newPlansLive) notFound();
  const d = ACCOUNT_PLANS[p.plan];
  const price = money(p.cents);
  const included = [
    `${d.points.toLocaleString('en-US')} phone sessions every month for 12 months (one session is one real phone search at one grid point)`,
    d.locations === null ? 'No limit on the businesses you scan each month' : `Up to ${d.locations} businesses scanned each month`,
    d.seats === null ? 'No limit on team sign-ins' : d.seats === 1 ? '1 sign-in' : `${d.seats} team sign-ins`,
    'Google Maps, mobile search and AI Overview results recorded on real Android phones, with a screen recording of every point',
    ...(d.whiteLabel ? ['Reports under your own agency name and colours'] : []),
    ...(d.priority ? ['Your scans go first in the queue'] : []),
  ];
  const ld = {
    '@context': 'https://schema.org', '@type': 'Product', name: p.title, image: [SITE + p.image], sku: p.slug,
    description: `One year of Stakeout Search ${d.name}: local rank scans run on real phones.`,
    brand: { '@type': 'Brand', name: 'Stakeout Search' },
    offers: {
      '@type': 'Offer', url: `${SITE}/products/${p.slug}`, price: (p.cents / 100).toFixed(2), priceCurrency: 'USD', availability: 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: BUSINESS.legal },
      shippingDetails: { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: '0.00', currency: 'USD' }, shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'US' } },
    },
  };
  return (
    <div className="mk min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="grid items-start gap-10 lg:grid-cols-[1.1fr_1fr]">
          <div className="overflow-hidden rounded-2xl border border-[#1b2431] bg-[#0c1118]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.image} alt={p.imageAlt} className="block h-auto w-full" />
          </div>
          <div>
            <h1 className="mk-display text-3xl font-bold sm:text-4xl">{p.title}</h1>
            <p className="mt-3 text-[#9aa7b8]">{d.blurb} One year of Stakeout Search, the local rank tracker that runs every search on a real phone.</p>
            <p className="mt-6 flex flex-wrap items-baseline gap-x-3">
              <span className="mk-display text-5xl font-bold text-white">{price}</span>
              <span className="text-[#9aa7b8]">for one year, billed once today</span>
            </p>
            <a href={HREF.plansYearly} className="mk-btn-primary mt-6 inline-flex min-h-[52px] items-center rounded-xl px-7 text-base font-bold">Buy now · {price}</a>
            <p className="mt-3 text-sm text-[#9aa7b8]">You create your account, then pay by card through Stripe. Instant digital delivery, $0.00 shipping. Renews each year at {price} until cancelled; cancel any time at no charge.</p>
            <h2 className="mt-8 text-lg font-semibold text-white">What you get</h2>
            <ul className="mt-3 space-y-2.5 text-[#c9d3df]">
              {included.map((x) => <li key={x} className="ml-5 list-disc">{x}</li>)}
            </ul>
            <p className="mt-8 text-sm leading-relaxed text-[#9aa7b8]">
              Sold by {BUSINESS.legal}, {BUSINESS.place}. Questions: <a className="text-[#7aa7ff] hover:underline" href={'mailto:' + BUSINESS.support}>{BUSINESS.support}</a>.{' '}
              <Link className="text-[#7aa7ff] hover:underline" href="/refund-policy">Refund policy</Link> · <Link className="text-[#7aa7ff] hover:underline" href="/shipping-delivery">Delivery</Link> · <Link className="text-[#7aa7ff] hover:underline" href="/terms">Terms</Link> · <Link className="text-[#7aa7ff] hover:underline" href="/pricing">All plans, monthly too</Link>
            </p>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
