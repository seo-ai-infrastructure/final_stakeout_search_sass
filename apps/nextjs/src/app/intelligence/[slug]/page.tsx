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
  return { title: `${b.id}: ${b.title} | Stakeout Intelligence`, description: b.question, alternates: { canonical: '/intelligence/' + b.slug } };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const b = briefingBySlug((await params).slug);
  if (!b || b.external) notFound();
  return <BriefingPage b={b} />;
}
