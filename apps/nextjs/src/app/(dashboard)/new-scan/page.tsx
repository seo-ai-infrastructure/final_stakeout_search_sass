import Builder from '@/app/admin/new-map-scan/Builder';
import { workspace, builderProps } from '@/app/admin/new-map-scan/workspace';
import { usesClassic } from '@/app/admin/new-map-scan/routing';
import ConversationStudio from '@/components/conversation/ConversationStudio';
import { redirect } from 'next/navigation';
import { NewScanWizard } from '@/components/NewScanWizard';
import { CONVERSATION_SCAN_PATH, requestsConversationScan } from '@/lib/conversationScanPath';

export default async function NewScanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { surface } = params;
  const initialLoop = requestsConversationScan(surface);
  const account = await workspace();
  if (!account) redirect('/login?next=' + encodeURIComponent(initialLoop ? CONVERSATION_SCAN_PATH : '/new-scan'));
  if (!initialLoop && usesClassic(params)) return <NewScanWizard loopAvailable initialLoop={false} />;
  const props = await builderProps(account);
  if (initialLoop) return <ConversationStudio key={account.key} {...props} />;
  return <Builder key={account.key} {...props} loopPath={CONVERSATION_SCAN_PATH} />;
}
