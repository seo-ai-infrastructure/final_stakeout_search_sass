'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { isActiveLabConversation, labConversationReportHref, type LabConversationScan } from './useLabConversationLaunch';
import styles from './LabConversationHistory.module.css';

const statusText: Record<string, string> = {
  SCHEDULED: 'Scheduled', QUEUED: 'Queued', RUNNING: 'Running', PARTIAL: 'Partial',
  COMPLETED: 'Completed', FAILED: 'Failed', CANCELLED: 'Cancelled',
};

export default function LabConversationHistory({ scans, listError }: { scans: LabConversationScan[] | null; listError: string }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function revealLinkedHistory() {
      if (window.location.hash !== '#lab-conversation-history' || !details.current) return;
      details.current.open = true;
      details.current.scrollIntoView({ block: 'nearest' });
    }
    revealLinkedHistory();
    window.addEventListener('hashchange', revealLinkedHistory);
    return () => window.removeEventListener('hashchange', revealLinkedHistory);
  }, []);

  return <details id="lab-conversation-history" ref={details} className={styles.history}>
    <summary>Your Conversation Loop scans <ChevronRight size={15} aria-hidden="true" /></summary>
    {scans?.length ? <ul>{scans.map(scan => <li key={scan.id}>
      <Link href={labConversationReportHref(scan.id)}>
        <strong>{scan.targetBusiness}</strong>
        <span className={styles.query}>{scan.keyword}</span>
        <span className={styles.meta}>
          <time dateTime={scan.createdAt}>{new Date(scan.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</time>
          <span>{scan.totalPins} {scan.totalPins === 1 ? 'point' : 'points'}</span>
          <span>{statusText[scan.status] ?? 'Unknown'}</span>
        </span>
        {isActiveLabConversation(scan.status) && <small>{scan.completedPins + scan.failedPins} / {scan.totalPins} finished</small>}
      </Link>
    </li>)}</ul> : <p>{listError ? 'Your scan history is unavailable.' : scans ? 'Your first scan will appear here.' : 'Loading your scans…'}</p>}
  </details>;
}
