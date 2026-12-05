import { redirect } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/auth';
import { loginDestination } from '@/lib/loginDestination';
import LoginForm from './LoginForm';

/** Existing sessions do not need to sign in again, including links to registration mode. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  let signedIn = false;
  try {
    await getAuthenticatedUser();
    signedIn = true;
  } catch (error) {
    // Missing, expired, invalid, or blocked sessions are guests. Infrastructure errors are not.
    if (!(error instanceof Error && error.message === 'UNAUTHORIZED')) throw error;
  }

  if (signedIn) redirect(loginDestination((await searchParams).next));
  return <LoginForm />;
}
