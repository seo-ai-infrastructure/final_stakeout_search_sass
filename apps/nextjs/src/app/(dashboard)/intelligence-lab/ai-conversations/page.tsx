import type { Metadata } from 'next';
import Link from 'next/link';
import { InputError } from '@stakeout/core/grid';
import { requireLabConversationWorkspace } from '@/lib/labConversationAccess';
import LabConversationPlanner from '@/components/LabConversationPlanner';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'AI Conversation Loop · Intelligence Lab', robots: { index: false, follow: false } };

export default async function LabConversationsPage() {
  try {
    await requireLabConversationWorkspace();
  } catch (error) {
    if (!(error instanceof InputError) || error.status !== 403) throw error;
    return <section className="mx-auto max-w-3xl p-8"><h1 className="text-2xl font-semibold">AI Conversation Loop</h1>
      <p className="mt-3 text-slate-300">An active Intelligence Lab membership is required to run these scans.</p>
      <Link className="mt-4 inline-block underline" href="/intelligence-lab">Open Intelligence Lab</Link></section>;
  }
  return <LabConversationPlanner/>;
}
