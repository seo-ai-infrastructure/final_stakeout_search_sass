import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { CONVERSATION_SCAN_PATH, CONVERSATION_SCAN_REQUEST_HEADER } from '@/lib/conversationScanPath';
import { getAuthenticatedUser } from '@/lib/auth';
import { navigationForUser } from '@/lib/navigationServer';
import { WorkspaceNavigation } from '@/components/WorkspaceNavigation';
import { VerifyEmailBanner } from '@/components/VerifyEmailBanner';
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user) {
    const fromLoop = (await headers()).get(CONVERSATION_SCAN_REQUEST_HEADER) === '1';
    redirect(fromLoop ? '/login?next=' + encodeURIComponent(CONVERSATION_SCAN_PATH) : '/login');
  }
  const navigation = await navigationForUser(user);
  return (
    <div className="min-h-screen">
      <WorkspaceNavigation initialNavigation={navigation} />
      {!user.emailVerifiedAt && <VerifyEmailBanner email={user.email} />}
      <main>{children}</main>
    </div>
  );
}
