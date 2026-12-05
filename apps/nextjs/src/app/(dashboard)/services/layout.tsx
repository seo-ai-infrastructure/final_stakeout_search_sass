import { redirect } from 'next/navigation';
import { requireServiceAccount } from '@/lib/serviceAccess';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

/** Applies to the service catalog and every service detail page below it. No paid plan is required. */
export default async function ServicesLayout({ children }: { children: React.ReactNode }) {
  try {
    await requireServiceAccount();
  } catch (e) {
    if (e instanceof Error && e.message === 'UNAUTHORIZED') redirect('/login?next=%2Fservices');
    throw e;
  }
  return children;
}
