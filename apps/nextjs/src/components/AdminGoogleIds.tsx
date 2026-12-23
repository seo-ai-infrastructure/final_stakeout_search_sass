'use client';
import { useEffect, useState } from 'react';
import type { MissingGoogleId } from '@stakeout/core/googleIds';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Google Maps, searched for the business: its Share button gives the link to paste. */
const onMaps = (b: MissingGoogleId) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(b.name + ' ' + b.place);
const onGoogle = (id: string) => 'https://www.google.com/search?kgmid=' + id;

/**
 * The businesses, every account's, that have no Google ID: a scan without one counts whichever shop
 * of a business Google lists first. Not shown when there are none.
 */
export default function AdminGoogleIds() {
  const [list, setList] = useState<MissingGoogleId[]>([]),
    [typed, setTyped] = useState<Record<string, string>>({}),
    [saving, setSaving] = useState<string | null>(null),
    [done, setDone] = useState<Record<string, string>>({}),
    [errors, setErrors] = useState<Record<string, string>>({}),
    [all, setAll] = useState(false);
  useEffect(() => {
    fetch('/api/admin/google-ids', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { businesses: [] }))
      .then((d: { businesses: MissingGoogleId[] }) => {
        setList(d.businesses);
        setTyped(Object.fromEntries(d.businesses.flatMap((b) => (b.suggested ? [[b.key, b.suggested.id]] : []))));
      })
      .catch(() => {});
  }, []);

  async function save(b: MissingGoogleId) {
    const googleId = (typed[b.key] ?? '').trim();
    if (!googleId || saving) return;
    setSaving(b.key);
    setErrors((e) => ({ ...e, [b.key]: '' }));
    try {
      const r = await fetch('/api/admin/google-ids', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: b.key, googleId }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Not saved. Try again.');
      setDone((m) => ({ ...m, [b.key]: `${d.kgmid} saved` + (d.scans ? `, also on ${plural(d.scans, 'earlier scan')}` : '') + (d.ranks ? ` (${plural(d.ranks, 'rank')} corrected)` : '') }));
    } catch (e) {
      setErrors((m) => ({ ...m, [b.key]: (e as Error).message }));
    } finally {
      setSaving(null);
    }
  }

  if (!list.length) return null;
  const saved = list.filter((b) => b.saved), others = list.filter((b) => !b.saved);
  const left = saved.filter((b) => !done[b.key]).length;
  const row = (b: MissingGoogleId) => (
    <li key={b.key} className="grid items-start gap-x-4 gap-y-2 border-t border-slate-800 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{b.name}</p>
        <p className="text-slate-400">
          {b.place || 'No place given'}
          {b.website && <> · {b.website}</>} · {b.scans ? `${plural(b.scans, 'scan')}, last ${day(b.lastScan!)}` : 'never scanned'}
        </p>
        <p className="truncate text-xs text-slate-500">{b.account}</p>
      </div>
      {done[b.key] ? (
        <p role="status" className="text-sm text-emerald-300">{done[b.key]}</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void save(b); }} className="min-w-0">
          <div className="flex gap-2">
            <input
              value={typed[b.key] ?? ''} onChange={(e) => setTyped((m) => ({ ...m, [b.key]: e.target.value }))}
              aria-label={'Google ID of ' + b.name} placeholder="Google Maps share link or /g/…" maxLength={4000} spellCheck={false} autoCapitalize="none" autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
            />
            <button type="submit" disabled={saving !== null || !(typed[b.key] ?? '').trim()} className="rounded-lg bg-[#DE2529] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
              {saving === b.key ? 'Saving…' : 'Save'}
            </button>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {b.suggested && typed[b.key] === b.suggested.id ? (
              <>
                {b.suggested.from === 'ai_answer' ? 'Google linked this listing in an AI answer.' : 'From another scan of this business.'}{' '}
                <a href={onGoogle(b.suggested.id)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">Check it on Google</a>, then save.
              </>
            ) : (
              <a href={onMaps(b)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">Find it on Google Maps</a>
            )}
          </p>
          {errors[b.key] && <p role="alert" className="mt-1 text-xs text-rose-300">{errors[b.key]}</p>}
        </form>
      )}
    </li>
  );
  return (
    <section className="rounded-xl border border-amber-500/30 bg-slate-900 p-4" aria-labelledby="google-ids">
      <h2 id="google-ids" className="font-bold">Businesses without a Google ID{left ? ` · ${left}` : ''}</h2>
      <p className="mt-1 max-w-3xl text-sm text-slate-400">
        The ID tells a scan which Google listing to follow. Paste it, or the business&apos;s Share link or page address from Google Maps. It is also put on the business&apos;s earlier scans, so its history stays together.
      </p>
      <ul className="mt-3">{saved.map(row)}</ul>
      {others.length > 0 && (
        <>
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="mt-1 text-sm text-sky-300 hover:underline">
            {all ? 'Hide' : 'Show'} {others.length} more that {others.length === 1 ? 'was' : 'were'} scanned but never saved
          </button>
          {all && <ul className="mt-3">{others.map(row)}</ul>}
        </>
      )}
    </section>
  );
}
