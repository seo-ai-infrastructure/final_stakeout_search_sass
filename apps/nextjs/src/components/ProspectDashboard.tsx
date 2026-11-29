'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { inPipeline, overviewTotals, type PipelineFilter } from '@/lib/prospectCore';

type Item = { id: string; name: string; status: string; scanId: string; keyword: string; place: string; unlockedAt: string; updatedAt: string; hasEmail: boolean; phone: string | null; localServicesAdPoints: number; googleAdPoints: number; averagePosition: number | null; lastActivity: string | null; watchedSeconds: number | null; recordingSeconds: number | null; opens: number; reads: number; plays: number; lastOpened: string | null; lastPlayed: string | null };
type Event = { id: string; scanId: string; keyword: string; place: string; phone: string | null; name: string; kind: string; device: string | null; which: string | null; watchedSeconds: number | null; recordingSeconds: number | null; at: string };
type Overview = { prospects: Item[]; recent: Event[]; held: number };

const card = 'rounded-xl border border-slate-800 bg-slate-900 p-5';
const field = 'rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 outline-none focus:border-slate-400';
const pill = 'whitespace-nowrap rounded-full border px-2 py-0.5 text-xs';
const STATUS: Record<string, string> = { unlocked: 'Unlocked', contacted: 'Contacted', replied: 'Replied', won: 'Won', skip: 'Skipped' };
const WINDOWS = [['7', '7 days'], ['30', '30 days'], ['all', 'All time']] as const;
const FILTERS: [PipelineFilter, string][] = [['all', 'All unlocked'], ['hot', 'Viewed, no reply yet'], ['watched', 'Watched a recording'], ['not_sent', 'Unlocked, not sent'], ['contacted', 'Contacted'], ['replied', 'Replied or won']];
const DID: Record<string, string> = { open: 'opened their brief', read: 'read their brief to the end', play: 'watched a recording' };

