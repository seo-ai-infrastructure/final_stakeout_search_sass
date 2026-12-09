import type { Metadata } from 'next';
import AIConversationDemo from '@/components/demo/AIConversationDemo';

export const metadata: Metadata = {
  title: 'AI Conversation Scan Preview | Stakeout Search',
  description: 'Explore four geographic layouts for a four-turn AI conversation scan. An interactive planning preview with 1, 9, 16, 24, 36, or 48 locations. Public planning preview; administrators can launch a single-point or 3 × 3 pilot.',
  robots: { index: false, follow: true },
};

export default function AIConversationDemoPage() {
  return <AIConversationDemo />;
}
