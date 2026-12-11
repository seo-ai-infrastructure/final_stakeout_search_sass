import { redirect } from 'next/navigation';
import { CONVERSATION_SCAN_PATH } from '@/lib/conversationScanPath';

export default function LabConversationsPage() {
  redirect(CONVERSATION_SCAN_PATH);
}
