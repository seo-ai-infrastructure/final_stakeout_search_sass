import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadSharedConversation } from '@/lib/conversationShareStore';
import SharedConversationReport from './SharedConversationReport';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'AI Conversation Loop Report | Stakeout Search',
  robots: {index: false, follow: false, noarchive: true},
  referrer: 'no-referrer',
};

export default async function Page({params, searchParams}: {
  params: Promise<{token: string}>;
  searchParams: Promise<{tab?: string}>;
}) {
  const [{token}, {tab}] = await Promise.all([params, searchParams]);
  const snapshot = await loadSharedConversation(token);
  if (!snapshot || !snapshot.points.length) notFound();
  return <SharedConversationReport snapshot={snapshot} initialCompetitors={tab === 'competitors'}/>;
}
