'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { gaBrief, goPay } from '@/lib/ga';

type Row = { opens?: number; lastOpened?: string | null; played?: boolean; key: string; name: string; points: number; averagePosition: number | null; inTop3: number; rating: number | null; reviews: number | null; lsaPoints: number; adPoints: number; list: 'contender' | 'spender'; chain: boolean; chainTagged: boolean; status: string | null; prospectId: string | null };
type Lists = { scan: { id: string; keyword: string; business: string; place: string; points: number; pointsDone: number; at: string }; client: boolean; clientByDefault: boolean; seen: number; contenders: Row[]; spenders: Row[]; balance: number | null };
type Scan = { id: string; keyword: string; targetBusiness: string; city: string | null; stateCode: string | null; totalPins: number; createdAt: string };
type Range = { low: number; high: number };
type Site = { url: string; reachable: boolean; https: boolean; mobileViewport: boolean; tapToCall: boolean; email: string | null; adTags: boolean; note: string | null; emails?: string[]; facebook?: string | null; instagram?: string | null; contactForm?: string | null; phone?: string | null; pagesRead?: number; foundBy?: string };
type Prospect = {
  id: string; key: string; name: string; status: string; notes: string; website: string | null; link: string | null; unlockedAt: string; activity?: { opens: number; firstOpened: string | null; lastOpened: string | null; reads: number; plays: number; lastPlayed: string | null; recordings?: { which: string; plays: number; lastPlayed: string; watchedSeconds: number | null; lengthSeconds: number | null }[] }; market?: { keyword: string; searches: number; cpc: number | null; why: string }[]; visibility?: { score: number } | null;
  row: Row; figures: { searches: number | null; cpc: number | null; via: string } | null; site: Site | null;
  assumptions: { callRate: number; closeRate: number; jobValue: number };
  projection: { searches: number; cpc: number | null; visitsNow: Range; visitsTop3: Range; extraVisits: Range; extraCalls: Range; extraJobs: Range; extraRevenue: Range; adCost: Range | null } | null;
  draft: { subject: string; body: string; variant: string };
};

const card = 'rounded-xl border border-slate-800 bg-slate-900 p-5';
const btn = 'min-h-[44px] rounded-lg border border-slate-700 px-3 py-2 text-sm hover:border-slate-500 disabled:opacity-40';
const primary = 'min-h-[44px] rounded-lg bg-[#FF6A28] px-3 py-2 text-sm font-semibold text-[#1a0d05] hover:bg-[#ff7d45] disabled:opacity-40';
const field = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-slate-400';
const STATUS: Record<string, [label: string, tone: string]> = { unlocked: ['Unlocked', 'border-sky-400/60 text-sky-300'], contacted: ['Contacted', 'border-amber-400/60 text-amber-300'], replied: ['Replied', 'border-emerald-400/60 text-emerald-300'], won: ['Won', 'border-emerald-400/60 text-emerald-300'], skip: ['Skip', 'border-slate-600 text-slate-400'] };
const span = (r: Range, pre = '') => (r.low === r.high ? pre + r.low.toLocaleString() : `${pre}${r.low.toLocaleString()} to ${pre}${r.high.toLocaleString()}`);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(url, { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'That did not work.');
  return j as T;
}

/** Prospecting from the account's own scans: two free lists, and a brief for each prospect unlocked. */
import ProspectDashboard from '@/components/ProspectDashboard';

type Pack = { key: string; briefs: number; cents: number };