/** "5 min ago", "Tue 2:14 PM", or a date: short enough for a table cell. */
function ago(iso: string | null): string {
  if (!iso) return '–';
  const d = new Date(iso), mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} hr ago`;
  if (mins < 7 * 24 * 60) return d.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
const mmss = (n: number) => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
const pct = (n: number, base: number) => (base > 0 ? Math.round((n / base) * 100) + '%' : '–');

/**
 * The account's prospecting in one place, across every scan: the totals, who is warm right now,
 * and each unlocked prospect with its status and what its brief's link has seen.
 */
export default function ProspectDashboard({ onOpen, onBuy, stamp }: { onOpen: (id: string, scanId: string) => void; onBuy: () => void; /** Changes when a prospect was edited elsewhere on the page, to read again. */ stamp: number }) {
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<PipelineFilter>('all');
  const [win, setWin] = useState<(typeof WINDOWS)[number][0]>('all');
  const [saving, setSaving] = useState('');
  const read = useCallback(async () => {
    const r = await fetch('/api/prospects?overview=1', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'The dashboard could not be read.');
    setO(j as Overview);
  }, []);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'That did not work.');
  useEffect(() => { read().catch(fail); }, [read, stamp]);

  // The window is by when a prospect was unlocked.
  const inWin = useMemo(() => { const since = win === 'all' ? 0 : Date.now() - Number(win) * 86400000; return (o?.prospects ?? []).filter((p) => new Date(p.unlockedAt).getTime() >= since); }, [o, win]);
  const setStatus = async (p: Item, status: string) => {
    setSaving(p.id); setError('');
    try {
      const r = await fetch('/api/prospects/' + p.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The status was not saved.');
      await read();
    } catch (e) { fail(e); } finally { setSaving(''); }
  };

  if (!o) return error ? <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">{error}</p> : <p className="text-slate-500">Reading your prospects…</p>;
  if (!o.prospects.length) return <p className={card}>Nothing to show yet. Unlock a prospect under “Find prospects” and it appears here, with whether its brief was opened and its recordings watched.</p>;

  const t = overviewTotals(inWin);
  // Of those marked contacted, how many opened: a prospect opened before it was marked would otherwise push the rate past 100%.
  const openedOfContacted = inWin.filter((p) => p.opens > 0 && inPipeline(p, 'contacted')).length;
  const tiles: [label: string, big: string, sub: React.ReactNode][] = [
    ['Briefs unlocked', t.unlocked.toLocaleString('en-US'), <>{o.held.toLocaleString('en-US')} Prospect Brief{o.held === 1 ? '' : 's'} left · <button type="button" className="text-[#ff8a52] underline" onClick={onBuy}>Add more</button></>],
    ['Contacted', t.contacted.toLocaleString('en-US'), `${pct(t.contacted, t.unlocked)} of unlocked`],
    ['Briefs viewed', t.opened.toLocaleString('en-US'), `${t.contacted ? pct(openedOfContacted, t.contacted) + ' of contacted opened · ' : ''}${t.views} view${t.views === 1 ? '' : 's'} in all`],
    ['Recordings played', t.watched.toLocaleString('en-US'), `${pct(t.watched, t.opened)} of viewers pressed play`],
    ['Replied and won', `${t.replied} · ${t.won}`, `${t.replied} replied, ${t.won} won`],
  ];
  const shown = inWin.filter((p) => inPipeline(p, filter));
  const hot = o.recent.filter((e) => e.kind !== 'read').slice(0, 5);

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">Every prospect you have unlocked, across all your scans.</p>
        <div role="group" aria-label="Unlocked in" className="inline-flex gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
          {WINDOWS.map(([k, label]) => <button key={k} type="button" aria-pressed={win === k} onClick={() => setWin(k)} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${win === k ? 'bg-slate-700 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>)}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map(([label, big, sub]) => (
          <div key={label} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <dt className="text-xs text-slate-400">{label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-100">{big}</dd>
            <dd className="mt-0.5 text-xs text-slate-500">{sub}</dd>
          </div>
        ))}
      </dl>

      <div className={card}>
        <h2 className="font-semibold text-slate-100">Warm right now</h2>
        {hot.length === 0 ? <p className="mt-3 text-slate-400">No brief has been opened yet. The moment a prospect opens their link or plays a recording, it shows here.</p> : (
          <ul className="mt-2 divide-y divide-slate-800">
            {hot.map((e, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
                <span><span className="mr-2 text-xs text-slate-400" title={new Date(e.at).toLocaleString()}>{ago(e.at)}</span><b className="text-slate-100">{e.name}</b> <span className="text-slate-300">{e.kind === 'play' && e.which ? `watched the ${e.which} recording` : DID[e.kind] ?? e.kind}{e.kind === 'play' && e.watchedSeconds ? ` (to ${mmss(e.watchedSeconds)}${e.recordingSeconds ? ' of ' + mmss(e.recordingSeconds) : ''})` : ''}</span><span className="block text-xs text-slate-500">“{e.keyword}”{e.place ? ' · ' + e.place : ''}{e.device ? ' · on a ' + e.device : ''}</span></span>
                <span className="flex flex-wrap gap-2">
                  {e.phone && <a className="min-h-[36px] rounded-lg border border-emerald-500/60 px-3 py-1.5 text-sm text-emerald-300 hover:border-emerald-400" href={'tel:' + e.phone.replace(/[^+0-9]/g, '')}>Call {e.phone}</a>}
                  <button type="button" className="min-h-[36px] rounded-lg border border-slate-700 px-3 py-1.5 text-sm hover:border-slate-500" onClick={() => onOpen(e.id, e.scanId)}>Open</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={card}>
        <h2 className="font-semibold text-slate-100">Pipeline</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => { const n = inWin.filter((p) => inPipeline(p, k)).length; return <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={`min-h-[36px] rounded-full border px-3 py-1 text-sm ${filter === k ? 'border-[#FF6A28] bg-[#FF6A28]/10 text-[#ffb08a]' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}>{label} <span className="tabular-nums text-slate-500">{n}</span></button>; })}
        </div>
        {shown.length === 0 ? <p className="mt-4 text-slate-400">No prospects in this view.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead><tr className="border-b border-slate-800 text-xs text-slate-400">
                <th scope="col" className="px-3 py-2 font-medium">Business</th><th scope="col" className="px-3 py-2 font-medium">Ads seen</th><th scope="col" className="px-3 py-2 font-medium">Status</th><th scope="col" className="px-3 py-2 font-medium">Engagement</th><th scope="col" className="px-3 py-2 font-medium">Last activity</th><th scope="col" className="px-3 py-2 font-medium"><span className="sr-only">Open</span></th>
              </tr></thead>
              <tbody>
                {shown.map((p) => { const last = p.lastActivity ?? null; return (
                  <tr key={p.id} className="border-b border-slate-800/70 last:border-0">
                    <td className="px-3 py-3"><span className="font-semibold text-slate-100">{p.name}</span><span className="block text-xs text-slate-500">“{p.keyword}”{p.place ? ' · ' + p.place : ''}{p.hasEmail ? '' : ' · no email found'}</span></td>
                    <td className="px-3 py-3 text-slate-300">{p.localServicesAdPoints + p.googleAdPoints > 0 ? <span className="flex flex-wrap gap-1">{p.localServicesAdPoints > 0 && <span className={pill + ' border-slate-600 text-slate-300'}>{p.localServicesAdPoints} Local Services</span>}{p.googleAdPoints > 0 && <span className={pill + ' border-slate-600 text-slate-300'}>{p.googleAdPoints} Google Ads</span>}</span> : <span className="text-slate-500">{p.averagePosition !== null ? `None · ranks ${p.averagePosition.toFixed(1)}` : 'None'}</span>}</td>
                    <td className="px-3 py-3"><select aria-label={'Status of ' + p.name} value={p.status} disabled={saving === p.id} onChange={(e) => setStatus(p, e.target.value)} className={field}>{Object.entries(STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></td>
                    <td className="px-3 py-3">{p.opens > 0 || p.plays > 0 ? <span className="flex flex-wrap gap-1">{p.opens > 0 && <span className={pill + ' border-emerald-500/60 text-emerald-300'}>Viewed {p.opens}×</span>}{p.reads > 0 && <span className={pill + ' border-emerald-500/60 text-emerald-300'}>Read to the end</span>}{p.plays > 0 && <span className={pill + ' border-emerald-500/60 text-emerald-300'}>Played a recording{p.watchedSeconds && p.recordingSeconds ? ` · ${Math.min(100, Math.round((p.watchedSeconds / p.recordingSeconds) * 100))}% watched` : ''}</span>}</span> : <span className="text-slate-500">{p.status === 'unlocked' ? 'Not sent yet' : 'Not opened yet'}</span>}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-300" title={last ? new Date(last).toLocaleString() : undefined}>{last ? ago(last) : <span className="text-slate-500">Unlocked {new Date(p.unlockedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>}</td>
                    <td className="px-3 py-3 text-right"><button type="button" className="whitespace-nowrap text-[#ff8a52] underline" onClick={() => onOpen(p.id, p.scanId)}>{p.status === 'unlocked' ? 'Send pitch' : 'Open brief'}</button></td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">The time window counts prospects by when they were unlocked. Contacted, replied and won come from the status set on each prospect. Views and plays are counted from the brief’s link: visits, not people, with your own signed-in views and mail scanners left out.</p>
    </div>
  );
}
