import { redirect } from 'next/navigation';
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
  if (!user) redirect('/login');
  const navigation = await navigationForUser(user);
  return (
    <div className="min-h-screen">
      <WorkspaceNavigation initialNavigation={navigation} />
      {!user.emailVerifiedAt && <VerifyEmailBanner email={user.email} />}
      <main>{children}</main>
    </div>
  );
}
