'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { reportOpen } from '@/lib/conversationReport';
import type { LabConversationProgressData } from '@/lib/labConversationReport';

const statusLabels: Record<string, string> = {
  QUEUED: 'Queued', SCHEDULED: 'Scheduled', PENDING: 'Pending', RUNNING: 'Running',
  COMPLETED: 'Completed', PARTIAL: 'Partially completed', FAILED: 'Failed', CANCELLED: 'Cancelled', CANCELED: 'Cancelled',
};

export default function LabConversationProgress({ scanId, initial }: {
  scanId: string;
  initial: LabConversationProgressData;
}) {
  const [scan, setScan] = useState(initial);
  const [message, setMessage] = useState('');
  const router = useRouter();

  useEffect(() => {
    if (!reportOpen(initial.status)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (document.visibilityState !== 'hidden') {
        try {
          const response = await fetch('/api/intelligence-lab/conversations/' + encodeURIComponent(scanId), {
            cache: 'no-store', signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          if ([401, 403, 404].includes(response.status)) {
            router.refresh();
            return;
          }
          if (!response.ok) throw new Error('Progress temporarily unavailable');
          const next: LabConversationProgressData = await response.json();
          if (controller.signal.aborted) return;
          setScan(next);
          setMessage('');
          if (!reportOpen(next.status)) {
            router.refresh();
            return;
          }
        } catch {
          if (controller.signal.aborted) return;
          setMessage('Checking progress again shortly.');
        }
      }
      timer = setTimeout(poll, 8000);
    }
    timer = setTimeout(poll, 4000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [scanId, initial.status, router]);

  const active = reportOpen(scan.status);
  return <section aria-labelledby="lab-progress-title" className="mx-auto max-w-3xl space-y-4 px-6 py-12">
    <p className="text-sm font-semibold text-slate-400">AI Conversation Loop</p>
    <h1 className="text-3xl font-semibold" id="lab-progress-title">{scan.targetBusiness}</h1>
    <p className="text-slate-300">{scan.keyword}</p>
    <div aria-live="polite" className="space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-5">
      <h2 className="text-lg font-semibold">{statusLabels[scan.status] ?? 'Scan status unavailable'}</h2>
      <p>{scan.completedPins} of {scan.totalPins} points completed{scan.failedPins ? ' · ' + scan.failedPins + ' failed' : ''}</p>
      <p className="text-sm text-slate-400">{message || (active
        ? 'Your report will open here when the scan finishes.'
        : scan.completedPins ? 'Opening your report…' : 'There are no completed points to report.')}</p>
    </div>
  </section>;
}
