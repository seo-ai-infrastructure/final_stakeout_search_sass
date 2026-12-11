'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { LAB, labOpen } from '@/lib/labOffer';
import styles from './OfficeBetaAnnouncement.module.css';

/** One expiring offer across public and signed-in product navigation. */
export function OfficeBetaAnnouncement() {
  const pathname = usePathname();
  // Check the live clock after hydration so a cached page cannot keep advertising an expired offer.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const refresh = () => setOpen(labOpen());
    refresh();
    const remaining = Date.parse(LAB.closes) - Date.now();
    const timeout = remaining > 0 ? window.setTimeout(refresh, Math.min(remaining + 1, 2_147_483_647)) : undefined;
    document.addEventListener('visibilitychange', refresh);
    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  if (!open || /^\/(?:share|s|embed|reports)(?:\/|$)/.test(pathname ?? '')) return null;

  return <aside className={styles.banner} aria-label="Stakeout Office beta offer">
    <div className={styles.inner}>
      <span className={styles.badge}>Lab reopened</span>
      <p className={styles.copy}><strong>Prepay 3 months and get Stakeout Office beta access.</strong><span>Seven specialist workflows for your saved evidence. Enrollment closes {LAB.closesLabel}.</span></p>
      <a href="/lab#options" className={styles.link}>See plans &amp; beta access<ArrowRight size={16} aria-hidden="true" /></a>
    </div>
  </aside>;
}
