import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import '@/components/marketing/fonts';
import { BriefingPage } from '@/components/marketing/Intelligence';
import { BRIEFINGS, briefingBySlug } from '@/lib/intelligence';

/** /intelligence/<slug>: one briefing. Open to everyone. */
export const generateStaticParams = () => BRIEFINGS.map((b) => ({ slug: b.slug }));
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = briefingBySlug((await params).slug);
  if (!b) return {};
  return { title: `${b.id}: ${b.title} | Stakeout Intelligence`, description: b.question, alternates: { canonical: '/intelligence/' + b.slug } };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const b = briefingBySlug((await params).slug);
  if (!b) notFound();
  return <BriefingPage b={b} />;
}