export default function Prospects({ live = false }: { live?: boolean }) {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [held, setHeld] = useState<{ n: number; admin: boolean } | null>(null);
  const [buying, setBuying] = useState(false);
  const [view, setView] = useState<'find' | 'dashboard'>('find');
  const [stamp, setStamp] = useState(0);
  const [scans, setScans] = useState<Scan[] | null>(null);
  const [scanId, setScanId] = useState('');
  const [lists, setLists] = useState<Lists | null>(null);
  const [tab, setTab] = useState<'contender' | 'spender'>('contender');
  const [f, setF] = useState({ min: 4, max: 10, reviews: 25, lsa: false, ads: false, hideChains: false });
  const [open, setOpen] = useState<Prospect | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'That did not work.');
  useEffect(() => { call<{ scans: Scan[]; packs?: Pack[]; held?: number; admin?: boolean }>('/api/prospects').then((r) => { setPacks(r.packs ?? []); setHeld({ n: r.held ?? 0, admin: r.admin === true }); setScans(r.scans); const q = new URLSearchParams(window.location.search).get('scan'); setScanId(q && r.scans.some((s) => s.id === q) ? q : r.scans[0]?.id ?? ''); }).catch(fail); }, []);
  const read = useCallback(async (id: string) => { setLists(await call<Lists>('/api/prospects?scan=' + encodeURIComponent(id))); }, []);
  useEffect(() => { if (!scanId) return; setLists(null); setOpen(null); setError(''); read(scanId).catch(fail); }, [scanId, read]);

  // The review floor never hides a business with no review count: one seen only in ads has none to judge by.
  const keep = useCallback((r: Row) => (r.list === 'spender' || r.averagePosition === null || (r.averagePosition >= f.min && r.averagePosition <= f.max)) && (r.reviews === null || r.reviews >= f.reviews) && (!f.lsa || r.lsaPoints > 0) && (!f.ads || r.adPoints > 0) && (!f.hideChains || !r.chain), [f]);
  const a = useMemo(() => (lists?.contenders ?? []).filter(keep), [lists, keep]);
  const b = useMemo(() => (lists?.spenders ?? []).filter(keep), [lists, keep]);
  const rows = tab === 'contender' ? a : b;

  const act = async (what: string, fn: () => Promise<void>) => { setBusy(what); setError(''); try { await fn(); } catch (e) { fail(e); } finally { setBusy(''); } };
  const unlock = (r: Row) => act('u:' + r.key, async () => {
    if (!r.prospectId && lists?.balance !== null && !window.confirm(`Unlock ${r.name}? This uses 1 Prospect Brief.`)) return;
    const got = r.prospectId ? await call<Prospect>('/api/prospects/' + r.prospectId) : (await call<{ prospect: Prospect }>('/api/prospects', 'POST', { scanId, key: r.key }).then((x) => { gaBrief(); return x; })).prospect;
    setOpen(got); await read(scanId);
  });
  const patch = (body: Record<string, unknown>, what = 'save') => act(what, async () => { if (!open) return; setOpen(await call<Prospect>('/api/prospects/' + open.id, 'PATCH', body)); setStamp((n) => n + 1); await read(scanId); });
  const tag = (body: Record<string, unknown>) => act('tag', async () => { await call('/api/prospects', 'POST', body); await read(scanId); });

  const buy = (key: string) => act('buy:' + key, async () => { const r = await call<{ url: string }>('/api/billing/checkout', 'POST', { item: key, returnTo: '/prospects' }); goPay(r.url, 'bulk_briefs'); });

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6 text-sm text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3"><h1 className="text-lg font-bold text-slate-100">Prospects</h1><span className="rounded-full border border-amber-500/70 px-2.5 py-0.5 text-xs text-amber-300">{live ? 'Beta' : 'Admin only'}</span></div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-400">Only from scans run in this account.</span>
          {held && <span className="text-slate-300">Prospect Briefs: <b className="text-slate-100">{held.n.toLocaleString('en-US')}</b>{held.admin ? ' (not used by an admin’s unlocks)' : ''}</span>}
          {packs.length > 0 && <button type="button" className={btn} aria-expanded={buying} onClick={() => setBuying(!buying)}>{buying ? 'Close' : 'Add Prospect Briefs'}</button>}
        </div>
      </div>
      {buying && (
        <div className={card}>
          <h2 className="font-semibold text-slate-100">Add Prospect Briefs</h2>
          <p className="mt-1 text-slate-400">$1 each in the smallest pack, less in each bigger one. One unlocks one prospect: its 90-day brief, a draft message and the contacts found on its website. Looking at the lists is free, opening a prospect again is free, and they never expire.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {packs.map((p) => { const each = p.cents / p.briefs / 100, off = Math.round((1 - each) * 100), top = p.briefs === 100; return (
              <button key={p.key} type="button" disabled={busy.startsWith('buy:')} onClick={() => buy(p.key)} className={`min-h-[44px] rounded-xl border px-4 py-3 text-left hover:border-[#FF6A28] disabled:opacity-50 ${top ? 'border-[#FF6A28] bg-[#FF6A28]/10' : 'border-slate-700 bg-slate-950'}`}>
                {top && <span className="mb-1 block text-xs font-semibold text-[#ffb08a]">Most popular</span>}
                <span className="block font-semibold text-slate-100">{busy === 'buy:' + p.key ? 'Opening checkout…' : `${p.briefs.toLocaleString('en-US')} for $${(p.cents / 100).toLocaleString('en-US')}`}</span>
                <span className="block text-xs text-slate-400">${each.toFixed(2)} each{off > 0 ? ` · save ${off}%` : ''}</span>
              </button>); })}
          </div>
          <p className="mt-3 text-xs text-slate-500">Paid by card on Stripe’s page. Your balance updates when you come back.</p>
        </div>
      )}
      <div role="tablist" aria-label="Prospects" className="inline-flex gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
        {([['find', 'Find prospects'], ['dashboard', 'Dashboard']] as const).map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold ${view === k ? 'bg-[#FF6A28] text-[#1a0d05]' : 'text-slate-300 hover:text-slate-100'}`}>{label}</button>)}
      </div>
      {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">{error}</p>}
      {view === 'dashboard' && <ProspectDashboard stamp={stamp} onBuy={() => { setBuying(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }} onOpen={(id, sid) => act('u:' + id, async () => { if (sid !== scanId) setScanId(sid); const got = await call<Prospect>('/api/prospects/' + id); setTimeout(() => { setOpen(got); setTimeout(() => document.getElementById('prospect-open')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }, sid !== scanId ? 80 : 0); })} />}
      {view === 'find' && scans !== null && !scans.length && <p className={card}>No finished scans yet. Run a scan in the market you want to prospect, then come back here.</p>}
      {view === 'find' && scans !== null && scans.length > 0 && (
        <label className="flex flex-col gap-1.5 text-xs text-slate-400">From the scan
          <select value={scanId} onChange={(e) => setScanId(e.target.value)} className={field + ' max-w-2xl'}>
            {scans.map((s) => <option key={s.id} value={s.id}>{`“${s.keyword}” · ${s.targetBusiness} · ${[s.city, s.stateCode].filter(Boolean).join(', ')} · ${s.totalPins} points · ${day(s.createdAt)}`}</option>)}
          </select>
        </label>
      )}
      {view === 'find' && scanId && !lists && !error && <p className="text-slate-500">Reading the scan…</p>}
      {view === 'find' && lists && (
        <>
          <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${lists.client ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200' : 'border-amber-500/60 bg-amber-500/5 text-amber-100'}`}>
            <span>{lists.client ? 'Marked as your client. Competitors from this scan are hidden from prospecting.' : 'This scan isn’t linked to a managed client, so all competing businesses from the scan are shown.'}</span>
            <label className="flex min-h-[44px] items-center gap-2 text-slate-100"><input type="checkbox" checked={lists.client} disabled={busy === 'tag'} onChange={(e) => tag({ client: { scanId, on: e.target.checked } })} className="h-4 w-4 accent-[#FF6A28]" />This is my client</label>
          </div>
          {!lists.client && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div role="group" aria-label="List" className="inline-flex gap-0.5 rounded-lg border border-slate-800 bg-slate-900 p-1">
                  {([['contender', `Positions 4 to 10 (${a.length})`], ['spender', `Advertising, barely ranking (${b.length})`]] as const).map(([k, label]) => (
                    <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`min-h-[44px] rounded-md px-3.5 py-2 font-semibold ${tab === k ? 'bg-[#FF6A28] text-[#1a0d05]' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>
                  ))}
                </div>
                <span className="text-slate-300">{lists.balance === null ? 'Admin account: unlocks are not counted.' : <>Prospect Briefs left: <b className="text-slate-100">{lists.balance}</b></>}</span>
              </div>
              <div className={card + ' flex flex-wrap items-end gap-4'}>
                {tab === 'contender' && (
                  <label className="flex flex-col gap-1.5 text-xs text-slate-400">Average position
                    <span className="flex items-center gap-2"><input type="number" min={1} max={20} step={0.5} value={f.min} aria-label="Average position from" onChange={(e) => setF({ ...f, min: Number(e.target.value) || 0 })} className={field + ' w-20'} /> to <input type="number" min={1} max={20} step={0.5} value={f.max} aria-label="Average position to" onChange={(e) => setF({ ...f, max: Number(e.target.value) || 0 })} className={field + ' w-20'} /></span>
                  </label>
                )}
                <label className="flex flex-col gap-1.5 text-xs text-slate-400">Reviews, at least<input type="number" min={0} value={f.reviews} onChange={(e) => setF({ ...f, reviews: Number(e.target.value) || 0 })} className={field + ' w-24'} /></label>
                {([['lsa', 'Runs Local Services Ads'], ['ads', 'Runs Google Ads'], ['hideChains', 'Hide national chains']] as const).map(([k, label]) => (
                  <label key={k} className="flex min-h-[44px] items-center gap-2 text-slate-300"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} className="h-4 w-4 accent-[#FF6A28]" />{label}</label>
                ))}
                <span className="ml-auto pb-3 text-xs text-slate-400">Looking is free. A brief uses 1 Prospect Brief, once per prospect.</span>
              </div>
              <div className={card + ' overflow-x-auto'}>
                {rows.length === 0 ? <p className="text-slate-400">No business in this scan matches these filters. Loosen one to see more.</p> : (
                  <table className="w-full min-w-[980px] text-left">
                    <thead className="text-xs text-slate-500"><tr>
                      <th scope="col" className="py-2 pr-3 font-medium">Business</th><th scope="col" className="px-3 py-2 font-medium">{tab === 'contender' ? 'Average position' : 'In the local results'}</th><th scope="col" className="px-3 py-2 font-medium">Rating (reviews)</th><th scope="col" className="px-3 py-2 font-medium">Local Services Ads</th><th scope="col" className="px-3 py-2 font-medium">Google Ads</th><th scope="col" className="px-3 py-2 font-medium">Status</th><th scope="col" className="px-3 py-2 font-medium">Brief</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-800">
                      {rows.map((r) => (
                        <tr key={r.key} className="align-middle">
                          <td className="py-3 pr-3 font-semibold text-slate-100">{r.name}
                            <button type="button" title={r.chain ? 'Tagged as a chain. Click to untag.' : 'Not tagged as a chain. Click to tag.'} disabled={busy === 'tag'} onClick={() => tag({ chain: { key: r.key, on: !r.chain } })} className={`ml-2 rounded-full border px-2 py-0.5 text-[11px] font-medium ${r.chain ? 'border-slate-500 text-slate-300' : 'border-dashed border-slate-700 text-slate-600 hover:text-slate-400'}`}>{r.chain ? 'Chain' : 'Tag as chain'}</button>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 tabular-nums">{r.averagePosition === null ? 'Not in them' : `${r.averagePosition.toFixed(1)}, at ${r.points} of ${lists.scan.pointsDone}`}</td>
                          <td className="whitespace-nowrap px-3 py-3 tabular-nums">{r.reviews === null ? <span className="text-slate-500">Not recorded</span> : `${r.rating?.toFixed(1) ?? '–'} (${r.reviews.toLocaleString()})`}</td>
                          <td className={`whitespace-nowrap px-3 py-3 ${r.lsaPoints ? 'text-violet-300' : 'text-slate-600'}`}>{r.lsaPoints ? `At ${r.lsaPoints} points` : 'None seen'}</td>
                          <td className={`whitespace-nowrap px-3 py-3 ${r.adPoints ? 'text-sky-300' : 'text-slate-600'}`}>{r.adPoints ? `At ${r.adPoints} points` : 'None seen'}</td>
                          <td className="px-3 py-3">{r.status && <span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${STATUS[r.status]?.[1] ?? ''}`}>{STATUS[r.status]?.[0] ?? r.status}</span>}</td>
                          <td className="px-3 py-3">{r.prospectId
                            ? <span className="flex flex-col items-start gap-1"><button type="button" className="whitespace-nowrap text-[#ff8a52] underline" disabled={busy === 'u:' + r.key} onClick={() => unlock(r)}>Open brief</button>
                              {(r.opens ?? 0) > 0 && <span className="whitespace-nowrap rounded-full border border-emerald-500/60 px-2 py-0.5 text-xs text-emerald-300" title={r.lastOpened ? 'Last opened ' + new Date(r.lastOpened).toLocaleString() : undefined}>Viewed {r.opens}×</span>}
                              {r.played && <span className="whitespace-nowrap rounded-full border border-emerald-500/60 px-2 py-0.5 text-xs text-emerald-300">Watched a recording</span>}</span>
                            : <button type="button" className={primary + ' whitespace-nowrap'} disabled={busy === 'u:' + r.key} onClick={() => unlock(r)}>{busy === 'u:' + r.key ? 'Unlocking…' : 'Unlock, 1 Prospect Brief'}</button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </>
      )}
      {open && (
        <div id="prospect-open" className="scroll-mt-4 space-y-5 border-t border-slate-800 pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="text-xl font-bold text-slate-100">{open.name}</h2><p className="text-slate-400">Unlocked {day(open.unlockedAt)}. Opening it again is free.</p></div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-400">Status
                <select value={open.status} onChange={(e) => patch({ status: e.target.value })} className={field}>{Object.entries(STATUS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select>
              </label>
              <button type="button" className={btn} onClick={() => setOpen(null)}>Close</button>
            </div>
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <div className={card}>
              <h3 className="font-semibold text-slate-100">How to reach them</h3>
              <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); patch({ website: String(new FormData(e.currentTarget).get('site') ?? '') }, 'site'); }}>
                <input name="site" key={open.id + (open.website ?? '')} defaultValue={open.website ?? ''} placeholder="Their website address" aria-label="Their website address" className={field + ' min-w-0 flex-1'} />
                <button className={btn} disabled={busy === 'site'}>{busy === 'site' ? 'Checking…' : 'Check'}</button>
              </form>
              {!open.site && <div className="mt-3 space-y-3 text-slate-400"><p>No website was found on this business’s Google listing. Paste it here, or look again.</p><button type="button" className={btn} disabled={busy === 'fig'} onClick={() => patch({ recheck: true }, 'fig')}>{busy === 'fig' ? 'Looking…' : 'Look again'}</button></div>}
              {open.site && (() => { const st = open.site!, mails = st.emails?.length ? st.emails : st.email ? [st.email] : []; const out = (href: string, label: string) => <a className="truncate text-[#ff8a52] underline" href={href} target="_blank" rel="noopener noreferrer">{label}</a>; return (
                <div className="mt-3 space-y-2">
                  {st.foundBy === 'listing' && <p className="text-xs text-slate-400">Website taken from their Google listing. Check it is theirs before writing.</p>}
                  <div><p className="text-xs text-slate-400">Email</p>{mails.length ? <ul className="mt-1 space-y-1">{mails.map((m) => <li key={m} className="flex items-center justify-between gap-2"><span className="truncate font-semibold text-slate-100">{m}</span><button type="button" className="shrink-0 text-xs text-[#ff8a52] underline" onClick={() => navigator.clipboard?.writeText(m)}>Copy</button></li>)}</ul> : <p className="mt-1 text-slate-300">None on their site{st.pagesRead ? ` (${st.pagesRead} page${st.pagesRead === 1 ? '' : 's'} read)` : ''}. {st.contactForm || st.facebook || st.phone ? 'Use one of these instead.' : ''}</p>}</div>
                  {(st.contactForm || st.facebook || st.instagram || st.phone) && <ul className="space-y-1 pt-1">
                    {st.contactForm && <li className="flex justify-between gap-3"><span className="text-slate-400">Contact form</span>{out(st.contactForm, 'Open the form')}</li>}
                    {st.facebook && <li className="flex justify-between gap-3"><span className="text-slate-400">Facebook</span>{out(st.facebook, st.facebook.replace(/^https?:\/\/(www\.|m\.)?facebook\.com\//, ''))}</li>}
                    {st.instagram && <li className="flex justify-between gap-3"><span className="text-slate-400">Instagram</span>{out(st.instagram, '@' + st.instagram.replace(/^https?:\/\/(www\.)?instagram\.com\//, ''))}</li>}
                    {st.phone && <li className="flex justify-between gap-3"><span className="text-slate-400">Phone</span><a className="text-slate-100" href={'tel:' + st.phone.replace(/[^+0-9]/g, '')}>{st.phone}</a></li>}
                  </ul>}
                  {!mails.length && open.website && <p className="pt-1 text-xs text-slate-400">No email on the site. An email finder such as Hunter or Apollo can search <span className="font-semibold text-slate-200">{open.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}</span> for the owner’s address.</p>}
                </div>); })()}
              {open.site && (
                <dl className="mt-3 divide-y divide-slate-800">
                  {open.site.note && <p className="pb-2 text-rose-300">{open.site.note}</p>}
                  {([['Loads over https', open.site.https], ['Set up for a phone screen', open.site.mobileViewport], ['Tap-to-call link', open.site.tapToCall], ['Ad tags on the site', open.site.adTags]] as const).map(([label, ok]) => (
                    <div key={label} className="flex justify-between gap-3 py-2"><dt>{label}</dt><dd className={ok ? 'font-semibold text-emerald-300' : 'font-semibold text-rose-300'}>{open.site!.reachable ? (ok ? 'Yes' : 'No') : '–'}</dd></div>
                  ))}
                </dl>
              )}
            </div>
            <div className={card + ' lg:col-span-2'}>
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-slate-100">Next 90 days, if it reached the top 3</h3><span className="rounded-full border border-amber-500/70 px-2.5 py-0.5 text-xs text-amber-300">Modeled, not measured</span></div>
              {!open.projection && <div className="mt-3 space-y-3 text-slate-400"><p>No search figures were found for this search in this area, so nothing is projected.</p><button type="button" className={btn} disabled={busy === 'fig'} onClick={() => patch({ recheck: true }, 'fig')}>{busy === 'fig' ? 'Looking…' : 'Look again'}</button></div>}
              {open.projection && (
                <>
                  <p className="mt-1 text-xs text-slate-400">{open.market && open.market.length > 1 ? `Across ${open.market.length} searches here: the scanned one, the most searched and the most expensive (${open.market.map((k) => k.keyword).join(', ')}).` : `From Google Ads figures for “${open.figures?.via}” here (${open.figures?.searches?.toLocaleString() ?? '–'} searches a month).`} The largest search is counted in full and the others at 40%; a top-three listing is taken to get 7% to 12% of searches, or 3% to 6% where ads fill the top of the page (law, emergency trades).{typeof open.visibility?.score === 'number' ? ` Visibility score today: ${open.visibility.score.toFixed(1)} of 100.` : ''}</p>
                  <table className="mt-3 w-full text-left"><tbody className="divide-y divide-slate-800">
                    {([['Searches', open.projection.searches.toLocaleString()], ['Visits now', span(open.projection.visitsNow)], ['Visits in the top 3', span(open.projection.visitsTop3)], ['Extra calls', span(open.projection.extraCalls)], ['Extra jobs', span(open.projection.extraJobs)], ['Extra revenue', span(open.projection.extraRevenue, '$')], ...(open.projection.adCost ? [['Cost to buy those visits with ads', span(open.projection.adCost, '$')]] : [])] as [string, string][]).map(([k, v]) => (
                      <tr key={k}><th scope="row" className="py-2 pr-3 font-normal text-slate-300">{k}</th><td className="whitespace-nowrap py-2 font-semibold tabular-nums text-slate-100">{v}</td></tr>
                    ))}
                  </tbody></table>
                  <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); patch({ assumptions: { callRate: Number(d.get('call')) / 100, closeRate: Number(d.get('close')) / 100, jobValue: Number(d.get('job')) } }, 'assume'); }}>
                    <label className="flex flex-col gap-1.5 text-xs text-slate-400">Calls per 100 visits<input name="call" type="number" min={0.5} max={90} step={0.5} key={'c' + open.assumptions.callRate} defaultValue={+(open.assumptions.callRate * 100).toFixed(1)} className={field + ' w-28'} /></label>
                    <label className="flex flex-col gap-1.5 text-xs text-slate-400">Jobs per 100 calls<input name="close" type="number" min={1} max={100} step={1} key={'k' + open.assumptions.closeRate} defaultValue={+(open.assumptions.closeRate * 100).toFixed(0)} className={field + ' w-28'} /></label>
                    <label className="flex flex-col gap-1.5 text-xs text-slate-400">Average job, $<input name="job" type="number" min={1} step={1} key={'j' + open.assumptions.jobValue} defaultValue={open.assumptions.jobValue} className={field + ' w-28'} /></label>
                    <button className={btn} disabled={busy === 'assume'}>Recalculate</button>
                  </form>
                </>
              )}
            </div>
          </div>
          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold text-slate-100">Draft message</h3>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={() => navigator.clipboard.writeText(open.draft.subject + '\n\n' + open.draft.body).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>{copied ? 'Copied' : 'Copy'}</button>
                {(open.site?.emails?.[0] ?? open.site?.email) && <a className={btn} target="_blank" rel="noopener noreferrer" href={'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(open.site!.emails?.[0] ?? open.site!.email ?? '') + '&su=' + encodeURIComponent(open.draft.subject) + '&body=' + encodeURIComponent(open.draft.body)}>Open in Gmail</a>}
                <button type="button" className={btn} disabled={open.status === 'contacted'} onClick={() => patch({ status: 'contacted' })}>Mark as contacted</button>
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-400">Nothing is sent from here. {open.link && <>The link in it opens <a className="text-[#ff8a52] underline" href={open.link} target="_blank" rel="noopener">this prospect’s 90-day brief</a>. Other businesses appear in it only as competitors.</>} <button type="button" className="text-[#ff8a52] underline disabled:opacity-40" disabled={busy === 'fig'} onClick={() => patch({ recheck: true }, 'fig')}>{busy === 'fig' ? 'Rebuilding…' : 'Rebuild the brief'}</button></p>
            {open.activity && (() => { const a = open.activity!, when = (d: string | null) => (d ? new Date(d).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''); return (
              <p className="mt-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-300">
                {a.opens === 0 ? 'Their brief has not been opened yet.' : <>Brief opened <b className="text-slate-100">{a.opens} time{a.opens === 1 ? '' : 's'}</b>{a.opens > 1 ? `, first ${when(a.firstOpened)}, last ${when(a.lastOpened)}` : `, ${when(a.lastOpened)}`}. {a.reads ? `Scrolled to the end ${a.reads} time${a.reads === 1 ? '' : 's'}. ` : ''}{a.plays ? '' : 'No recording played yet.'}</>}
                {(a.recordings ?? []).map((r) => { const mmss = (n: number) => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); return <span key={r.which} className="block">{r.which === 'a recording' ? 'A recording' : 'The ' + r.which + ' recording'} was played <b className="text-slate-100">{r.plays} time{r.plays === 1 ? '' : 's'}</b>, last {when(r.lastPlayed)}{r.watchedSeconds ? `, watched to ${mmss(r.watchedSeconds)}${r.lengthSeconds ? ' of ' + mmss(r.lengthSeconds) : ''}` : ''}.</span>; })}
                <span className="block text-xs text-slate-500">Counts visits to the link, not people. Your own views while signed in are left out, and so are mail scanners where we can tell.</span>
              </p>); })()}
            <div className="mt-3 max-w-[78ch] rounded-lg border border-slate-800 bg-slate-950 p-4">
              <p className="text-xs text-slate-500">Subject</p><p className="mb-3 font-semibold text-slate-100">{open.draft.subject}</p>
              <p className="whitespace-pre-line text-slate-200">{open.draft.body}</p>
            </div>
          </div>
          <div className={card}>
            <h3 className="font-semibold text-slate-100">Notes</h3>
            <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); patch({ notes: String(new FormData(e.currentTarget).get('notes') ?? '') }, 'notes'); }}>
              <textarea name="notes" key={open.id} defaultValue={open.notes} rows={3} aria-label="Notes" className={field + ' w-full'} />
              <button className={btn} disabled={busy === 'notes'}>{busy === 'notes' ? 'Saving…' : 'Save notes'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
