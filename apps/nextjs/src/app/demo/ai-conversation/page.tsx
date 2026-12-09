import type { Metadata } from 'next';
import AIConversationDemo from '@/components/demo/AIConversationDemo';

export const metadata: Metadata = {
  title: 'AI Conversation Scan | Stakeout Search',
  description: 'Plan four-turn AI conversation scans across your market. Administrators can launch 1, 9, or 16 locations with the same map layout and prompts; larger samples remain planning previews.',
  robots: { index: false, follow: true },
};

export default function AIConversationDemoPage() {
  return <AIConversationDemo />;
}
