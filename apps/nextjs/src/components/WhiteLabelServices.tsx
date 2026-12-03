'use client';
import { useEffect, useRef, useState } from 'react';
import { Montserrat } from 'next/font/google';
import { goPay } from '@/lib/ga';

/**
 * White-Label Services ("Fulfillment" in the header): three services on cards, a resale calculator,
 * the consultation, and every paid order with its status and proof report. An agency picks a
 * client, and the order form opens filled in from the listing and the latest scan. Open to every
 * account. Nothing here appears on scan reports, share links or embeds.
 */

const montserrat = Montserrat({ subsets: ['latin'], weight: ['500', '600', '700', '800'], display: 'swap' });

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

const money = (n: number) => '$' + n.toLocaleString('en-US');
const ORANGE = '#FF7A1A';
const wrap = 'mx-auto w-full max-w-[1120px] px-5';
const card = 'rounded-[14px] border border-white/[0.12] bg-[#0F131B]';
const cta = 'flex min-h-[50px] w-full items-center justify-center rounded-[10px] bg-[#FF7A1A] px-5 text-base font-extrabold text-[#1A0B02] hover:bg-[#FF8F3D] disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400';
const seg = 'flex gap-1 rounded-[10px] border border-white/[0.12] bg-[#0A0D13] p-1';
const segBtn = (on: boolean) => 'min-h-[44px] flex-1 rounded-[7px] px-2 text-sm font-bold ' + (on ? 'bg-[#FF7A1A] text-[#1A0B02]' : 'text-[#F4F5F7] hover:bg-white/5');
const field = 'min-h-[46px] w-full rounded-[9px] border border-white/[0.12] bg-[#0A0D13] px-3 text-base font-semibold text-[#F4F5F7]';
const muted = 'text-[#B8C0CC]';
/** The short lines on each card; the full scope is under "See deliverables" and on the order form. */
const CTR_LINES: Record<string, [string, string]> = {
  starter: ['1–2 weak ZIP clusters targeted', 'Monthly before-and-after phone scan'],
  growth: ['3–5 weak ZIP and S2 cells targeted', 'Monthly before-and-after phone scan'],
  dominate: ['Full-metro S2 cell coverage', 'Before-and-after phone scans every two weeks'],
};

function Tick() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={ORANGE} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5l2.5 2.5 4.5-5" />
    </svg>
  );
}

