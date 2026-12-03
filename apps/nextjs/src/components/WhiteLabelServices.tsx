'use client';
import { useEffect, useState } from 'react';
import { goPay } from '@/lib/ga';

/**
 * White-Label Services: an agency picks a client, sees what its listing and latest scan say, and
 * orders a citation build or a local traffic campaign with the form already filled in. Below,
 * every paid order with its status and proof report. Admins only for now. Nothing here appears on
 * scan reports, share links or embeds.
 */

type ServiceType = 'citation_sync' | 'traffic_boost' | 'aio_package' | 'consultation';
type Option = { key: string; name: string; cents: number; monthly: boolean; resaleLow: number; resaleHigh: number; badge?: string; summary?: string; deliverables: string[] };
type Item = { service: Service; option: Option | null };
type Service = { type: ServiceType; name: string; cents: number; monthly: boolean; resale: string; blurb?: string; includes?: { title: string; note: string }[]; options?: Option[]; deliverables?: string[]; sla?: string };
type Client = { id: string; name: string; profile: string | null; location: string | null; placeId: string | null; source: 'listing' | 'scans' };
type Photo = { url: string; thumb: string };
type Listing = { name: string; address: string; phone: string; website: string; category: string; hours: string; description: string; logo: string | null; photos: Photo[]; mapsUrl: string | null };
type Scan = { id: string; keyword: string; gridSize: number; at: string; outerPins: number; weakOuterPinsCount: number; weakZipCodes: string[]; trackedKeywords: string[]; aioCitedDomains: string[] };
type Ctx = { client: Client; listing: Listing | null; listingProblem: string | null; scan: Scan | null };
type Order = { id: string; createdAt: string; client: string; service: string; serviceName: string; status: string; cents: number; monthly: boolean; deliverableUrl: string | null; buyer: string | null; intake: string[] | null };
type Data = { ready: boolean; services: Service[]; clients: Client[]; orders: Order[]; admin: boolean; bookingUrl?: string };

const usd = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const STATUS: Record<string, { label: string; tone: string }> = {
  intake_submitted: { label: 'Intake submitted', tone: 'border-sky-500/40 bg-sky-500/10 text-sky-200' },
  live: { label: 'Live', tone: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' },
  completed: { label: 'Completed', tone: 'border-slate-500/40 bg-slate-500/10 text-slate-200' },
  paused: { label: 'Paused', tone: 'border-amber-500/40 bg-amber-500/10 text-amber-200' },
};
const dateOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
/** Matches the server's limits in serviceCatalog.ts. */
const PHOTO_MAX = 10;
const DESCRIPTION_CAP = 2000;
const publicLink = (v: string) => {
  try {
    const u = new URL(v);
    return v.length <= 2000 && u.protocol === 'https:' && u.hostname.includes('.');
  } catch {
    return false;
  }
};

async function json<T>(r: Response): Promise<T> {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || 'Something went wrong.');
  return d as T;
}

function Lock() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-600 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-300">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      Admin only
    </span>
  );
}

const money = (n: number) => '$' + n.toLocaleString('en-US');
const pillNeutral = 'inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300';
const tag = 'rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider';
const resaleTag = 'rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-emerald-400';
const cardBase = 'flex flex-col justify-between gap-6 rounded-2xl border p-6';

