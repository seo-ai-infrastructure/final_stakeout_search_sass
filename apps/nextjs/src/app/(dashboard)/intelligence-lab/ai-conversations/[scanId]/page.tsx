import type { Metadata } from 'next';
import Link from 'next/link';
import { CONVERSATION_SCAN_PATH } from '@/lib/conversationScanPath';
import { notFound, redirect } from 'next/navigation';
import { InputError } from '@stakeout/core/grid';
import { labConversationReport } from '@/lib/labConversationReport';
import SharedConversationReport from '@/app/share/conversation/[token]/SharedConversationReport';
import LabConversationProgress from './LabConversationProgress';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;
export const metadata: Metadata = {
  title: 'AI Conversation Loop Report | Intelligence Lab',
  robots: { index: false, follow: false, noarchive: true },
  referrer: 'no-referrer',
};

export default async function Page({ params, searchParams }: {
  params: Promise<{ scanId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { scanId } = await params;
  const { tab } = await searchParams;
  const view = await labConversationReport(scanId).catch(error => {
    if (error instanceof InputError && error.status === 404) notFound();
    if (error instanceof InputError && error.status === 403) redirect('/intelligence-lab');
    if (error instanceof Error && error.message === 'UNAUTHORIZED') {
      redirect('/login?next=' + encodeURIComponent('/intelligence-lab/ai-conversations/' + scanId));
    }
    throw error;
  });
  return <>
    <nav aria-label="Scan navigation" className="px-5 py-3 text-sm print:hidden">
      <Link className="text-slate-300 hover:text-white hover:underline" href={CONVERSATION_SCAN_PATH + '#lab-conversation-history'}>← My Conversation Loop scans</Link>
    </nav>
    {view.snapshot && view.snapshot.points.length ? <>
      {!!view.readFailures && <p role="status" className="px-5 py-2 text-sm text-amber-200">Some turn results could not be loaded. Reload this report to retry.</p>}
      <SharedConversationReport snapshot={view.snapshot} initialCompetitors={tab === 'competitors'} />
    </> : <LabConversationProgress key={scanId + view.progress.status} scanId={scanId} initial={view.progress} />}
  </>;
}
