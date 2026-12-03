'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { isAdLanding, loadGoogleTag } from '@/lib/googleTag';
import { gaUpgradeClicked, gaViewPricing, rememberAdClick } from '@/lib/ga';

/** Google's tag on the public pages an ad can land on (see lib/googleTag.ts); nothing elsewhere. */
export default function GoogleTag() {
  const path = usePathname();
  // An ad click's ID is kept until sign-up, whichever page the ad landed on.
  useEffect(() => { rememberAdClick(); }, []);
  // The pricing page seen; and a click on any link to the plan page (upgrade intent).
  useEffect(() => { if (path === '/pricing') gaViewPricing(); }, [path]);
  useEffect(() => {
    const on = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      const href = a?.getAttribute('href') ?? '';
      if (/tab(=|%3D)plan/.test(href)) gaUpgradeClicked();
    };
    document.addEventListener('click', on, true);
    return () => document.removeEventListener('click', on, true);
  }, []);
  useEffect(() => {
    if (path && isAdLanding(path)) loadGoogleTag(true);
  }, [path]);
  return null;
}
