import { forbidden } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/auth';
import Prospects from '@/components/Prospects';

export const metadata = { title: 'Prospects' };
export default async function Page() {
  if ((await getAuthenticatedUser()).role !== 'ADMIN') forbidden();
  return <Prospects />;
}
