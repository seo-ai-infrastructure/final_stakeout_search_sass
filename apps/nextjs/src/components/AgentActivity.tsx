'use client';
import { useCallback, useEffect, useState } from 'react';

type Row = { id: string; at: string; through: string; tool: string; change: boolean; preview: boolean; ok: boolean; what: string | null; error: string | null; listing: string | null; scanId: string | null; phoneSessions: number; canUndo: boolean; undoneAt: string | null };
const card = 'rounded-xl border border-slate-800 bg-slate-900 p-5';
const btn = 'rounded-lg border border-slate-700 px-3 py-1.5 text-sm hover:border-slate-500 disabled:opacity-40';
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const plain = (tool: string) => tool.replace(/_/g, ' ');

/** What this account's agents did: every change, scan and failed call, newest first, with Undo where a change can be put back. */
export default function AgentActivity() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const read = useCallback(async (before?: string) => {
    const r = await fetch('/api/agent/activity' + (before ? '?before=' + encodeURIComponent(before) : ''), { cache: 'no-store' });
    const j = (await r.json().catch(() => ({}))) as { rows?: Row[]; more?: boolean; error?: string };
    if (!r.ok) throw new Error(j.error || 'The activity could not be read.');
    setRows((old) => (before && old ? [...old, ...(j.rows ?? [])] : j.rows ?? []));
    setMore(Boolean(j.more));
  }, []);
  useEffect(() => { read().catch((e) => setError(e instanceof Error ? e.message : 'The activity could not be read.')); }, [read]);

  const undo = async (row: Row) => {
    if (!window.confirm(`Undo “${row.what ?? plain(row.tool)}”${row.listing ? ' on ' + row.listing : ''}?`)) return;
    setBusy(row.id); setError(''); setNote('');
    try {
      const r = await fetch('/api/agent/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ undo: row.id }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; done?: boolean; notPutBack?: string[]; notRemoved?: string[] };
      if (!r.ok) throw new Error(j.error || 'That could not be undone.');
      setNote(j.done === false ? 'Not everything could be removed: ' + (j.notRemoved ?? []).join('; ') : j.notPutBack?.length ? 'Undone, except ' + j.notPutBack.join(', ') + ', which has to be put back in the editor.' : 'Undone.');
      await read();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be undone.');
    } finally {
      setBusy('');
    }
  };

  const shown = (rows ?? []).filter((r) => !onlyChanges || r.change);
  const spent = (rows ?? []).reduce((n, r) => n + r.phoneSessions, 0);
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Agent activity</h2>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} className="h-4 w-4 accent-teal-400" />
          Changes and scans only
        </label>
      </div>
      <p className="mt-1 text-sm text-slate-400">Every call your agents make is written down here: what it was, which listing or scan it was about, how it ended and the phone sessions it used. A change to a description, to hours, or a post can be undone.</p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
      {note && <p role="status" className="mt-3 text-sm text-teal-300">{note}</p>}
      {rows === null && !error && <p className="mt-4 text-sm text-slate-500">Reading…</p>}
      {rows !== null && !rows.length && <p className="mt-4 text-sm text-slate-400">Nothing yet. Once an agent is connected, its first call shows up here.</p>}
      {rows !== null && rows.length > 0 && !shown.length && <p className="mt-4 text-sm text-slate-400">No changes or scans in these calls: the agents only read.</p>}
      {shown.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr><th scope="col" className="py-2 pr-3 font-medium">When</th><th scope="col" className="py-2 pr-3 font-medium">What</th><th scope="col" className="py-2 pr-3 font-medium">About</th><th scope="col" className="py-2 pr-3 font-medium">Through</th><th scope="col" className="py-2 pr-3 text-right font-medium">Sessions</th><th scope="col" className="py-2 font-medium"><span className="sr-only">Undo</span></th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {shown.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-400">{when(r.at)}</td>
                  <td className="py-2 pr-3">
                    <span className={r.ok ? 'text-slate-100' : 'text-rose-300'}>{r.ok ? r.what ?? plain(r.tool) : 'Failed: ' + plain(r.tool)}</span>
                    {r.ok && r.what && <span className="ml-2 text-xs text-slate-500">{r.tool}</span>}
                    {!r.ok && r.error && <span className="mt-0.5 block text-xs text-slate-400">{r.error}</span>}
                    {r.undoneAt && <span className="ml-2 rounded-full border border-slate-700 px-2 py-0.5 text-xs text-slate-400">Undone {when(r.undoneAt)}</span>}
                  </td>
                  <td className="py-2 pr-3 text-slate-300">{r.listing ?? (r.scanId ? <a className="text-teal-300 underline" href={'/scans/' + r.scanId}>Scan</a> : '')}</td>
                  <td className="py-2 pr-3 text-slate-400">{r.through}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{r.phoneSessions || ''}</td>
                  <td className="py-2 text-right">{r.canUndo && <button type="button" className={btn} disabled={busy === r.id} onClick={() => undo(r)}>{busy === r.id ? 'Undoing…' : 'Undo'}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>{rows?.length ? `${rows.length} call${rows.length === 1 ? '' : 's'} shown${spent ? ` · ${spent} phone sessions used by them` : ''}` : ''}</span>
        {more && rows && rows.length > 0 && <button type="button" className={btn} onClick={() => read(rows[rows.length - 1].at).catch(() => {})}>Show older</button>}
      </div>
    </div>
  );
}
