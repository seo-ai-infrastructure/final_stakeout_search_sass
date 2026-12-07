'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Clock3, Loader2, LockKeyhole, Pause, Play, Repeat2, TriangleAlert } from 'lucide-react';
import type { OfficeAssignment } from '@stakeout/core/officeAutomation';
import styles from './OfficeAutomationPanel.module.css';

type Props = {
  scan: { id: string; campaignId?: string | null; targetBusiness: string; keyword: string } | null;
  canAnalyze: boolean;
  workerReady: boolean;
};
type Inventory = { assignments: OfficeAssignment[]; canManage: boolean; limits?: { dailyBriefs: number } };
const when = (value: string | null | undefined) => value && Number.isFinite(new Date(value).getTime())
  ? new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not yet';

export default function OfficeAutomationPanel({ scan, canAnalyze, workerReady }: Props) {
  const [data, setData] = useState<Inventory | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showAll, setShowAll] = useState(false);
  const request = useRef<AbortController | null>(null);
  const selectedRule = data?.assignments.find((item) => item.campaignId === scan?.campaignId);
  const activeCount = data?.assignments.filter((item) => item.active).length ?? 0;
  const canEnable = Boolean(data?.canManage && canAnalyze && workerReady && scan?.campaignId);

  const load = useCallback(async () => {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller; setLoading(true);
    try {
      const response = await fetch('/api/office/assignments', { cache: 'no-store', signal: controller.signal });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(body.assignments)) throw new Error(typeof body.error === 'string' ? body.error : 'Automatic assignments are unavailable.');
      if (!controller.signal.aborted) { setData(body as Inventory); setError(''); }
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Automatic assignments could not be loaded.'); }
    finally { if (request.current === controller) request.current = null; if (!controller.signal.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); request.current?.abort(); request.current = null; };
  }, [load]);
  useEffect(() => { setConfirmed(false); setNotice(''); }, [scan?.id]);

  async function mutate(action: 'create' | 'pause' | 'resume', id?: string) {
    if (busy || !data?.canManage || (action !== 'pause' && (!canAnalyze || !workerReady))) return;
    if (action === 'create' && (!scan || !confirmed)) return;
    setBusy(id || 'create'); setError(''); setNotice('');
    try {
      const response = await fetch('/api/office/assignments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'create' ? { action, scanId: scan!.id } : { action, id }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.assignment) throw new Error(typeof body.error === 'string' ? body.error : 'The automatic assignment could not be saved.');
      const assignment = body.assignment as OfficeAssignment;
      setData((current) => current ? { ...current, assignments: [assignment, ...current.assignments.filter((item) => item.id !== assignment.id)] } : current);
      setConfirmed(false);
      setNotice(action === 'pause' ? 'Rule paused. New scan completions will not be picked up by this rule.' : 'Rule saved. Only eligible future scan completions in this campaign will trigger a verified brief.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The rule could not be saved.'); }
    finally { setBusy(null); }
  }

  return <section className={styles.panel} aria-labelledby="office-automatic-title">
    <header className={styles.header}><h2 id="office-automatic-title"><Repeat2 size={14} /> Automatic reviews</h2><span className={styles.count}>{activeCount} active</span></header>
    <div className={styles.body}>
      <p className={styles.intro}>Create a verified brief after a future scan finishes in the selected campaign. Automatic reviews use saved evidence, with no new scans or AI model calls.</p>
      {data?.limits && <p className={styles.hint} style={{ marginTop: -5, marginBottom: 13 }}>Up to {data.limits.dailyBriefs} automatic briefs per account per UTC day. Additional eligible completions stay queued.</p>}
      {loading && !data ? <div className={styles.loading}><Loader2 size={13} className={styles.spin} /> Loading campaign rules…</div> : <>
        {scan ? <div className={styles.scope}><strong>{scan.targetBusiness}</strong><small>“{scan.keyword}” · selected scan’s campaign</small></div> : <p className={styles.hint}>Choose a completed scan above to select its campaign.</p>}
        {data && !data.canManage ? <div className={styles.lock}><LockKeyhole size={13} /><span>The account owner manages automatic reviews. Existing rules are visible below.</span></div> : selectedRule?.active ? <p className={styles.saved}><Check size={13} /><span>Future verified reviews are enabled for this campaign.</span></p> : <>
          <label className={styles.toggle}><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={!canEnable || Boolean(busy)} /><strong>Automatically review future scans in this campaign</strong></label>
          <p className={styles.hint}>Previous scans are not replayed. Resuming a rule starts from new eligible completions.</p>
          <button type="button" className={`${styles.button} ${styles.enable}`} disabled={!canEnable || !confirmed || Boolean(busy)} onClick={() => void mutate(selectedRule ? 'resume' : 'create', selectedRule?.id)}>{busy ? <Loader2 size={12} className={styles.spin} /> : <Repeat2 size={12} />}{selectedRule ? 'Resume future reviews' : 'Enable future reviews'}</button>
        </>}
        {canAnalyze && !workerReady && <p className={styles.hint}><Clock3 size={11} style={{ display: 'inline', verticalAlign: 'text-bottom', marginRight: 4 }} />Automatic reviews will be available when the updated analyst worker connects.</p>}
        {scan && !scan.campaignId && <p className={styles.hint}>This scan does not have a campaign binding yet.</p>}
      </>}
      {notice && <p className={styles.saved} role="status"><Check size={12} /><span>{notice}</span></p>}
      {error && <div className={styles.error} role="alert"><TriangleAlert size={12} /><span>{error}{!data && <button className={styles.ruleButton} type="button" onClick={() => void load()} style={{ display: 'block', marginTop: 6 }}>Try again</button>}</span></div>}
      {data && data.assignments.length > 0 && <div className={styles.list}><p className={styles.listLabel}>Account campaign rules</p>{data.assignments.slice(0, showAll ? undefined : 4).map((assignment) => <article className={styles.rule} key={assignment.id}><div className={styles.ruleTop}><p className={styles.ruleName}>{assignment.targetBusiness}</p><span className={styles.status} data-active={assignment.active}>{assignment.active ? 'Active' : 'Paused'}</span></div><p className={styles.ruleQuery}>{assignment.keyword}</p><div className={styles.ruleActions}><span className={styles.ruleTime}>{assignment.lastRunAt ? `Last assigned ${when(assignment.lastRunAt)}` : 'Waiting for a future scan'}</span>{data.canManage && <button className={styles.ruleButton} type="button" disabled={Boolean(busy) || (!assignment.active && (!canAnalyze || !workerReady))} onClick={() => void mutate(assignment.active ? 'pause' : 'resume', assignment.id)}>{busy === assignment.id ? <Loader2 size={10} className={styles.spin} /> : assignment.active ? <Pause size={10} /> : <Play size={10} />}{assignment.active ? 'Pause' : 'Resume'}</button>}</div>{assignment.waitingCount > 0 && <p className={styles.hint}>{assignment.waitingCount} completion{assignment.waitingCount === 1 ? '' : 's'} waiting for review.</p>}{assignment.lastReason && <p className={styles.hint}>{assignment.lastReason}</p>}</article>)}{data.assignments.length > 4 && <button type="button" className={styles.ruleButton} aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>{showAll ? 'Show fewer rules' : `Show all ${data.assignments.length} rules`}</button>}</div>}
    </div>
  </section>;
}