/** One service card: picture, name, one line, a way to buy it, three short points, the order button and the full scope. */
function ServiceCard({ img, alt, name, line, pick, price, unit, note, points, full, featured, onOrder, disabled }: { img: string; alt: string; name: string; line: string; pick: React.ReactNode; price: string; unit: string; note?: string; points: string[]; full: string[]; featured?: boolean; onOrder: () => void; disabled: boolean }) {
  return (
    <article className={card + ' flex flex-col p-3.5 pb-5 ' + (featured ? '!border-[#FF7A1A]' : '')}>
      <img src={img} alt={alt} width={1280} height={720} loading="lazy" className="aspect-video w-full rounded-[10px] object-cover" />
      <div className="flex flex-1 flex-col gap-3 px-2 pt-[18px]">
        <h2 className="text-[25px] font-extrabold leading-[1.15]">{name}</h2>
        <p className={'text-base leading-[1.45] ' + muted}>{line}</p>
        {pick}
        <p>
          <span className="text-[38px] font-extrabold tabular-nums">{price}</span>
          <span className={'text-lg ' + muted}> {unit}</span>
          {note && <span className="mt-0.5 block text-[13.5px] text-[#939DAC]">{note}</span>}
        </p>
        <ul className="flex flex-col gap-2.5 border-t border-white/[0.12] pt-3.5">
          {points.map((p) => <li key={p} className="flex gap-2.5 text-[15px] leading-normal"><Tick /><span>{p}</span></li>)}
        </ul>
        <button type="button" disabled={disabled} onClick={onOrder} className={cta + ' mt-auto'}>Order now</button>
        <details className="text-center text-[14.5px]">
          <summary className={'inline-flex min-h-[44px] cursor-pointer list-none items-center underline underline-offset-4 hover:text-white ' + muted}>See deliverables</summary>
          <ul className="mt-1 flex flex-col gap-2 text-left">
            {full.map((d) => <li key={d} className="flex gap-2.5 text-sm leading-normal text-[#D6DBE3]"><Tick /><span>{d}</span></li>)}
          </ul>
        </details>
      </div>
    </article>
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
  const [calcSvc, setCalcSvc] = useState<'ai' | 'ctr' | 'cit'>('ai');
  const [fee, setFee] = useState(1997);
  const [askClient, setAskClient] = useState(false);
  const [justPaid, setJustPaid] = useState(false);
  const clientRef = useRef<HTMLSelectElement>(null);
  // Wholesale prices always show: the screen-share mode went with the old page.
  const safe = false;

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
    setAskClient(false);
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

  if (error) return <div className={wrap + ' py-5'}><p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-rose-100">{error}</p></div>;
  if (!data) return <div className={wrap + ' py-5 text-slate-400'}>Loading…</div>;
  const listings = data.clients.filter((c) => c.source === 'listing');
  const scanned = data.clients.filter((c) => c.source === 'scans');
  const svc = (t: ServiceType) => data.services.find((s) => s.type === t)!;
  const ctrSvc = svc('traffic_boost'), aioSvc = svc('aio_package'), citeSvc = svc('citation_sync'), consultSvc = svc('consultation');
  const ctr = ctrSvc.options?.find((o) => o.key === tier) ?? ctrSvc.options![0];
  const aio = aioSvc.options?.find((o) => o.key === aioMode) ?? aioSvc.options![0];
  const aioOnce = aioSvc.options?.find((o) => !o.monthly);
  const ctrLines = CTR_LINES[ctr.key] ?? [ctr.summary ?? '', ctr.deliverables[2] ?? ''];
  const oneMonth = 'One month per order. It does not renew.';

  // An order for a client needs the client: without one, the picker is shown and asks.
  const order = (items: Item[]) => {
    if (ctx) return setOrdering(items);
    setAskClient(true);
    clientRef.current?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    clientRef.current?.focus({ preventScroll: true });
  };

  // The calculator: what the agency charges its client against what the picked service costs it.
  const calc = calcSvc === 'ctr' ? { cents: ctr.cents, monthly: true } : calcSvc === 'cit' ? { cents: citeSvc.cents, monthly: false } : { cents: aio.cents, monthly: aio.monthly };
  const wholesale = calc.cents / 100;
  const spread = Math.max(0, fee - wholesale);

  return (
    <div className={montserrat.className + ' bg-[#07090E] pb-12 text-[#F4F5F7]'}>
      <nav aria-label="On this page" className={wrap + ' flex flex-wrap justify-end gap-x-6 border-b border-white/[0.12] text-[14.5px] font-semibold'}>
        {[['#services', 'Services'], ['#calc', 'Resale calculator'], ['#orders', 'Your orders']].map(([href, label]) => <a key={href} href={href} className="inline-flex min-h-[48px] items-center text-[#F4F5F7] hover:text-[#FDBA74]">{label}</a>)}
      </nav>

      <section className={wrap + ' pb-10 pt-[52px] text-center'}>
        <h1 className="text-[clamp(38px,6vw,64px)] font-extrabold leading-[1.05] tracking-[-0.02em]">Your brand. <span className="text-[#FF7A1A]">Our execution.</span></h1>
        <p className="mt-3.5 text-[clamp(19px,2.4vw,27px)] leading-[1.3]">White-label services for the clients you want to keep.</p>
        <p className={'mt-3 text-[17px] ' + muted}>Local ads, AI visibility, and citations. Clear scopes. Tangible deliverables.</p>
        <a href="#services" className={cta + ' mt-[26px] !inline-flex !w-auto !px-[30px]'}>Explore services</a>
      </section>

      {(notice || !data.ready || (justPaid && data.bookingUrl && data.orders[0]?.service === 'consultation')) && (
        <div className={wrap + ' mb-6 space-y-3'}>
          {notice && <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-100">{notice}</p>}
          {justPaid && data.bookingUrl && data.orders[0]?.service === 'consultation' && (
            <p className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-100">
              Your consultation is paid. <a href={data.bookingUrl} target="_blank" rel="noreferrer" className="font-bold underline">Pick your time on Brock&apos;s calendar</a>.
            </p>
          )}
          {!data.ready && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">Stripe is not set up, so orders cannot be paid yet.</p>}
        </div>
      )}

      <section aria-labelledby="client-pick" className={wrap + ' mb-4'}>
        <div className={card + ' p-5 ' + (askClient ? '!border-[#FF7A1A]' : '')}>
          <label id="client-pick" htmlFor="client" className="block text-base font-bold">Which client is this for?</label>
          <p className={'mt-1 text-sm ' + muted}>Their listing and latest scan fill in the order form for you.</p>
          <select ref={clientRef} id="client" value={clientId} onChange={(e) => setClientId(e.target.value)} className={field + ' mt-3 max-w-xl'}>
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
          {askClient && !clientId && <p role="alert" className="mt-3 text-sm font-semibold text-[#FDBA74]">{data.clients.length ? 'Pick a client here, then press Order now.' : 'Run a scan for the client first: clients come from your scans and connected listings.'}</p>}
          {loadingCtx && <p className={'mt-3 text-sm ' + muted}>Reading the listing and its latest scan…</p>}
          {ctxError && <p role="alert" className="mt-3 text-sm text-rose-300">{ctxError}</p>}
          {ctx && <ClientSummary ctx={ctx} />}
        </div>
      </section>

      <section id="services" aria-label="Services" className={wrap + ' grid scroll-mt-4 grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3'}>
        <ServiceCard
          img="/services/wl-ctr.webp"
          alt="A targeted neighbourhood on a map and a phone showing a sponsored local result"
          name="Local Ads & CTR"
          line="Reach the right market with a focused local campaign."
          pick={
            <div role="group" aria-label="Package" className={seg}>
              {ctrSvc.options!.map((o) => <button key={o.key} type="button" aria-pressed={o.key === ctr.key} onClick={() => setTier(o.key)} className={segBtn(o.key === ctr.key)}>{o.name}</button>)}
            </div>
          }
          price={money(ctr.cents / 100)}
          unit="/ month"
          note={oneMonth}
          points={[ctrLines[0], 'Ad spend included', ctrLines[1]]}
          full={[...ctr.deliverables, ...(ctrSvc.sla ? [ctrSvc.sla] : [])]}
          disabled={!data.ready || loadingCtx}
          onOrder={() => order([{ service: ctrSvc, option: ctr }])}
        />
        <ServiceCard
          featured
          img="/services/wl-ai.webp"
          alt="AI search answers leading to your client"
          name="AI Search Visibility"
          line="Build your client’s presence in local AI discovery."
          pick={
            <div role="group" aria-label="Billing" className={seg}>
              {aioSvc.options!.map((o) => <button key={o.key} type="button" aria-pressed={o.key === aio.key} onClick={() => setAioMode(o.key)} className={segBtn(o.key === aio.key)}>{o.monthly ? 'Monthly' : '30-day setup'}</button>)}
            </div>
          }
          price={money(aio.cents / 100)}
          unit={aio.monthly ? '/ month' : 'once'}
          note={aio.monthly ? oneMonth : undefined}
          points={['Turn 1–3 content and entity schema', 'External citation work', 'Before-and-after scans on real phones']}
          full={[...aio.deliverables, ...(aioSvc.sla ? [aioSvc.sla] : [])]}
          disabled={!data.ready || loadingCtx}
          onOrder={() => order([{ service: aioSvc, option: aio }])}
        />
        <ServiceCard
          img="/services/wl-citations.webp"
          alt="Your client’s details linked to niche, city and industry listings"
          name="Local Authority Citations"
          line="Create a consistent footprint in your client’s niche and city."
          pick={<span className="self-start rounded-full border border-white/[0.12] px-3 py-[5px] text-[13.5px] font-semibold">One-time build</span>}
          price={money(citeSvc.cents / 100)}
          unit="once"
          points={['Existing listings audited first', '100 manual directory listings', 'Business details, photos and descriptions']}
          full={[...(citeSvc.deliverables ?? []), ...(citeSvc.sla ? [citeSvc.sla] : [])]}
          disabled={!data.ready || loadingCtx}
          onOrder={() => order([{ service: citeSvc, option: null }])}
        />
      </section>

      <section id="calc" className={wrap + ' mt-11 scroll-mt-4'}>
        <div className={card + ' flex flex-wrap items-center gap-[26px] p-[26px]'}>
          <div className="min-w-0 flex-[1_1_240px]">
            <h2 className="text-[30px] font-extrabold leading-tight">Price it your way.</h2>
            <p className={'mt-2.5 text-base leading-normal ' + muted}>Model your resale spread before other agency costs.</p>
          </div>
          <div className="flex min-w-0 flex-[2_1_420px] flex-col gap-3.5">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
              <div>
                <label htmlFor="wl-svc" className={'mb-1.5 block text-[13.5px] ' + muted}>Service</label>
                <select id="wl-svc" value={calcSvc} onChange={(e) => setCalcSvc(e.target.value as 'ai' | 'ctr' | 'cit')} className={field}>
                  <option value="ai">AI Search Visibility</option>
                  <option value="ctr">Local Ads &amp; CTR</option>
                  <option value="cit">Local Authority Citations</option>
                </select>
              </div>
              <div>
                <label htmlFor="wl-fee" className={'mb-1.5 block text-[13.5px] ' + muted}>Your client fee</label>
                <input id="wl-fee" type="number" min={0} step={50} inputMode="numeric" value={fee} onChange={(e) => setFee(Math.max(0, Number(e.target.value) || 0))} className={field + ' tabular-nums'} />
              </div>
              <div>
                <span className={'mb-1.5 block text-[13.5px] ' + muted}>Wholesale fee</span>
                <div className={field + ' flex items-center tabular-nums'}>{money(wholesale)}</div>
              </div>
            </div>
            <div className="rounded-[10px] border border-[#FF7A1A] bg-[#FF7A1A]/10 px-4 py-3.5" aria-live="polite">
              <p className={'text-[13.5px] ' + muted}>Illustrative resale spread</p>
              <p className="mt-1 text-[30px] font-extrabold tabular-nums text-[#FF7A1A]">{money(spread)}{calc.monthly ? ' / month' : ''}</p>
            </div>
            <p className="text-[13.5px] text-[#939DAC]">Before labor, fees, taxes and other costs. Uses the package picked on the card above.</p>
          </div>
        </div>
      </section>

      <ol className={wrap + ' mt-11 flex flex-wrap justify-between gap-6'}>
        {['Choose the service', 'Add the client', 'Pay and send the brief'].map((step, n) => (
          <li key={step} className="flex flex-[1_1_180px] flex-col items-center gap-3">
            <span aria-hidden="true" className="flex h-[38px] w-[38px] items-center justify-center rounded-full border-2 border-[#FF7A1A] font-extrabold">{n + 1}</span>
            <span className="text-lg font-bold">{step}</span>
          </li>
        ))}
      </ol>

      <section className={wrap + ' mt-11'}>
        <div className={card + ' flex flex-wrap items-stretch overflow-hidden'}>
          <img src="/services/wl-consult.webp" alt="Brock Misner: your market, your questions, one focused hour" width={1280} height={720} loading="lazy" className="h-auto w-full min-w-0 flex-[1_1_380px] object-cover" />
          <div className="flex min-w-0 flex-[1_1_320px] flex-col justify-center gap-3 p-[26px]">
            <h2 className="text-[26px] font-extrabold leading-tight">Need a second set of eyes?</h2>
            <p className={'text-base leading-normal ' + muted}>A 60-minute private strategy session with Brock Misner. Live one-to-one, an HD recording, and an action checklist.</p>
            <p><span className="text-[34px] font-extrabold tabular-nums">{money(consultSvc.cents / 100)}</span><span className={'text-[17px] ' + muted}> once</span></p>
            <button type="button" disabled={!data.ready} onClick={() => setOrdering([{ service: consultSvc, option: null }])} className={cta}>Book the consultation</button>
            <p className="text-[13.5px] text-[#939DAC]">{data.bookingUrl ? 'You pick your time on the calendar right after paying.' : 'Give your preferred times when you order; Brock confirms one by email.'}</p>
          </div>
        </div>
      </section>

      {aioOnce && (
        <section className={wrap + ' mt-9'}>
          <details className="border-y border-white/[0.12] px-1 py-[18px]">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-lg font-bold">What is the AI setup option?</summary>
            <p className={'mt-2.5 text-base leading-[1.55] ' + muted}>A one-time, 30-day setup for AI Search Visibility at {money(aioOnce.cents / 100)}, with the same deliverables as a month of the monthly option.</p>
          </details>
        </section>
      )}

      <div id="orders" className={wrap + ' mt-9 scroll-mt-4'}>
        <Orders orders={data.orders} admin={data.admin} safe={safe} bookingUrl={data.bookingUrl ?? ''} onChanged={load} />
      </div>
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
