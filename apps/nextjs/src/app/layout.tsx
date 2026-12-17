// apps/nextjs/src/app/layout.tsx
import React from 'react';
import type { Metadata } from 'next';
import '@/lib/fonts';
import './globals.css';
import GoogleTag from '@/components/GoogleTag';
import MetaPixel from '@/components/MetaPixel';
import { gtmInline } from '@/lib/googleTagManager';
import { NavigationProvider } from '@/components/NavigationProvider';
export const metadata: Metadata = {
  title: 'Stakeout • Real-Device Mobile Search & AI GeoGrid Intelligence',
  description:
    'Device-observed local rank tracking across Google Maps, Mobile Chrome, Google App, and AI Overviews.',
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <head>
        {/* The site's Google tag: first in <head> on every page (see lib/googleTagManager.ts for the rule and the few private pages it stays off). */}
        <script dangerouslySetInnerHTML={{ __html: gtmInline() }} />
      </head>
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        <NavigationProvider>{children}</NavigationProvider>
        <GoogleTag />
        <MetaPixel />
      </body>
    </html>
  );
}
