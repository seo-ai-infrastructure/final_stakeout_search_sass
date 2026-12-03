import LearningCenter from '@/components/LearningCenter';

export const metadata = { title: 'Learning Center | Stakeout Search' };
export const dynamic = 'force-dynamic';

/** The Learning Center: free videos for every signed-in account (the dashboard layout sends anyone else to sign in). */
export default function Page() {
  return <LearningCenter />;
}
