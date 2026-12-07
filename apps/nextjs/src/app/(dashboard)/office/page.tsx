import { Suspense } from 'react';
import type { Metadata } from 'next';
import StakeoutOffice from '@/components/StakeoutOffice';

export const metadata: Metadata = {
  title: 'Stakeout Office | Stakeout Search',
  description: 'Your client evidence, organized into durable assignments and inspectable findings.',
  robots: { index: false, follow: false },
};

export default function OfficePage() {
  return <Suspense fallback={<div style={{ minHeight: '70vh', background: '#f7f8f5', padding: 36, color: '#737a7a' }}>Opening Stakeout Office…</div>}><StakeoutOffice /></Suspense>;
}
