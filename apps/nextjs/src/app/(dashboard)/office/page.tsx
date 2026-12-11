import { Suspense } from 'react';
import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import StakeoutOffice from '@/components/StakeoutOffice';

export const metadata: Metadata = {
  title: 'Stakeout Office | Stakeout Search',
  description: 'Seven specialist intelligence desks running on your saved Stakeout evidence — zero extra phone sessions.',
  robots: { index: false, follow: false },
};

export default function OfficePage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: '100vh',
            background: '#0d100f',
            padding: 40,
            color: '#8f9b91',
            fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
            fontSize: 15,
          }}
        >
          Opening Stakeout Office…
        </div>
      }
    >
      <StakeoutOffice />
    </Suspense>
  );
}
