import { notFound } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/auth';
import WebinarHost from '@/components/WebinarHost';

export const metadata = { title: 'Webinar host view' };
export const dynamic = 'force-dynamic';
/** The host's controls for the webinar page. The admin's alone. */
export default async function Page() {
  if ((await getAuthenticatedUser()).role !== 'ADMIN') notFound();
  return <WebinarHost slug="green-grids-dead-phones" />;
}
