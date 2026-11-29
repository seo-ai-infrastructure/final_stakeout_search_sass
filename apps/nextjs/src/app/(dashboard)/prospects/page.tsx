import { notFound } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/auth';
import { canProspect, prospectingLive } from '@/lib/prospectAccess';
import Prospects from '@/components/Prospects';

export const metadata = { title: 'Prospects' };
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await canProspect(await getAuthenticatedUser()))) notFound();
  return <Prospects live={await prospectingLive()} />;
}
