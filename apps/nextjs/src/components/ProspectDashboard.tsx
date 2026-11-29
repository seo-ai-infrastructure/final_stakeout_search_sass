'use client';
import { useCallback, useEffect, useState } from 'react';

type Item = { id: string; name: string; status: string; scanId: string; keyword: string; place: string; unlockedAt: string; updatedAt: string; hasEmail: boolean; opens: number; reads: number; plays: number; lastOpened: string | null; lastPlayed: string | null };
type Overview = {
  totals: { unlocked: number; withEmail: number; contacted: number; opened: number; read: number; watched: number; replied: number; won: number; skipped: number; views: number; plays: number };
  prospects: Item[]; recent: { name: string; kind: string; device: string | null; at: string }[];
};

const card = 'rounded-xl border border-slate-800 bg-slate-900 p-5';
const field = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-slate-400';
const STATUS: Record<string, [string, string]> = { unlocked: ['Unlocked', 'border-sky-400/60 text-sky-300'], contacted: ['Contacted', 'border-amber-400/60 text-amber-300'], replied: ['Replied', 'border-emerald-400/60 text-emerald-300'], won: ['Won', 'border-emerald-400 bg-emerald-500/10 text-emerald-200'], skip: ['Skipped', 'border-slate-600 text-slate-400'] };
const FILTERS = { all: 'Every prospect', hot: 'Opened, no reply yet', todo: 'Not contacted yet', quiet: 'Contacted, not opened' } as const;
const DID: Record<string, string> = { open: 'opened their brief', read: 'read their brief to the end', play: 'watched a recording' };

/** "5 minutes ago", "Tue 2:14 PM", or a date: short enough for a table cell. */
function ago(iso: string | null): string {
  if (!iso) return '–';
  const d = new Date(iso), mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} hr ago`;
  if (mins < 7 * 24 * 60) return d.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** The account's prospecting in one place: how many were unlocked, contacted, opened, watched, replied and won, and each prospect's row. */
export default function ProspectDashboard({ onOpen, stamp }: { onOpen: (id: string, scanId: string) => void; /** Changes when a prospect was edited elsewhere on the page, to read again. */ stamp: number }) {
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<keyof typeof FILTERS>('all');
  const read = useCallback(async () => {
    const r = await fetch('/api/prospects?overview=1', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'The dashboard could not be read.');
    setO(j as Overview);
  }, []);
  useEffect(() => { read().catch((e) => setError(e instanceof Error ? e.message : 'The dashboard could not be read.')); }, [read, stamp]);

  if (error) return <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">{error}</p>;
  if (!o) return <p className="text-slate-500">Reading your prospects…</p>;
  if (!o.totals.unlocked) return <p className={card}>Nothing to show yet. Unlock a prospect under “Find prospects” and it appears here, with whether its brief was opened and its recordings watched.</p>;

  const t = o.totals, of = (n: number, base: number) => (base > 0 ? Math.round((n / base) * 100) + '% of ' : '');
  const tiles: [label: string, n: number, sub: string][] = [
    ['Briefs unlocked', t.unlocked, `${t.withEmail} with an email found`],
    ['Contacted', t.contacted, `${of(t.contacted, t.unlocked)}unlocked`],
    ['Opened the brief', t.opened, `${t.views} view${t.views === 1 ? '' : 's'} in all`],
    ['Watched a recording', t.watched, `${t.plays} play${t.plays === 1 ? '' : 's'} in all`],
    ['Replied', t.replied, `${of(t.replied, t.contacted)}contacted`],
    ['Won', t.won, `${of(t.won, t.contacted)}contacted`],
  ];
  const shown = o.prospects.filter((p) => filter === 'all' || (filter === 'hot' && p.opens > 0 && !['replied', 'won', 'skip'].includes(p.status)) || (filter === 'todo' && p.status === 'unlocked') || (filter === 'quiet' && p.status === 'contacted' && p.opens === 0));

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map(([label, n, sub]) => (
          <div key={label} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <dt className="text-xs text-slate-400">{label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-100">{n.toLocaleString('en-US')}</dd>
            <dd className="mt-0.5 text-xs text-slate-500">{sub}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-500">“Contacted”, “Replied” and “Won” come from the status you or your agent set on each prospect. “Opened” and “Watched” are counted from the brief’s link: visits, not people, with your own signed-in views and mail scanners left out.{t.read ? ` ${t.read} read their brief to the end.` : ''}</p>

      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-slate-100">Prospects</h2>
          <label className="flex items-center gap-2 text-xs text-slate-400">Show
            <select value={filter} onChange={(e) => setFilter(e.target.value as keyof typeof FILTERS)} className={field}>{Object.entries(FILTERS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
          </label>
        </div>
        {shown.length === 0 ? <p className="mt-4 text-slate-400">No prospects match this view.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead><tr className="border-b border-slate-800 text-xs text-slate-400">
                <th scope="col" className="px-3 py-2 font-medium">Business</th><th scope="col" className="px-3 py-2 font-medium">Status</th><th scope="col" className="px-3 py-2 font-medium">Brief opened</th><th scope="col" className="px-3 py-2 font-medium">Last opened</th><th scope="col" className="px-3 py-2 font-medium">Recordings</th><th scope="col" className="px-3 py-2 font-medium">Unlocked</th><th scope="col" className="px-3 py-2 font-medium"><span className="sr-only">Open</span></th>
              </tr></thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className="border-b border-slate-800/70 last:border-0">
                    <td className="px-3 py-3"><span className="font-semibold text-slate-100">{p.name}</span><span className="block text-xs text-slate-500">“{p.keyword}”{p.place ? ' · ' + p.place : ''}{p.hasEmail ? '' : ' · no email found'}</span></td>
                    <td className="px-3 py-3"><span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${STATUS[p.status]?.[1] ?? ''}`}>{STATUS[p.status]?.[0] ?? p.status}</span></td>
                    <td className="px-3 py-3 tabular-nums">{p.opens > 0 ? <span className="text-emerald-300">{p.opens}×{p.reads > 0 ? ', read to the end' : ''}</span> : <span className="text-slate-500">Not yet</span>}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-300" title={p.lastOpened ? new Date(p.lastOpened).toLocaleString() : undefined}>{ago(p.lastOpened)}</td>
                    <td className="px-3 py-3 tabular-nums">{p.plays > 0 ? <span className="text-emerald-300" title={p.lastPlayed ? 'Last ' + new Date(p.lastPlayed).toLocaleString() : undefined}>{p.plays} played</span> : <span className="text-slate-500">None</span>}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-400">{new Date(p.unlockedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
                    <td className="px-3 py-3 text-right"><button type="button" className="whitespace-nowrap text-[#ff8a52] underline" onClick={() => onOpen(p.id, p.scanId)}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={card}>
        <h2 className="font-semibold text-slate-100">Latest activity</h2>
        {o.recent.length === 0 ? <p className="mt-3 text-slate-400">No brief has been opened yet. Activity shows here as soon as a prospect opens their link.</p> : (
          <ul className="mt-3 divide-y divide-slate-800">
            {o.recent.map((e, i) => <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 py-2"><span><b className="text-slate-100">{e.name}</b> <span className="text-slate-300">{DID[e.kind] ?? e.kind}</span>{e.device ? <span className="text-slate-500"> on a {e.device}</span> : null}</span><span className="text-xs text-slate-400" title={new Date(e.at).toLocaleString()}>{ago(e.at)}</span></li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
