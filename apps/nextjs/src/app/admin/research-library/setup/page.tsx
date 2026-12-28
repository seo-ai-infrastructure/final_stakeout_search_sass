import { notFound } from 'next/navigation';
import { builderProps, workspace } from '@/app/admin/new-map-scan/workspace';
import { hasResearchLibrary } from '@/lib/researchLibraryStore';
import ResearchSetup from './ResearchSetup';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false, nocache: true } };

export default async function ResearchSetupPage() {
  if (!(await hasResearchLibrary().catch(() => false))) notFound();
  const account = await workspace();
  if (!account?.uk) notFound();
  const inputs = await builderProps(account);
  return <ResearchSetup {...inputs} />;
}