function Dot({ className }: { className: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={'mt-0.5 shrink-0 ' + className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5l2.5 2.5 4.5-5" />
    </svg>
  );
}

export default function WhiteLabelServices() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [clientId, setClientId] = useState('');
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [ctxError, setCtxError] = useState('');
  const [loadingCtx, setLoadingCtx] = useState(false);
  const [ordering, setOrdering] = useState<Item[] | null>(null);
  const [tier, setTier] = useState('growth');
  const [aioMode, setAioMode] = useState('monthly');
  // Screen-share safe mode: wholesale prices and margins are hidden while a client is watching.
  const [safe, setSafe] = useState(false);
  const [stack, setStack] = useState({ ctr: true, aio: true, citations: false, consult: false });
  const [retainer, setRetainer] = useState(2950);
  const [justPaid, setJustPaid] = useState(false);

  const load = () =>
    fetch('/api/services', { cache: 'no-store' })
      .then((r) => json<Data>(r))
      .then(setData)
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    load();
    // Back from Stripe: the paid order is recorded, and the address tidied.
    const q = new URLSearchParams(window.location.search);
    const paid = q.get('service_paid');
    if (!paid) return;
    window.history.replaceState(null, '', '/services');
    if (paid === 'cancelled') {
      setNotice('Checkout cancelled: nothing was charged.');
      return;
    }
    fetch('/api/services/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: paid }) })
      .then((r) => json<{ client: string }>(r))
      .then((d) => {
        setNotice(`Order received for ${d.client}. It is set up by hand; its status and proof report show below.`);
        setJustPaid(true);
        load();
      })
      .catch((e) => setNotice((e as Error).message));
  }, []);

  useEffect(() => {
    setCtx(null);
    setCtxError('');
    if (!clientId) return;
    let live = true;
    setLoadingCtx(true);
    fetch('/api/services/context?client=' + encodeURIComponent(clientId), { cache: 'no-store' })
      .then((r) => json<Ctx>(r))
      .then((d) => live && setCtx(d))
      .catch((e) => live && setCtxError((e as Error).message))
      .finally(() => live && setLoadingCtx(false));
    return () => {
      live = false;
    };
  }, [clientId]);

  if (error) return <div className="mx-auto max-w-7xl p-5"><p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-rose-100">{error}</p></div>;
  if (!data) return <div className="mx-auto max-w-7xl p-5 text-slate-400">Loading…</div>;
  const listings = data.clients.filter((c) => c.source === 'listing');
  const scanned = data.clients.filter((c) => c.source === 'scans');
  const svc = (t: ServiceType) => data.services.find((s) => s.type === t)!;
  const ctrSvc = svc('traffic_boost'), aioSvc = svc('aio_package'), citeSvc = svc('citation_sync'), consultSvc = svc('consultation');
  const ctr = ctrSvc.options?.find((o) => o.key === tier) ?? ctrSvc.options![0];
  const aio = aioSvc.options?.find((o) => o.key === aioMode) ?? aioSvc.options![0];
  const needClient = !clientId ? 'Pick a client first' : !ctx ? 'Loading the client…' : '';
  const canOrder = Boolean(ctx) && data.ready;

  // The margin simulator: what the picked products cost against what the agency charges its client.
  let wholesaleMonthly = 0, wholesaleOnce = 0;
  if (stack.ctr) wholesaleMonthly += ctr.cents / 100;
  if (stack.aio && aio.monthly) wholesaleMonthly += aio.cents / 100;
  if (stack.aio && !aio.monthly) wholesaleOnce += aio.cents / 100;
  if (stack.citations) wholesaleOnce += citeSvc.cents / 100;
  if (stack.consult) wholesaleOnce += consultSvc.cents / 100;
  const firstMonth = wholesaleMonthly + wholesaleOnce, profit = retainer - firstMonth, marginPct = retainer > 0 ? Math.round((profit / retainer) * 100) : 0;
  const stackPicked: Item[] = [
    ...(stack.ctr ? [{ service: ctrSvc, option: ctr }] : []),
    ...(stack.aio ? [{ service: aioSvc, option: aio }] : []),
    ...(stack.citations ? [{ service: citeSvc, option: null }] : []),
    ...(stack.consult ? [{ service: consultSvc, option: null }] : []),
  ];
  const stackNeedsClient = stackPicked.some((i) => i.service.type !== 'consultation');
  const stackItems: { key: keyof typeof stack; label: string }[] = [
    { key: 'ctr', label: `CTR ${ctr.name} (${money(ctr.cents / 100)}/mo)` },
    { key: 'aio', label: `AI Overviews (${money(aio.cents / 100)}${aio.monthly ? '/mo' : ' once'})` },
    { key: 'citations', label: `100 Citations (${money(citeSvc.cents / 100)} once)` },
    { key: 'consult', label: `Brock 1-Hr Call (${money(consultSvc.cents / 100)})` },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-7 sm:px-6 lg:px-8">
      <section className="space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#FF6A28]/20 bg-[#FF6A28]/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#FF6A28]">100% Unbranded Wholesale Execution</span>
              <Lock />
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">White-Label Services</h1>
            <p className="text-sm leading-relaxed text-slate-400 sm:text-base">
              Done-for-you execution you can sell under your own agency&apos;s name. Pick a fulfillment engine, assign a client scan, and we deliver with your logo on every report—nothing here ever appears on scan reports, share links, or embeds.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            {!safe && (
              <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-[#111726] px-4 py-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Avg. Partner Markup</div>
                  <div className="text-lg font-bold tabular-nums text-emerald-400">2.4× – 3.8× ROI</div>
                </div>
                <div className="h-8 w-px bg-white/10" />
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Active Orders</div>
                  <div className="text-lg font-bold tabular-nums">{data.orders.length}</div>
                </div>
              </div>
            )}
            <button type="button" onClick={() => setSafe(!safe)} aria-pressed={safe} title="Hide wholesale pricing and reseller profit margins while screen-sharing with clients" className={'min-h-[44px] rounded-lg border px-3 text-xs font-semibold ' + (safe ? 'border-amber-400/40 bg-amber-500/20 text-amber-300' : 'border-white/10 bg-white/5 text-slate-300')}>
              {safe ? 'Screen-Share Safe: ON' : 'Screen-Share Safe Mode'}
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className={pillNeutral}>Zero Stakeout Branding on Share Links &amp; Embeds</span>
          <span className={pillNeutral}>Real 5G Android Before/After MP4 Proof</span>
          <span className={pillNeutral}>Strict Non-Circumvention · Client Poaching Prohibited</span>
        </div>
      </section>

      {notice && <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-100">{notice}</p>}
      {justPaid && data.bookingUrl && data.orders[0]?.service === 'consultation' && (
        <p className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-100">
          Your consultation is paid. <a href={data.bookingUrl} target="_blank" rel="noreferrer" className="font-bold underline">Pick your time on Brock&apos;s calendar</a>.
        </p>
      )}
      {!data.ready && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">Stripe is not set up, so orders cannot be paid yet.</p>}

      <section aria-labelledby="client-pick" className="rounded-2xl border border-white/10 bg-[#111726] p-5">
        <label id="client-pick" htmlFor="client" className="block text-sm font-semibold">Client</label>
        <select id="client" value={clientId} onChange={(e) => setClientId(e.target.value)} className="mt-2 min-h-[44px] w-full max-w-xl rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm">
          <option value="">Pick a client…</option>
          {listings.length > 0 && (
            <optgroup label="Google listings">
              {listings.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </optgroup>
          )}
          {scanned.length > 0 && (
            <optgroup label="From your scans (no listing connected)">
              {scanned.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </optgroup>
          )}
        </select>
        {loadingCtx && <p className="mt-3 text-sm text-slate-400">Reading the listing and its latest scan…</p>}
        {ctxError && <p role="alert" className="mt-3 text-sm text-rose-300">{ctxError}</p>}
        {ctx && <ClientSummary ctx={ctx} />}
      </section>

      <section aria-label="Services" className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
        {/* Google Ads CTR Traffic Campaign */}
        <article className={cardBase + ' border-[#FF6A28]/30 bg-[#17120E]'}>
          <div className="space-y-5">
            <img src="/services/ctr-campaign-orange.webp" alt="Google Ads CTR Traffic Campaign: hyper-targeted ZIP codes and S2 cells, ad spend included, a verified before-and-after 5G scan every month." width={1280} height={714} loading="lazy" className="aspect-[1280/714] w-full rounded-xl border border-white/10 object-cover" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={tag + ' border-[#FF6A28]/30 bg-[#FF6A28]/20 text-orange-300'}>Monthly</span>
                <span className={tag + ' border-emerald-400/30 bg-emerald-500/20 text-emerald-300'}>Most Ordered</span>
              </div>
              {!safe && <span className={resaleTag}>Resale: {money(ctr.resaleLow)}–{money(ctr.resaleHigh)}/mo</span>}
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold tracking-tight">{ctrSvc.name}</h2>
              <p className="text-sm leading-relaxed text-slate-400">{ctrSvc.blurb}</p>
            </div>
            <div role="group" aria-label="Campaign tier" className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/5 bg-[#0B101B] p-1.5">
              {ctrSvc.options!.map((o) => (
                <button key={o.key} type="button" onClick={() => setTier(o.key)} aria-pressed={o.key === ctr.key} className={'min-h-[56px] rounded-lg border px-2.5 py-2 text-left ' + (o.key === ctr.key ? 'border-[#FF6A28]/40 bg-[#2A1A10] text-white' : 'border-transparent text-slate-400 hover:text-slate-200')}>
                  <span className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold">{o.name}</span>
                    {o.badge && <span className="rounded bg-[#FF6A28]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-orange-300">{o.badge}</span>}
                  </span>
                  <span className="mt-1 block text-sm font-extrabold tabular-nums">{safe ? 'Included' : <>{money(o.cents / 100)}<span className="text-[11px] font-normal text-slate-400">/mo</span></>}</span>
                </button>
              ))}
            </div>
            <div className="space-y-2.5 pt-1">
              <div className="text-xs font-semibold text-slate-400">{ctr.name} Tier Fulfillment ({ctr.summary}):</div>
              <ul className="space-y-2">
                {ctr.deliverables.map((d) => <li key={d} className="flex items-start gap-2.5 text-sm"><Dot className="text-[#FF6A28]" /><span>{d}</span></li>)}
              </ul>
            </div>
          </div>
          <div className="space-y-3 border-t border-white/10 pt-6">
            {!safe && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">Wholesale: <strong className="text-sm tabular-nums text-slate-100">{money(ctr.cents / 100)}/mo</strong> (Ad spend included · one month per order, no auto-renewal)</span>
                <span className="font-semibold tabular-nums text-emerald-400">Est. Profit: +{money(ctr.resaleLow - ctr.cents / 100)}–{money(ctr.resaleHigh - ctr.cents / 100)}/mo</span>
              </div>
            )}
            <button type="button" disabled={!canOrder} onClick={() => setOrdering([{ service: ctrSvc, option: ctr }])} className="min-h-[48px] w-full rounded-xl bg-[#FF6A28] px-4 text-sm font-semibold text-[#1a0d05] hover:bg-[#ff7d45] disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400">
              {needClient || `Start ${ctr.name} Campaign${safe ? '' : ` · ${money(ctr.cents / 100)}/mo`}`}
            </button>
          </div>
        </article>

        {/* AI Overviews Recommendation Package */}
        <article className={cardBase + ' border-emerald-400/30 bg-[#111D27]'}>
          <div className="space-y-5">
            {/* This image carries the wholesale price and the margin, so it is not shown in screen-share safe mode. */}
            {!safe && <img src="/services/aio-package-orange.webp" alt="AI Overviews Recommendation Package: get your client named and recommended when AI answers a local buyer search, across Turn 1, Turn 2 and Turn 3." width={1280} height={714} loading="lazy" className="aspect-[1280/714] w-full rounded-xl border border-white/10 object-cover" />}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={tag + ' border-emerald-400/30 bg-emerald-500/20 text-emerald-300'}>Done For You</span>
                <span className={tag + ' border-[#FF6A28]/30 bg-[#FF6A28]/15 text-orange-300'}>Turn 1–3 AI Loops</span>
              </div>
              {!safe && <span className={resaleTag}>Resale: {money(aio.resaleLow)}–{money(aio.resaleHigh)}/mo</span>}
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold tracking-tight">{aioSvc.name}</h2>
              <p className="text-sm leading-relaxed text-slate-400">{aioSvc.blurb}</p>
            </div>
            <div role="group" aria-label="Billing" className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/5 bg-[#0B101B] p-1.5">
              {aioSvc.options!.map((o) => (
                <button key={o.key} type="button" onClick={() => setAioMode(o.key)} aria-pressed={o.key === aio.key} className={'min-h-[56px] rounded-lg border px-3 py-2 text-left ' + (o.key === aio.key ? 'border-emerald-400/40 bg-[#142929] text-white' : 'border-transparent text-slate-400 hover:text-slate-200')}>
                  <span className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold">{o.name}</span>
                    {o.badge && <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">{o.badge}</span>}
                  </span>
                  <span className="mt-0.5 block text-sm font-extrabold tabular-nums">{safe ? (o.monthly ? 'Recurring' : 'One-Time') : money(o.cents / 100) + (o.monthly ? '/mo' : ' once')}</span>
                </button>
              ))}
            </div>
            <ul className="space-y-2.5 pt-1">
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-emerald-400" /><span><strong>Turn 1–3 Facet Architecture &amp; JSON-LD Entity Schema</strong> engineered for clickable phone numbers and non-commodity snippet grounding</span></li>
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-emerald-400" /><span><strong>External AI Citation Source Seeding</strong> across the exact third-party directories, review hubs, and local lists feeding Google &amp; ChatGPT in their city</span></li>
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-emerald-400" /><span><strong>Before-and-after AI Overview &amp; Turn-2/3 video scans</strong> captured on real physical 5G phones</span></li>
            </ul>
          </div>
          <div className="space-y-3 border-t border-white/10 pt-6">
            {!safe && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">Wholesale: <strong className="text-sm tabular-nums text-slate-100">{money(aio.cents / 100)}{aio.monthly ? '/mo' : ' sprint'}</strong>{aio.monthly ? ' (one month per order, no auto-renewal)' : ''}</span>
                <span className="font-semibold tabular-nums text-emerald-400">Est. Profit: +{money(Math.max(0, aio.resaleLow - aio.cents / 100))}–{money(Math.max(0, aio.resaleHigh - aio.cents / 100))}{aio.monthly ? '/mo' : ''}</span>
              </div>
            )}
            <button type="button" disabled={!canOrder} onClick={() => setOrdering([{ service: aioSvc, option: aio }])} className="min-h-[48px] w-full rounded-xl bg-emerald-400 px-4 text-sm font-semibold text-slate-950 hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400">
              {needClient || `Order the AI Overviews Package${safe ? '' : ` · ${money(aio.cents / 100)}${aio.monthly ? '/mo' : ''}`}`}
            </button>
          </div>
        </article>

        {/* Niche & Geo-Targeted Citations */}
        <article className={cardBase + ' border-white/10 bg-[#111726]'}>
          <div className="space-y-4">
            <img src="/services/citations-orange.webp" alt="Niche &amp; Geo-Targeted Citations: existing listings audited first, then 100 manual listings with logo, geo-tagged photos, hours and unique descriptions." width={1280} height={714} loading="lazy" className="aspect-[1280/714] w-full rounded-xl border border-white/10 object-cover" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={tag + ' border-white/10 bg-white/5 text-slate-300'}>One-Time Build</span>
                <span className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300">100 Manual Listings</span>
              </div>
              {!safe && <span className={resaleTag}>Resale: $397–$500 (+$200–$303 profit)</span>}
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold tracking-tight">Niche &amp; Geo-Targeted Citations</h2>
              <p className="text-sm leading-relaxed text-slate-400">100 manual directory listings chosen for the client&apos;s exact trade and city, complete with logo, geo-tagged photos, hours, and unique entity descriptions. We audit existing listings first so nothing is duplicated.</p>
            </div>
            <ul className="space-y-2.5 pt-1">
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-[#FF6A28]" /><span>Dedicated indexing pass across every new directory listing</span></li>
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-[#FF6A28]" /><span>100% white-label report with every login credential — your client owns the listings</span></li>
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-[#FF6A28]" /><span>Delivered ready-to-send in 7–10 business days</span></li>
            </ul>
          </div>
          <div className="space-y-3 border-t border-white/10 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">{safe ? 'Turnaround: 7–10 business days' : <>Wholesale: <strong className="text-sm tabular-nums text-slate-100">{money(citeSvc.cents / 100)} once</strong></>}</span>
              <span className="font-medium text-slate-400">Zero recurring lock-in</span>
            </div>
            <button type="button" disabled={!canOrder} onClick={() => setOrdering([{ service: citeSvc, option: null }])} className="min-h-[48px] w-full rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400">
              {needClient || `Order a Citation Build${safe ? '' : ` · ${money(citeSvc.cents / 100)}`}`}
            </button>
          </div>
        </article>

        {/* One-Hour Consultation with Brock Misner */}
        <article className={cardBase + ' border-white/10 bg-[#111726]'}>
          <div className="space-y-4">
            <img src="/services/consultation.webp" alt="60-minute technical strategy and diagnostics session with Brock Misner." width={1280} height={714} loading="lazy" className="aspect-[1280/714] w-full rounded-xl border border-white/10 object-cover" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={tag + ' border-amber-400/30 bg-amber-500/15 text-amber-300'}>One Hour With Brock</span>
                <span className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300">1-on-1 Live Diagnostic</span>
              </div>
              <span className="text-xs font-semibold text-amber-400">HD Recording Included</span>
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold tracking-tight">{consultSvc.name}</h2>
              <p className="text-sm leading-relaxed text-slate-400">{consultSvc.blurb}</p>
            </div>
            <ul className="space-y-2.5 pt-1">
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-amber-400" /><span>Live on video with your real-device 5G grids &amp; AI scans on screen</span></li>
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-amber-400" /><span>Full HD video recording + prioritized action roadmap sent immediately after</span></li>
              <li className="flex items-start gap-2.5 text-sm"><Dot className="text-amber-400" /><span>{data.bookingUrl ? 'Pick your time on Brock’s calendar right after checkout' : 'Give your preferred times when you order; Brock confirms one by email'}</span></li>
            </ul>
          </div>
          <div className="space-y-3 border-t border-white/10 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">Direct 1-on-1 Strategy: <strong className="text-sm tabular-nums text-slate-100">{money(consultSvc.cents / 100)} one hour</strong></span>
            </div>
            <button type="button" disabled={!data.ready} onClick={() => setOrdering([{ service: consultSvc, option: null }])} className="min-h-[48px] w-full rounded-xl bg-amber-400 px-4 text-sm font-semibold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400">
              Book the Consultation · {money(consultSvc.cents / 100)}
            </button>
          </div>
        </article>
      </section>

      {!safe && (
        <section className="rounded-2xl border border-white/10 bg-[#111726] p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="flex-1 space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wider">Agency Retainer Stack &amp; Margin Simulator</h3>
              <p className="text-xs text-slate-400 sm:text-sm">Combine wholesale fulfillment engines to model your net agency profit per client, then launch the entire bundle in one intake.</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {stackItems.map((it) => (
                  <button key={it.key} type="button" aria-pressed={stack[it.key]} onClick={() => setStack({ ...stack, [it.key]: !stack[it.key] })} className={'flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold ' + (stack[it.key] ? 'border-[#FF6A28]/40 bg-[#FF6A28]/20 text-orange-300' : 'border-white/10 bg-white/5 text-slate-300')}>
                    <span className={'flex h-3.5 w-3.5 items-center justify-center rounded text-[10px] font-extrabold ' + (stack[it.key] ? 'bg-[#FF6A28] text-[#1a0d05]' : 'border border-slate-500')}>{stack[it.key] ? '✓' : ''}</span>
                    {it.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-stretch gap-4 rounded-xl border border-white/5 bg-[#0B101B] p-4 sm:flex-row sm:items-center sm:gap-6">
              <div>
                <label htmlFor="wl-retainer" className="block text-[11px] font-semibold uppercase text-slate-400">Your Client Retainer</label>
                <div className="mt-1 flex items-center gap-1">
                  <span className="text-sm font-bold text-slate-400">$</span>
                  <input id="wl-retainer" type="number" step={50} min={0} value={retainer} onChange={(e) => setRetainer(Number(e.target.value) || 0)} className="min-h-[40px] w-24 rounded-lg border border-white/10 bg-[#090D16] px-2 text-sm font-bold tabular-nums text-slate-100" />
                  <span className="text-xs text-slate-400">/mo</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-slate-400">Wholesale Cost</div>
                <div className="mt-0.5 text-base font-bold tabular-nums">{money(firstMonth)} <span className="text-xs font-normal text-slate-400">({money(wholesaleMonthly)}/mo ongoing)</span></div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-slate-400">Your Net Profit</div>
                <div className={'mt-0.5 text-lg font-extrabold tabular-nums ' + (profit >= 0 ? 'text-emerald-400' : 'text-rose-400')}>{profit >= 0 ? '+' : '−'}{money(Math.abs(profit))} <span className="text-xs font-semibold">({marginPct}%)</span></div>
              </div>
              <button type="button" disabled={!stackPicked.length || !data.ready || (stackNeedsClient && !ctx)} onClick={() => setOrdering(stackPicked)} className="min-h-[44px] shrink-0 rounded-xl bg-[#FF6A28] px-4 text-xs font-bold text-[#1a0d05] hover:bg-[#ff7d45] disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400">
                {stackNeedsClient && !ctx ? 'Pick a client first' : 'Launch Stack'}
              </button>
            </div>
          </div>
        </section>
      )}

      <Orders orders={data.orders} admin={data.admin} safe={safe} bookingUrl={data.bookingUrl ?? ''} onChanged={load} />
      {ordering && (ctx || ordering.every((i) => i.service.type === 'consultation')) && <OrderForm items={ordering} ctx={ctx} safe={safe} bookingUrl={data.bookingUrl ?? ''} onClose={() => setOrdering(null)} />}
    </div>
  );
}

function ClientSummary({ ctx }: { ctx: Ctx }) {
  const l = ctx.listing;
  const s = ctx.scan;
  return (
    <div className="mt-4 grid gap-4 md:grid-cols-2">
      <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Google listing</p>
        {l ? (
          <div className="mt-2 flex gap-3">
            {l.logo && <img src={l.logo} alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg object-cover" />}
            <dl className="grid min-w-0 grid-cols-[auto,1fr] gap-x-3 gap-y-1">
              <dt className="text-slate-400">Name</dt><dd className="truncate">{l.name}</dd>
              <dt className="text-slate-400">Category</dt><dd>{l.category || '—'}</dd>
              <dt className="text-slate-400">Address</dt><dd>{l.address || '—'}</dd>
              <dt className="text-slate-400">Phone</dt><dd>{l.phone || '—'}</dd>
              <dt className="text-slate-400">Website</dt><dd className="truncate">{l.website || '—'}</dd>
              <dt className="text-slate-400">Hours</dt><dd>{l.hours || '—'}</dd>
            </dl>
          </div>
        ) : (
          <p className="mt-2 text-slate-300">{ctx.listingProblem ? `Could not read the listing: ${ctx.listingProblem}` : 'No Google listing connected for this client; fill the details in by hand.'}</p>
        )}
      </div>
      <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Latest scan</p>
        {s ? (
          <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1">
            <dt className="text-slate-400">Scan</dt><dd>“{s.keyword}”, {s.gridSize}×{s.gridSize}, {dateOf(s.at)}</dd>
            <dt className="text-slate-400">Weak outer points</dt><dd>{s.weakOuterPinsCount} of {s.outerPins} <span className="text-slate-500">(not in the top 3)</span></dd>
            <dt className="text-slate-400">Weak ZIP codes</dt><dd>{s.weakZipCodes.join(', ') || '—'}</dd>
            <dt className="text-slate-400">Keywords</dt><dd>{s.trackedKeywords.join(', ') || '—'}</dd>
            <dt className="text-slate-400">AI Overview cites</dt><dd>{s.aioCitedDomains.join(', ') || '—'}</dd>
          </dl>
        ) : (
          <p className="mt-2 text-slate-300">No finished scan for this client on this account yet. Run one to fill in the ZIP codes and keywords.</p>
        )}
      </div>
    </div>
  );
}

const input = 'mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 placeholder:text-slate-500';
const area = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500';

/** The order form, filled in from the listing and the latest scan, then on to Stripe. */
function OrderForm({ items, ctx, safe, bookingUrl, onClose }: { items: Item[]; ctx: Ctx | null; safe: boolean; bookingUrl: string; onClose: () => void }) {
  const l = ctx?.listing ?? null;
  const has = (t: ServiceType) => items.some((i) => i.service.type === t);
  const citation = has('citation_sync'), traffic = has('traffic_boost'), aioPkg = has('aio_package'), consult = has('consultation');
  const onlyConsult = items.length === 1 && consult;
  const termOf = (i: Item) => ({ cents: i.option?.cents ?? i.service.cents, monthly: i.option ? i.option.monthly : i.service.monthly, name: i.service.name + (i.option ? ' · ' + i.option.name : '') });
  const total = items.reduce((n, i) => n + termOf(i).cents, 0);
  const priceLabel = items.length > 1 ? usd(total) + ' today' : usd(total) + (termOf(items[0]).monthly ? '/mo' : onlyConsult ? ' one hour' : ' once');
  const title = items.length > 1 ? 'Custom Agency Bundle' : termOf(items[0]).name;
  const [f, setF] = useState({
    times: '',
    notes: '',
    business: l?.name ?? ctx?.client.name ?? '',
    address: l?.address ?? '',
    phone: l?.phone ?? '',
    website: l?.website ?? '',
    category: l?.category ?? '',
    hours: l?.hours ?? '',
    description: l?.description ?? '',
    logo: l?.logo ?? '',
    oldNap: '',
    zips: (ctx?.scan?.weakZipCodes ?? []).join(', '),
    keywords: (ctx?.scan?.trackedKeywords ?? []).join(', '),
    destination: 'gbp' as 'gbp' | 'landing',
    url: l?.mapsUrl ?? (ctx?.client.placeId ? 'https://www.google.com/maps/place/?q=place_id:' + ctx.client.placeId : ''),
  });
  const [photos, setPhotos] = useState<Photo[]>(l?.photos ?? []);
  const [photoLink, setPhotoLink] = useState('');
  const [photoProblem, setPhotoProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  function addPhoto() {
    const url = photoLink.trim();
    if (!url) return;
    if (!publicLink(url)) return setPhotoProblem('Give a public link to the photo, starting with https://.');
    if (photos.some((p) => p.url === url)) return setPhotoProblem('That photo is already on the list.');
    setPhotos([...photos, { url, thumb: url }]);
    setPhotoLink('');
    setPhotoProblem('');
  }
  const pickDestination = (d: 'gbp' | 'landing') =>
    setF({ ...f, destination: d, url: d === 'landing' ? (l?.website ?? '') : (l?.mapsUrl ?? (ctx?.client.placeId ? 'https://www.google.com/maps/place/?q=place_id:' + ctx.client.placeId : '')) });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setProblem('');
    setBusy(true);
    try {
      const intakeFor = (t: ServiceType) =>
        t === 'citation_sync'
          ? { business: f.business, address: f.address, phone: f.phone, website: f.website, category: f.category, hours: f.hours, description: f.description, logo: f.logo, photos: photos.map((p) => p.url), oldNap: f.oldNap }
          : t === 'aio_package'
            ? { business: f.business, keywords: f.keywords, website: f.website, notes: f.notes }
            : t === 'consultation'
              ? { business: f.business, times: f.times, notes: f.notes }
              : { business: f.business, zips: f.zips, keywords: f.keywords, destination: f.destination, url: f.url };
      const d = await json<{ url: string }>(await fetch('/api/services', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client: ctx?.client.id, items: items.map((i) => ({ service: i.service.type, option: i.option?.key, intake: intakeFor(i.service.type) })) }) }));
      goPay(d.url, 'whitelabel');
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
      <div className="h-full w-full max-w-lg overflow-y-auto border-l border-white/10 bg-[#0E1422]">
        <form onSubmit={submit} role="dialog" aria-modal="true" aria-label={title} className="space-y-4 p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#FF6A28]">100% White-Label Intake</span>
              <h2 className="mt-1 text-xl font-bold">{title}</h2>
            </div>
            <button type="button" onClick={onClose} className="min-h-[44px] rounded-lg border border-white/10 bg-white/5 px-3 text-sm text-slate-300 hover:bg-white/10">Close</button>
          </div>
          <div className="space-y-2.5 rounded-xl border border-white/5 bg-[#0B101B] p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-400">Selected Fulfillment</span>
              <span className="font-bold tabular-nums">{safe ? 'Agency Wholesale Account' : priceLabel}</span>
            </div>
            {ctx && !onlyConsult && <div className="flex items-center justify-between text-xs"><span className="text-slate-400">Client</span><span>{ctx.client.name}</span></div>}
            {items.map((i) => (
              <div key={i.service.type} className="space-y-1.5 border-t border-white/5 pt-2">
                <div className="flex items-start justify-between gap-3 text-xs font-semibold">
                  <span>{termOf(i).name}</span>
                  {!safe && items.length > 1 && <span className="shrink-0 tabular-nums">{usd(termOf(i).cents)}{termOf(i).monthly ? ' · one month' : ''}</span>}
                </div>
                {i.service.sla && <div className="text-[11px] text-slate-400">{i.service.type === 'consultation' && bookingUrl ? 'You pick the time on the calendar after checkout' : i.service.sla}</div>}
                <ul className="space-y-1">
                  {(i.option?.deliverables ?? i.service.deliverables ?? []).map((d) => <li key={d} className="flex items-start gap-2 text-xs"><span aria-hidden="true" className="text-emerald-400">✓</span><span>{d}</span></li>)}
                </ul>
              </div>
            ))}
          </div>
          {items.some((i) => termOf(i).monthly) && <p className="text-xs text-slate-400">Monthly products run for one month from setup and do not renew. Order again to keep one running.</p>}
          <label className="block text-sm"><span className="font-semibold">{onlyConsult ? 'Client or agency this is about (optional)' : 'Business name'}</span><input required={!onlyConsult} value={f.business} onChange={set('business')} className={input} /></label>
          {consult && (
            <>
              {!bookingUrl && (
                <label className="block text-sm">
                  <span className="font-semibold">Consultation: times that suit you</span> <span className="text-slate-400">(two or three, with your time zone)</span>
                  <textarea required rows={3} value={f.times} onChange={set('times')} placeholder="Thu Dec 4 at 2:00 PM ET, or Fri Dec 5 at 11:30 AM ET" className={area} />
                </label>
              )}
              {bookingUrl && <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">Consultation: you pick your time on Brock&apos;s calendar right after you pay.</p>}
            </>
          )}
          {(aioPkg || traffic) && (
            <label className="block text-sm">
              <span className="font-semibold">{aioPkg ? 'Priority buyer keywords / Turn-1 prompts' : 'Keywords people search'}</span>
              <textarea required rows={2} value={f.keywords} onChange={set('keywords')} placeholder="emergency plumber near me, water heater repair" className={area} />
              {aioPkg && <span className="mt-1 block text-xs text-slate-400">We cross-check these against weak S2 cells and Turn 1–3 AI Overview triggers.</span>}
            </label>
          )}
          {aioPkg && !citation && <label className="block text-sm"><span className="font-semibold">Website</span> <span className="text-slate-400">(optional)</span><input value={f.website} onChange={set('website')} placeholder="https://" className={input} /></label>}
          {(aioPkg || consult) && (
            <label className="block text-sm">
              <span className="font-semibold">{consult && !aioPkg ? 'What you want to work through' : 'Agency fulfillment notes'}</span> <span className="text-slate-400">(optional)</span>
              <textarea rows={3} value={f.notes} onChange={set('notes')} placeholder="Specific service margins, high-ticket jobs to prioritize, or GBP nuances..." className={area} />
            </label>
          )}
          {citation && (
            <>
              <label className="block text-sm"><span className="font-semibold">Address</span><input required value={f.address} onChange={set('address')} className={input} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm"><span className="font-semibold">Phone</span><input required value={f.phone} onChange={set('phone')} className={input} /></label>
                <label className="block text-sm"><span className="font-semibold">Primary category</span><input value={f.category} onChange={set('category')} className={input} /></label>
              </div>
              <label className="block text-sm"><span className="font-semibold">Website</span><input value={f.website} onChange={set('website')} placeholder="https://" className={input} /></label>
              <label className="block text-sm"><span className="font-semibold">Hours</span><textarea rows={2} value={f.hours} onChange={set('hours')} className={area} /></label>
              <label className="block text-sm">
                <span className="font-semibold">Business description</span> <span className="text-slate-400">(each directory gets its own unique version written from this)</span>
                <textarea rows={4} maxLength={DESCRIPTION_CAP} value={f.description} onChange={set('description')} placeholder="What the business does, its main services and the areas it serves" className={area} />
              </label>
              <label className="block text-sm">
                <span className="font-semibold">Logo</span>
                <div className="flex items-center gap-3">
                  {f.logo && <img src={f.logo} alt="" width={40} height={40} className="mt-1 h-10 w-10 rounded-md object-cover" />}
                  <input value={f.logo} onChange={set('logo')} placeholder="A link to the logo" className={input} />
                </div>
              </label>
              <fieldset className="text-sm">
                <legend className="font-semibold">
                  Photos{' '}
                  <span className="font-normal text-slate-400">
                    ({photos.length} of {PHOTO_MAX}
                    {l?.photos.length ? ', starting with the ones on the Google listing' : ''})
                  </span>
                </legend>
                {photos.length > 0 && (
                  <ul className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-5">
                    {photos.map((p, n) => (
                      <li key={p.url} className="relative">
                        <img src={p.thumb} alt={`Photo ${n + 1}`} className="aspect-square w-full rounded-md border border-slate-800 bg-slate-950 object-cover" />
                        <button
                          type="button"
                          onClick={() => setPhotos(photos.filter((x) => x.url !== p.url))}
                          aria-label={`Remove photo ${n + 1}`}
                          className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-black/75 text-base leading-none text-white hover:bg-black"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {photos.length < PHOTO_MAX && (
                  <div className="flex gap-2">
                    <input
                      value={photoLink}
                      onChange={(e) => setPhotoLink(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addPhoto();
                        }
                      }}
                      aria-label="A link to another photo"
                      placeholder="A link to another photo (https://…)"
                      className={input}
                    />
                    <button type="button" onClick={addPhoto} className="mt-1 min-h-[44px] shrink-0 rounded-lg border border-slate-600 px-4 text-sm font-semibold text-slate-100 hover:bg-slate-800">
                      Add
                    </button>
                  </div>
                )}
                {photoProblem && <p role="alert" className="mt-1 text-xs text-rose-300">{photoProblem}</p>}
              </fieldset>
              <label className="block text-sm">
                <span className="font-semibold">Existing listings or old NAP variations to watch for during audit</span> <span className="text-slate-400">(optional)</span>
                <textarea rows={3} value={f.oldNap} onChange={set('oldNap')} placeholder="Directories the business is already on, and any old names, addresses or phone numbers it has used" className={area} />
              </label>
            </>
          )}
          {traffic && (
            <>
              <label className="block text-sm">
                <span className="font-semibold">ZIP codes to target</span> <span className="text-slate-400">(the weak outer points of the latest scan)</span>
                <textarea required rows={2} value={f.zips} onChange={set('zips')} placeholder="33801, 33803" className={area} />
              </label>
              <fieldset className="text-sm">
                <legend className="font-semibold">Where the ads send people</legend>
                <div role="radiogroup" className="mt-2 inline-flex overflow-hidden rounded-lg border border-slate-700 text-sm font-semibold">
                  <button type="button" aria-pressed={f.destination === 'gbp'} onClick={() => pickDestination('gbp')} className={'min-h-[40px] px-3 ' + (f.destination === 'gbp' ? 'bg-emerald-400 text-slate-950' : 'text-slate-300')}>Promoted GBP pin</button>
                  <button type="button" aria-pressed={f.destination === 'landing'} onClick={() => pickDestination('landing')} className={'min-h-[40px] px-3 ' + (f.destination === 'landing' ? 'bg-emerald-400 text-slate-950' : 'text-slate-300')}>Local landing page</button>
                </div>
              </fieldset>
              <label className="block text-sm">
                <span className="font-semibold">{f.destination === 'gbp' ? 'Google listing link (Maps)' : 'Landing page address'}</span>
                <input required value={f.url} onChange={set('url')} placeholder="https://" className={input} />
              </label>
            </>
          )}
          {problem && <p role="alert" className="text-sm text-rose-300">{problem}</p>}
          <div className="space-y-3 border-t border-white/10 pt-5">
            <button type="submit" disabled={busy} className="min-h-[52px] w-full rounded-xl bg-[#FF6A28] px-4 text-sm font-bold text-[#1a0d05] hover:bg-[#ff7d45] disabled:opacity-60">
              {busy ? 'Working…' : onlyConsult ? `Book the Consultation · ${priceLabel}` : `Launch White-Label Order${safe ? '' : ` · ${priceLabel}`}`}
            </button>
            <p className="text-center text-[11px] text-slate-400">Secure card checkout on Stripe is next. Nothing is charged until you pay there.</p>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Paid orders with their status and proof report. An admin can move each one along and attach the report. */
function Orders({ orders, admin, safe, bookingUrl, onChanged }: { orders: Order[]; admin: boolean; safe: boolean; bookingUrl: string; onChanged: () => void }) {
  const [filter, setFilter] = useState<'all' | 'live' | 'progress'>('all');
  const [q, setQ] = useState('');
  const live = orders.filter((o) => o.status === 'live').length;
  const shown = orders.filter((o) => (filter === 'all' || (filter === 'live' ? o.status === 'live' : o.status !== 'live')) && (o.client + ' ' + o.serviceName).toLowerCase().includes(q.trim().toLowerCase()));
  const tabs: { id: 'all' | 'live' | 'progress'; label: string }[] = [
    { id: 'all', label: `All (${orders.length})` },
    { id: 'live', label: `Live (${live})` },
    { id: 'progress', label: `In Fulfillment (${orders.length - live})` },
  ];
  return (
    <section aria-labelledby="orders-title" className="overflow-hidden rounded-2xl border border-white/10 bg-[#111726]">
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 p-5 sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 id="orders-title" className="text-lg font-bold tracking-tight">Your Orders</h2>
            <span className="rounded-full bg-[#FF6A28]/15 px-2 py-0.5 text-xs font-bold tabular-nums text-[#FF6A28]">{orders.length}</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">Each order is set up by hand. Its status and white-label proof report show here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div role="group" aria-label="Filter orders" className="flex items-center gap-1 rounded-xl border border-white/5 bg-[#0B101B] p-1 text-xs">
            {tabs.map((t) => (
              <button key={t.id} type="button" aria-pressed={filter === t.id} onClick={() => setFilter(t.id)} className={'min-h-[40px] rounded-lg px-2.5 font-semibold ' + (filter === t.id ? 'bg-white/10 text-white' : 'text-slate-400')}>{t.label}</button>
            ))}
          </div>
          <input type="search" aria-label="Filter client or product" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter client or product..." className="min-h-[40px] w-48 rounded-xl border border-white/10 bg-[#090D16] px-3 text-xs text-slate-100 placeholder:text-slate-500 sm:w-56" />
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">{orders.length ? 'No fulfillment orders match your current filter.' : 'No orders yet.'}</p>
      ) : (
        <div className="overflow-x-auto px-5 pb-3 sm:px-6">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-3 pr-3 font-semibold">Ordered</th>
                <th className="py-3 pr-3 font-semibold">Client</th>
                <th className="py-3 pr-3 font-semibold">Product</th>
                <th className="py-3 pr-3 font-semibold">Status</th>
                {!safe && <th className="py-3 pr-3 font-semibold">Wholesale</th>}
                <th className="py-3 font-semibold">White-Label Proof</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => <OrderRow key={o.id} o={o} admin={admin} safe={safe} bookingUrl={bookingUrl} onChanged={onChanged} />)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** One line of an order form. A line whose value is a link (the website, the logo, a photo) opens it. */
function IntakeLine({ text }: { text: string }) {
  const m = /^([^:]+: )(https:\/\/\S+)$/.exec(text);
  if (!m) return <>{text}</>;
  return (
    <>
      {m[1]}
      <a href={m[2]} target="_blank" rel="noreferrer noopener" className="text-emerald-300 underline">
        {m[2]}
      </a>
    </>
  );
}

function OrderRow({ o, admin, safe, bookingUrl, onChanged }: { o: Order; admin: boolean; safe: boolean; bookingUrl: string; onChanged: () => void }) {
  const [status, setStatus] = useState(o.status);
  const [link, setLink] = useState(o.deliverableUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const changed = status !== o.status || link !== (o.deliverableUrl ?? '');
  async function save() {
    setBusy(true);
    setProblem('');
    try {
      await json(await fetch('/api/services/orders/' + encodeURIComponent(o.id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, deliverableUrl: link }) }));
      onChanged();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const tag = STATUS[o.status] ?? { label: o.status, tone: 'border-slate-600 text-slate-300' };
  return (
    <tr className="border-t border-white/5 align-top">
      <td className="py-3 pr-3 whitespace-nowrap">{dateOf(o.createdAt)}</td>
      <td className="py-3 pr-3">
        {o.client}
        {admin && o.buyer && <span className="block text-xs text-slate-500">{o.buyer}</span>}
        {admin && o.intake && (
          <details className="mt-1 text-xs text-slate-400">
            <summary className="cursor-pointer text-emerald-300">Order form</summary>
            <ul className="mt-1 space-y-0.5 [overflow-wrap:anywhere]">{o.intake.map((x) => <li key={x}><IntakeLine text={x} /></li>)}</ul>
          </details>
        )}
      </td>
      <td className="py-3 pr-3">{o.serviceName}</td>
      <td className="py-3 pr-3">
        {admin ? (
          <select aria-label={`Status of the order for ${o.client}`} value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-[36px] rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs">
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        ) : (
          <span className={'inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ' + tag.tone}>{tag.label}</span>
        )}
      </td>
      {!safe && <td className="py-3 pr-3 whitespace-nowrap">{usd(o.cents)}{o.monthly ? '/mo' : ''}</td>}
      <td className="py-3">
        {admin ? (
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={`Proof report link for ${o.client}`} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https:// link to the report" className="min-h-[36px] w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs" />
            {o.deliverableUrl && <a href={o.deliverableUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-emerald-300 hover:underline">Open</a>}
            <button type="button" onClick={save} disabled={!changed || busy} className="min-h-[36px] rounded-lg bg-emerald-400 px-3 text-xs font-bold text-slate-950 disabled:bg-slate-800 disabled:text-slate-500">{busy ? 'Saving…' : 'Save'}</button>
            {problem && <span role="alert" className="block w-full text-xs text-rose-300">{problem}</span>}
          </div>
        ) : o.deliverableUrl ? (
          <a href={o.deliverableUrl} target="_blank" rel="noreferrer" className="font-semibold text-emerald-300 hover:underline">Download</a>
        ) : o.service === 'consultation' && bookingUrl && o.status !== 'completed' ? (
          <a href={bookingUrl} target="_blank" rel="noreferrer" className="font-semibold text-amber-300 hover:underline">Pick your time</a>
        ) : (
          <span className="text-slate-500">Not ready yet</span>
        )}
      </td>
    </tr>
  );
}
