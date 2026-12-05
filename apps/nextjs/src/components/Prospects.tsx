'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { gaBrief, goPay } from '@/lib/ga';
import type { DiscoveryCandidate, DiscoverySource } from '@/lib/prospectDiscoveryCore';
import ProspectDashboard from '@/components/ProspectDashboard';
import ProspectFinder from '@/components/ProspectFinder';
import ProspectDetailDrawer, { prospectDate, type ProspectDetail, type ProspectSourceContext } from '@/components/ProspectDetailDrawer';
import styles from './Prospects.module.css';

type Pack = { key: string; briefs: number; cents: number };
type Account = { packs?: Pack[]; held?: number; admin?: boolean };
type PendingUnlock = { candidate: DiscoveryCandidate; source: DiscoverySource };
async function call<T>(url: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { method, cache: 'no-store', signal, ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'That did not work. Please try again.');
  return result as T;
}

function UnlockConfirmation({ pending, balance, admin, busy, error, onCancel, onConfirm, onBuy }: { pending: PendingUnlock; balance: number; admin: boolean; busy: boolean; error: string; onCancel: () => void; onConfirm: () => void; onBuy: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { candidate, source } = pending;
  useEffect(() => {
    const element = dialog.current;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    element?.showModal(); document.body.style.overflow = 'hidden';
    return () => { element?.close(); document.body.style.overflow = overflow; if (origin?.isConnected) origin.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={dialog} className={styles.confirm} aria-labelledby="unlock-prospect-title" onCancel={(event) => { if (busy) event.preventDefault(); else onCancel(); }}>
    <p className={styles.eyebrow}>Prospect brief</p><h2 id="unlock-prospect-title">Unlock {candidate.name}?</h2>
    <p>{admin ? 'Admin unlocks do not use your brief balance.' : <>This uses <strong>1 Prospect Brief</strong>. You have <strong>{balance.toLocaleString('en-US')}</strong> available.</>}</p>
    <p>The brief uses the full <strong>“{source.keyword}”</strong> source scan completed <strong>{prospectDate(source.completedAt)}</strong>, covering {source.fullScanPoints.toLocaleString('en-US')} completed points. It includes the prospect’s 90-day model, outreach draft, and available website contacts.</p>
    <p className={styles.help}>Opening this source brief again is free. Other source scans keep their own briefs and activity history.</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.actions}><button type="button" className={styles.button} disabled={busy} onClick={onCancel}>Cancel</button>{admin || balance > 0 ? <button type="button" className={styles.primaryButton} disabled={busy} onClick={onConfirm}>{busy ? 'Building your brief…' : admin ? 'Unlock brief' : 'Use 1 brief & unlock'}</button> : <button type="button" className={styles.primaryButton} onClick={onBuy}>Add briefs</button>}</div>
  </dialog>;
}

/** Saved prospect pipeline and discovery from this account’s stored scans. */
export default function Prospects({ live = false }: { live?: boolean }) {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [held, setHeld] = useState<{ n: number; admin: boolean } | null>(null);
  const [buying, setBuying] = useState(false);
  const [view, setView] = useState<'dashboard' | 'find'>('dashboard');
  const [initialScanId, setInitialScanId] = useState('');
  const [stamp, setStamp] = useState(0);
  const [open, setOpen] = useState<{ prospect: ProspectDetail; source: ProspectSourceContext | null } | null>(null);
  const [pending, setPending] = useState<PendingUnlock | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const busyRef = useRef('');
  const requestId = useRef(0);
  const updateAccount = useCallback((account: Account) => { setPacks(account.packs ?? []); setHeld({ n: account.held ?? 0, admin: account.admin === true }); }, []);
  const refreshAccount = useCallback(async () => { updateAccount(await call<Account>('/api/prospects')); }, [updateAccount]);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(window.location.search);
    const legacy = params.get('scan');
    if (legacy) { setInitialScanId(legacy); setView('find'); }
    else if (window.location.hash === '#find') setView('find');
    call<Account>('/api/prospects', 'GET', undefined, controller.signal).then(updateAccount).catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Your brief balance could not be loaded.'); });
    return () => controller.abort();
  }, [updateAccount]);
  const perform = async (action: string, fn: () => Promise<void>): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = action; setBusy(action); setError(''); setNotice('');
    try { await fn(); return true; }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'That did not work. Please try again.'); return false; }
    finally { busyRef.current = ''; setBusy(''); }
  };
  const showBuying = useCallback(() => {
    setBuying(true);
    requestAnimationFrame(() => { document.getElementById('prospect-pack-title')?.focus({ preventScroll: true }); document.getElementById('prospect-packs')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); });
  }, []);
  const receiveBalance = useCallback((balance: number | null) => { setHeld((previous) => balance === null ? { n: previous?.n ?? 0, admin: true } : { n: balance, admin: false }); }, []);
  const openProspect = (id: string, source: ProspectSourceContext | null) => perform(`open:${id}`, async () => {
    const currentRequest = ++requestId.current;
    const prospect = await call<ProspectDetail>(`/api/prospects/${encodeURIComponent(id)}`);
    if (currentRequest === requestId.current) setOpen({ prospect, source });
  });
  const chooseCandidate = (candidate: DiscoveryCandidate, source = candidate.primarySource) => {
    if (busyRef.current) return;
    if (source.prospectId) { void openProspect(source.prospectId, { scanId: source.scanId, keyword: source.keyword, place: source.areaName, at: source.completedAt }); return; }
    setError(''); setNotice(''); setPending({ candidate, source });
  };
  const unlock = () => {
    if (!pending) return;
    const { source } = pending;
    void perform(`unlock:${source.scanId}:${source.key}`, async () => {
      const result = await call<{ prospect: ProspectDetail; charged: boolean }>('/api/prospects', 'POST', { scanId: source.scanId, key: source.key });
      if (result.charged) gaBrief();
      setPending(null);
      setOpen({ prospect: result.prospect, source: { scanId: source.scanId, keyword: source.keyword, place: source.areaName, at: source.completedAt } });
      setNotice(result.charged ? 'Brief unlocked. One Prospect Brief was used.' : held?.admin ? 'Brief opened. No credit was used.' : 'This source brief was already unlocked. No additional credit was used.');
      setStamp((value) => value + 1);
      void refreshAccount().catch(() => { /* The finder also refreshes its authoritative balance. */ });
    });
  };
  const patch = async (body: Record<string, unknown>, action = 'save') => {
    if (!open) return;
    const id = open.prospect.id;
    await perform(action, async () => {
      const updated = await call<ProspectDetail>(`/api/prospects/${encodeURIComponent(id)}`, 'PATCH', body);
      setOpen((current) => current?.prospect.id === id ? { ...current, prospect: updated } : current);
      setStamp((value) => value + 1);
      setNotice(action === 'status' ? 'Outreach stage saved. No message was sent.' : action === 'notes' ? 'Notes saved.' : action === 'fig' ? 'Brief rebuilt.' : action === 'assume' ? 'Assumptions updated and model recalculated.' : action === 'site' ? 'Website and contact details updated.' : 'Changes saved.');
    });
  };
  const tag = (body: Record<string, unknown>) => perform('tag', async () => { await call('/api/prospects', 'POST', body); setStamp((value) => value + 1); });
  const buy = (key: string) => perform(`buy:${key}`, async () => { const result = await call<{ url: string }>('/api/billing/checkout', 'POST', { item: key, returnTo: '/prospects' }); goPay(result.url, 'bulk_briefs'); });
  const selectView = (next: 'dashboard' | 'find') => { setView(next); setError(''); };
  const findProspects = () => { selectView('find'); requestAnimationFrame(() => document.getElementById('prospect-tab-find')?.focus({ preventScroll: true })); };
  const closeDrawer = () => { requestId.current++; setOpen(null); setError(''); setNotice(''); };
  const tabKeyboard = (event: KeyboardEvent<HTMLButtonElement>, current: 'dashboard' | 'find') => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); const next = event.key === 'Home' ? 'dashboard' : event.key === 'End' ? 'find' : current === 'dashboard' ? 'find' : 'dashboard'; selectView(next); document.getElementById(`prospect-tab-${next}`)?.focus();
  };

  return <div className={styles.page}><div className={styles.shell}>
    <header className={styles.pageHeading}>
      <div><p className={styles.eyebrow}>From search evidence to outreach</p><h1>Prospect Pipeline<span className={styles.badge}>{live ? 'Beta' : 'Admin only'}</span></h1><p>Find the right conversation. Follow the evidence.</p></div>
      <div className={styles.balance}><span><strong>{held ? held.n.toLocaleString('en-US') : '—'}</strong> briefs available{held?.admin ? ' · admin unlocks are free' : ''}</span><button type="button" className={styles.button} aria-expanded={buying} aria-controls="prospect-packs" onClick={() => buying ? setBuying(false) : showBuying()}>{buying ? 'Close packs' : 'Add briefs'}</button></div>
    </header>
    {buying && <section id="prospect-packs" className={`${styles.panel} ${styles.packs}`} aria-labelledby="prospect-pack-title"><h2 id="prospect-pack-title" tabIndex={-1}>Add Prospect Briefs</h2><p className={styles.help}>One brief unlocks a prospect from its source scan: its 90-day model, outreach draft, and contacts found on its website. Looking at scan evidence and reopening a saved brief are free. Your unused briefs do not expire.</p><div className={styles.packGrid}>{packs.map((pack) => { const each = pack.cents / pack.briefs / 100; const saving = Math.round((1 - each) * 100); return <button key={pack.key} type="button" className={pack.briefs === 100 ? styles.primaryButton : styles.button} disabled={Boolean(busy)} onClick={() => { void buy(pack.key); }}>{pack.briefs === 100 && <small>Most popular</small>}<strong>{busy === `buy:${pack.key}` ? 'Opening checkout…' : `${pack.briefs.toLocaleString('en-US')} briefs · $${(pack.cents / 100).toLocaleString('en-US')}`}</strong><span>${each.toFixed(2)} each{saving > 0 ? ` · save ${saving}%` : ''}</span></button>; })}</div>{!packs.length && <p className={styles.help}>Brief packs are loading. <button type="button" className={styles.textButton} onClick={() => { void perform('account', refreshAccount); }}>Reload packs</button></p>}<p className={styles.help}>Checkout opens on Stripe. Your balance updates after payment.</p></section>}
    <div role="tablist" aria-label="Prospect workspace" className={styles.tabs}>{([['dashboard', 'Dashboard'], ['find', 'Find prospects']] as const).map(([key, label]) => <button key={key} id={`prospect-tab-${key}`} type="button" role="tab" aria-selected={view === key} aria-controls={`prospect-panel-${key}`} tabIndex={view === key ? 0 : -1} onClick={() => selectView(key)} onKeyDown={(event) => tabKeyboard(event, key)}>{label}</button>)}</div>
    {error && !open && !pending && <p className={styles.error} role="alert">{error}</p>}
    {busy.startsWith('open:') && <p className={styles.notice} role="status">Opening saved prospect…</p>}
    <section id="prospect-panel-dashboard" role="tabpanel" aria-labelledby="prospect-tab-dashboard" hidden={view !== 'dashboard'}><ProspectDashboard stamp={stamp} onBuy={showBuying} onFind={findProspects} onOpen={(id, scanId) => { void openProspect(id, { scanId }); }} /></section>
    <section id="prospect-panel-find" role="tabpanel" aria-labelledby="prospect-tab-find" hidden={view !== 'find'}><ProspectFinder active={view === 'find'} initialScanId={initialScanId} stamp={stamp} balance={held?.admin ? null : held?.n ?? 0} busy={busy} onBuy={showBuying} onOpen={chooseCandidate} onTag={tag} onBalance={receiveBalance} /></section>
    <p className={styles.footer}>Only stored scans and briefs in this account are shown. Brief activity records visits and playback on shared links, not verified people or buying intent.</p>
    {pending && <UnlockConfirmation pending={pending} balance={held?.n ?? 0} admin={held?.admin === true} busy={busy.startsWith('unlock:')} error={error} onCancel={() => { setPending(null); setError(''); }} onConfirm={unlock} onBuy={() => { setPending(null); setError(''); showBuying(); }} />}
    {open && <ProspectDetailDrawer key={open.prospect.id} prospect={open.prospect} source={open.source} busy={busy} error={error} notice={notice} onClose={closeDrawer} onPatch={patch} />}
  </div></div>;
}
