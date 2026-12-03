'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { isAdLanding, loadGoogleTag } from '@/lib/googleTag';
import { rememberAdClick } from '@/lib/ga';

/** Google's tag on the public pages an ad can land on (see lib/googleTag.ts); nothing elsewhere. */
export default function GoogleTag() {
  const path = usePathname();
  // An ad click's ID is kept until sign-up, whichever page the ad landed on.
  useEffect(() => { rememberAdClick(); }, []);
  useEffect(() => {
    if (path && isAdLanding(path)) loadGoogleTag(true);
  }, [path]);
  return null;
}
