import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import WhiteLabelServiceDetail from '@/components/WhiteLabelServiceDetail';
import { requireServiceAccount } from '@/lib/serviceAccess';
import { isServiceAvailable } from '@/lib/serviceCatalog';
import { canonicalServiceDetailSlug, serviceDetailBySlug } from '@/lib/serviceDetails';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const detail = serviceDetailBySlug(canonicalServiceDetailSlug(slug));
  return {
    title: detail ? detail.title + ' | Stakeout Search' : 'Agency Partner Fulfillment | Stakeout Search',
    description: detail?.overview,
    robots: { index: false, follow: false },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    await requireServiceAccount();
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHORIZED') redirect('/login?next=' + encodeURIComponent('/services/' + slug));
    throw error;
  }
  const canonicalSlug = canonicalServiceDetailSlug(slug);
  const detail = serviceDetailBySlug(canonicalSlug);
  if (!detail) notFound();
  if (!isServiceAvailable(detail.service)) redirect('/services');
  if (canonicalSlug !== slug) redirect('/services/' + canonicalSlug);
  return <WhiteLabelServiceDetail detail={detail} />;
}
