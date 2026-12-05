import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import '@/components/marketing/fonts';
import { BriefingPage } from '@/components/marketing/Intelligence';
import { BRIEFINGS, briefingBySlug } from '@/lib/intelligence';

/** /intelligence/<slug>: one briefing. Open to everyone. */
// A briefing that is a page of its own (external) is served as a static file, not from here.
export const generateStaticParams = () => BRIEFINGS.filter((b) => !b.external).map((b) => ({ slug: b.slug }));
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = briefingBySlug((await params).slug);
  if (!b) return {};
  const title = `${b.id}: ${b.shortTitle ?? b.title} | Stakeout Intelligence`;
  const description = b.standfirst ?? b.question;
  const url = 'https://www.stakeoutsearch.com/intelligence/' + b.slug;
  return {
    title,
    description,
    alternates: { canonical: url },
    ...(b.author ? { authors: [{ name: b.author }] } : {}),
    openGraph: { title, description, url, siteName: 'Stakeout Search', type: 'article', ...(b.published ? { publishedTime: b.published } : {}) },
    twitter: { card: 'summary', title, description },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const b = briefingBySlug((await params).slug);
  if (!b || b.external) notFound();
  return <BriefingPage b={b} />;
}
