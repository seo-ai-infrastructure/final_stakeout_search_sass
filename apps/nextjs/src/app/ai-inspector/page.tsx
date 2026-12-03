import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import AiInspector from '@/components/marketing/AiInspector';

export const metadata: Metadata = {
  title: 'Stakeout AI Inspector: a free Chrome extension | Stakeout Search',
  description: 'Find the URLs embedded in Google’s AI answers, see which never appear in the citation list, and export them. A free Chrome extension for desktop; captures stay on your computer.',
  alternates: { canonical: '/ai-inspector' },
};

export default function Page() {
  return <AiInspector />;
}
