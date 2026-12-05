'use client';
import { useEffect, useRef, useState } from 'react';
import { goPay } from '@/lib/ga';
import './white-label-services.css';

/**
 * White-Label Services ("Fulfillment" in the header): available services, a resale calculator,
 * the consultation, and every paid order with its status and proof report. An agency picks a
 * client, and the order form opens filled in from the listing and the latest scan. Open to every
 * account. Nothing here appears on scan reports, share links or embeds.
 */

type ServiceType = 'citation_sync' | 'traffic_boost' | 'aio_package' | 'apple_maps' | 'consultation';
type CalculatorService = 'ai' | 'ctr' | 'cit' | 'apple';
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

const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
const ORANGE = '#FF7A1A';
const wrap = 'wl-wrap';
const cta = 'wl-button';
const seg = 'wl-segment';
const segBtn = (on: boolean) => 'wl-segment-button' + (on ? ' is-selected' : '');
const field = 'wl-field';
// The current checkout charges once. "monthly" is the delivered service period.
// Keep these terms together so every purchase surface describes the same offer.
const BILLING = {
  month: { unit: 'for one month', option: 'One-month service', note: 'One payment. No automatic renewal.' },
  project: { unit: 'one-time', option: 'One-time project', note: 'One payment for the complete project.' },
  sprint: { unit: 'once', option: '30-day sprint', note: '30 days of service. No automatic renewal.' },
};
const billing = (monthly: boolean) => monthly ? BILLING.month : BILLING.project;
const availableItems = (items: Item[], services: Service[]) => items.length > 0 && items.every((item) => {
  const current = services.find((service) => service.type === item.service.type);
  return Boolean(current && (!current.options?.length || current.options.some((option) => option.key === item.option?.key)));
});
function resaleExample(service: Service, option: Option | null) {
  if (option && Number.isFinite(option.resaleLow) && option.resaleLow >= 0) return option.resaleLow;
  const listed = /\$\s*([\d,]+(?:\.\d{1,2})?)/.exec(service.resale);
  return listed ? Number(listed[1].replace(/,/g, '')) : service.type === 'apple_maps' ? 197 : (option?.cents ?? service.cents) / 100;
}
function Tick() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={ORANGE} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5l2.5 2.5 4.5-5" />
    </svg>
  );
}

function Arrow({ down = false }: { down?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={down ? 'wl-chevron' : undefined}>{down ? <path d="m6 9 6 6 6-6" /> : <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>}</svg>;
}

/** A shared hierarchy keeps package, price, scope, and next step consistent across services. */
function ServiceCard({ id, img, alt, name, category, line, pick, price, unit, note, points, detailHref, featured, onOrder, disabled }: { id: ServiceType; img: string; alt: string; name: string; category: string; line: string; pick: React.ReactNode; price: string; unit: string; note: string; points: string[]; detailHref: string; featured?: boolean; onOrder: () => void; disabled: boolean }) {
  return (
    <article id={'wl-service-' + id} tabIndex={-1} className={'wl-service-card' + (featured ? ' wl-service-featured' : '')}>
      <div className="wl-service-art"><img src={img} alt={alt} width={1280} height={720} loading="lazy" /></div>
      <div className="wl-service-content">
        <div className="wl-service-heading">
          <p className="wl-eyebrow">{category}</p>
          <h3>{name}</h3>
          <p className="wl-service-description">{line}</p>
        </div>
        <div className="wl-service-picker">{pick}</div>
        <div className="wl-service-price" aria-live="polite" aria-atomic="true">
          <p><strong>{price}</strong><span>{unit}</span></p>
          <p className="wl-billing-note">{note}</p>
        </div>
        <ul className="wl-service-points">
          {points.map((p) => <li key={p}><Tick /><span>{p}</span></li>)}
        </ul>
        <div className="wl-service-actions">
          <button type="button" disabled={disabled} onClick={onOrder} aria-label={`Start an order for ${name}`} className={cta}>Start order <Arrow /></button>
          <a href={detailHref} className="wl-service-detail" aria-label={`${name}: full scope and example`}>Full scope &amp; example <Arrow /></a>
        </div>
      </div>
    </article>
  );
}

export default function WhiteLabelServices() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [paidBookingUrl, setPaidBookingUrl] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<'success' | 'info'>('success');
  const [clientId, setClientId] = useState('');
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [ctxError, setCtxError] = useState('');
  const [loadingCtx, setLoadingCtx] = useState(false);
  const [ordering, setOrdering] = useState<Item[] | null>(null);
  const [tier, setTier] = useState('starter');
  const [calcSvc, setCalcSvc] = useState<CalculatorService>('ctr');
  const [clientFees, setClientFees] = useState<Partial<Record<CalculatorService, number>>>({});
  const [askClient, setAskClient] = useState(false);
  const clientRef = useRef<HTMLSelectElement>(null);
  const requestedServiceRef = useRef<ServiceType | null>(null);
  const queryAppliedRef = useRef(false);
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
      setNoticeTone('info');
      setNotice('Checkout cancelled: nothing was charged.');
      return;
    }
    setNoticeTone('info');
    setNotice('Confirming your order…');
    fetch('/api/services/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: paid }) })
      .then((r) => json<{ client: string; bookingUrl?: string | null }>(r))
      .then((d) => {
        setNoticeTone('success');
        setNotice(`Order received for ${d.client}. Follow its progress and access your white-label report in Your orders.`);
        setPaidBookingUrl(d.bookingUrl ?? null);
        load();
      })
      .catch((e) => { setNotice(''); setConfirmError((e as Error).message); });
  }, []);

  useEffect(() => {
    if (!data || queryAppliedRef.current) return;
    queryAppliedRef.current = true;
    const query = new URLSearchParams(window.location.search);
    const requestedType = query.get('service');
    if (!requestedType) return;
    const selectedService = data.services.find((service) => service.type === requestedType);
    if (!selectedService) {
      setNoticeTone('info');
      setNotice('That service is currently unavailable for new orders. Browse the available services below; your existing orders and reports remain accessible.');
      return;
    }
    requestedServiceRef.current = selectedService.type;
    const selectedOption = selectedService.options?.find((option) => option.key === query.get('option'));
    if (selectedService.type === 'traffic_boost') { setCalcSvc('ctr'); if (selectedOption) setTier(selectedOption.key); }
    if (selectedService.type === 'aio_package') setCalcSvc('ai');
    if (selectedService.type === 'citation_sync') setCalcSvc('cit');
    if (selectedService.type === 'apple_maps') {
      setCalcSvc('apple');
      requestAnimationFrame(() => {
        const target = document.getElementById('wl-service-apple_maps');
        target?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        target?.focus({ preventScroll: true });
        requestedServiceRef.current = null;
      });
    }
  }, [data]);

  useEffect(() => {
    if (!data || !ordering || availableItems(ordering, data.services)) return;
    setOrdering(null);
    setNoticeTone('info');
    setNotice('This service is no longer available for new orders. Please choose an available service below.');
  }, [data, ordering]);

  useEffect(() => {
    setCtx(null);
    setCtxError('');
    if (!clientId) { setLoadingCtx(false); return; }
    setAskClient(false);
    let live = true;
    setLoadingCtx(true);
    fetch('/api/services/context?client=' + encodeURIComponent(clientId), { cache: 'no-store' })
      .then((r) => json<Ctx>(r))
      .then((d) => {
        if (!live) return;
        setCtx(d);
        const requestedService = requestedServiceRef.current;
        if (requestedService) requestAnimationFrame(() => {
          const target = document.getElementById('wl-service-' + requestedService);
          target?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          target?.focus({ preventScroll: true });
          requestedServiceRef.current = null;
        });
      })
      .catch((e) => live && setCtxError((e as Error).message))
      .finally(() => live && setLoadingCtx(false));
    return () => {
      live = false;
    };
  }, [clientId]);

  if (error) return <div className="wl-services"><div className={wrap + ' wl-loading'}><p role="alert" className="wl-notice wl-notice-error">{error}</p></div></div>;
  if (!data) return <div className="wl-services"><div className={wrap + ' wl-loading'} role="status"><span className="wl-eyebrow">Agency services</span><p>Loading your workspace…</p></div></div>;
  const listings = data.clients.filter((c) => c.source === 'listing');
  const scanned = data.clients.filter((c) => c.source === 'scans');
  const svc = (t: ServiceType) => data.services.find((s) => s.type === t);
  const ctrSvc = svc('traffic_boost'), aioSvc = svc('aio_package'), citeSvc = svc('citation_sync'), appleSvc = svc('apple_maps'), consultSvc = svc('consultation');
  const ctr = ctrSvc?.options?.find((o) => o.key === tier) ?? ctrSvc?.options?.[0] ?? null;
  const ctrBase = ctrSvc?.options?.find((o) => o.key === 'starter');
  const ctrOptimized = ctrSvc?.options?.find((o) => o.key === 'optimized');
  const aio = aioSvc?.options?.find((o) => o.key === 'core') ?? aioSvc?.options?.[0] ?? null;
  const cardCount = [ctrSvc, aioSvc, citeSvc, appleSvc].filter(Boolean).length;

  // Apple Maps can start from new business details without a listing or a prior scan.
  const order = (items: Item[]) => {
    if (!availableItems(items, data.services)) {
      setNoticeTone('info');
      setNotice('This service is currently unavailable for new orders. Please choose an available service below.');
      return;
    }
    if (ctx || items.every((item) => item.service.type === 'consultation') || (!clientId && items.length === 1 && items[0].service.type === 'apple_maps')) {
      setAskClient(false);
      return setOrdering(items);
    }
    requestedServiceRef.current = items[0].service.type;
    setAskClient(true);
    clientRef.current?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    clientRef.current?.focus({ preventScroll: true });
  };

  // The calculator: what the agency charges its client against what the picked service costs it.
  const calculatorOptions: { key: CalculatorService; service: Service; option: Option | null }[] = [];
  if (ctrSvc) calculatorOptions.push({ key: 'ctr', service: ctrSvc, option: ctr });
  if (aioSvc) calculatorOptions.push({ key: 'ai', service: aioSvc, option: aio });
  if (citeSvc) calculatorOptions.push({ key: 'cit', service: citeSvc, option: null });
  if (appleSvc) calculatorOptions.push({ key: 'apple', service: appleSvc, option: null });
  const calc = calculatorOptions.find((choice) => choice.key === calcSvc) ?? calculatorOptions[0];
  const wholesale = calc ? (calc.option?.cents ?? calc.service.cents) / 100 : 0;
  const fee = calc ? clientFees[calc.key] ?? resaleExample(calc.service, calc.option) : 0;
  const spread = fee - wholesale;

  return (
    <div className="wl-services">
      <div className={wrap}>
        <header className="wl-page-header">
          <div className="wl-topline">
            <p className="wl-eyebrow"><span className="wl-brand-mark" aria-hidden="true" /> Stakeout / Agency services</p>
            <nav aria-label="On this page" className="wl-page-nav">
              {(cardCount > 0 || consultSvc) && <a href={cardCount ? '#services' : '#wl-service-consultation'}>Services</a>}
              {calc && <a href="#calc">Resale calculator</a>}
              <a href="#orders">Your orders <span>{data.orders.length}</span></a>
            </nav>
          </div>
          <div className="wl-intro">
            <h1>Agency Partner <span>Fulfillment</span></h1>
            <div className="wl-intro-copy">
              <p>Backend local pack visibility execution built for agencies.</p>
              <p>We run real-device search and engagement workflows tied to local demand signals backed by verifiable telemetry and receipts your agency can stand behind.</p>
              <div className="wl-intro-notes"><span><Tick /> White-label deliverables</span><span><Tick /> Your client. Your pricing.</span></div>
            </div>
          </div>
        </header>

        {(notice || confirmError || !data.ready || paidBookingUrl) && (
          <div className="wl-notices">
            {notice && <p role="status" className={'wl-notice' + (noticeTone === 'info' ? ' wl-notice-warm' : '')}>{notice}</p>}
            {confirmError && <p role="alert" className="wl-notice wl-notice-error">We couldn’t confirm this checkout: {confirmError}</p>}
            {paidBookingUrl && (
              <p className="wl-notice wl-notice-warm">Your consultation is paid. <a href={paidBookingUrl} target="_blank" rel="noreferrer">Pick your time on Brock&apos;s calendar <span aria-hidden="true">↗</span></a></p>
            )}
            {!data.ready && <p className="wl-notice wl-notice-warm">Checkout is temporarily unavailable. You can still review packages and prepare your client details.</p>}
          </div>
        )}

        {cardCount > 0 && <section aria-labelledby="client-pick" className={'wl-client-panel' + (askClient ? ' needs-client' : '')}>
          <div className="wl-client-row">
            <div className="wl-client-heading">
              <span className="wl-step-number" aria-hidden="true">01</span>
              <div><label id="client-pick" htmlFor="client">Start with your client</label><p>Choose an existing client to prefill your order brief.</p></div>
            </div>
            <select ref={clientRef} id="client" value={clientId} onChange={(e) => setClientId(e.target.value)} className={field} aria-describedby={askClient && !clientId ? 'wl-client-help' : undefined}>
              <option value="">{appleSvc ? 'Select a client, or add a new Apple Maps business…' : 'Select a client…'}</option>
              {listings.length > 0 && <optgroup label="Google listings">{listings.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
              {scanned.length > 0 && <optgroup label="From your scans (no listing connected)">{scanned.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
            </select>
          </div>
          {appleSvc && <p className="wl-client-message">New business for Apple Maps? Start its order below and enter the details directly. No Google listing or previous scan is needed.</p>}
          {askClient && !clientId && <p id="wl-client-help" role="alert" className="wl-client-message">{data.clients.length ? 'Select a client, then start your service order below.' : 'Run a scan for your client first. Clients appear here from your scans and connected listings.'}</p>}
          {loadingCtx && <p role="status" className="wl-client-message">Loading this client’s listing and latest scan…</p>}
          {ctxError && <div role="alert" className="wl-client-message wl-error-text"><p>{ctxError}</p><p>{appleSvc ? 'Select another client, or clear the selection to enter a new Apple Maps business.' : 'Select another client, or clear your selection and choose the client again to retry.'}</p><button type="button" onClick={() => { setClientId(''); setAskClient(false); requestedServiceRef.current = null; }} className="min-h-[44px] text-left font-semibold underline underline-offset-4">{appleSvc ? 'Clear selection for a new Apple Maps business' : 'Clear client selection'}</button></div>}
          {ctx && <details className="wl-client-details"><summary><span><span className="wl-ready-dot" /> {ctx.client.name} is ready</span><span>View client details <Arrow down /></span></summary><ClientSummary ctx={ctx} /></details>}
        </section>}

        {cardCount > 0 && <section id="services" aria-labelledby="services-title" className="wl-services-section">
          <div className="wl-section-heading">
            <div><p className="wl-eyebrow">Choose your scope</p><h2 id="services-title">{cardCount === 1 && ctrSvc ? 'One focused sprint. Real local reach.' : 'A specialist for your next step.'}</h2></div>
            <p>Wholesale fulfillment.<br />Ready for your agency’s clients.</p>
          </div>
          <div className={'wl-service-grid' + (cardCount === 1 ? ' wl-service-grid-single' : '')}>
            {ctrSvc && <ServiceCard
              id="traffic_boost"
              img="/services/wl-ctr.webp"
              alt="Illustration of a targeted neighborhood and a sponsored local search result"
              category="Local reach"
              name="CTR Visibility Booster"
              line="A 30-day Google Ads sprint focused on your client’s local market."
              pick={ctrOptimized && ctrBase ? <label className="wl-addon-choice"><input type="checkbox" checked={ctr?.key === 'optimized'} onChange={(event) => setTier(event.target.checked ? 'optimized' : 'starter')} /><span><strong>Add AI Search Listing Optimization</strong><span>+{usd(ctrOptimized.cents - ctrBase.cents)} once · Business Profile work for AI Overviews and AI search</span></span></label> : <div className="wl-package-label">30-day sprint</div>}
              price={money((ctr?.cents ?? ctrSvc.cents) / 100)}
              unit={BILLING.sprint.unit}
              note={BILLING.sprint.note}
              points={['Google Ads targeted by location and search intent', 'Ad spend included', 'Performance summary and before-and-after 5G scans']}
              detailHref="/services/google-ads-ctr"
              disabled={!data.ready || loadingCtx}
              onOrder={() => order([{ service: ctrSvc, option: ctr }])}
            />}
            {aioSvc && <ServiceCard
              id="aio_package"
              featured
              img="/services/wl-ai-recommendation.webp"
              alt="Multi-Platform AI Recommendation Sprint: three-turn audit, discovery hub, and follow-up re-test"
              category="AI discovery"
              name={aioSvc.name}
              line="Help Google AI and ChatGPT understand, compare, and recommend your client."
              pick={<div className="wl-package-label wl-sprint-label"><span aria-hidden="true">✓</span><div><strong>Core Entity &amp; Discovery</strong><span>7–10 business-day build after complete intake and access</span></div></div>}
              price={money((aio?.cents ?? aioSvc.cents) / 100)}
              unit="one-time"
              note="One payment. No automatic renewal."
              points={['Google AI + ChatGPT three-turn baseline audit', 'One Discovery & Comparison Hub', 'Consistent business facts + GBP optimization', '30-day post-deploy comparison re-test']}
              detailHref="/services/multi-platform-ai-recommendation-sprint"
              disabled={!data.ready || loadingCtx}
              onOrder={() => order([{ service: aioSvc, option: aio }])}
            />}
            {citeSvc && <ServiceCard
              id="citation_sync"
              img="/services/wl-citations.webp"
              alt="Illustration of business details connected to local and industry directories"
              category="Business authority"
              name="Local Authority Citations"
              line="Create a consistent business footprint across relevant directories."
              pick={<div className="wl-package-label"><span aria-hidden="true">✓</span> One-time citation build</div>}
              price={money(citeSvc.cents / 100)}
              unit={billing(citeSvc.monthly).unit}
              note={billing(citeSvc.monthly).note}
              points={['Existing listings audited first', '100 manual directory listings', 'Business details, photos and descriptions']}
              detailHref="/services/local-authority-citations"
              disabled={!data.ready || loadingCtx}
              onOrder={() => order([{ service: citeSvc, option: null }])}
            />}
            {appleSvc && <ServiceCard
              id="apple_maps"
              img="/services/wl-apple-maps-v2.webp"
              alt="Apple Maps Listing Setup: a smartphone map illustration and $97 one-time price per business location"
              category="Maps discovery"
              name={appleSvc.name}
              line="Add your client’s business location to Apple Maps, with a clear delivery record."
              pick={<div className="wl-package-label"><span aria-hidden="true">✓</span> One business location</div>}
              price={money(appleSvc.cents / 100)}
              unit="one-time / location"
              note="One payment. No automatic renewal."
              points={['Existing Apple Maps listing checked first', 'Business name, address, phone, and category', 'Listing setup and publication follow-through', 'Live Apple Maps link + white-label delivery report']}
              detailHref="/services/apple-maps-listing"
              disabled={!data.ready || loadingCtx || Boolean(clientId && !ctx)}
              onOrder={() => order([{ service: appleSvc, option: null }])}
            />}
          </div>
          <div className="wl-fulfillment-note"><Tick /><p>Review the full scope and confirm your client brief before continuing to checkout. Track delivery and access white-label reports in <a href="#orders">your orders</a>.</p></div>
        </section>}

        {calc && <section id="calc" aria-labelledby="calc-title" className="wl-calculator">
          <div className="wl-calculator-intro"><p className="wl-eyebrow">Your agency. Your margin.</p><h2 id="calc-title">Price it your way.</h2><p>Compare your client fee with the wholesale cost of the package you selected.</p></div>
          <div className="wl-calculator-fields">
            <div><label htmlFor="wl-svc">Service</label><select id="wl-svc" value={calc.key} onChange={(e) => setCalcSvc(e.target.value as CalculatorService)} className={field}>{calculatorOptions.map((choice) => <option key={choice.key} value={choice.key}>{choice.service.name}</option>)}</select></div>
            <div><label htmlFor="wl-fee">Your client fee ($)</label><input id="wl-fee" type="number" min={0} step={1} inputMode="numeric" value={fee} onChange={(e) => setClientFees((current) => ({ ...current, [calc.key]: Math.max(0, Number(e.target.value) || 0) }))} className={field} /></div>
            <div className="wl-calculation" aria-live="polite" aria-atomic="true"><div><span>Wholesale cost</span><strong>{money(wholesale)}</strong></div><div><span>Resale spread</span><strong>{money(spread)}</strong></div></div>
            <p className="wl-fine-print">{calc.key === 'apple' ? `For one Apple Maps location. ${money(resaleExample(calc.service, calc.option))} is an editable example client fee.` : `For the selected ${calc.key === 'ctr' ? '30-day sprint' : calc.key === 'ai' ? 'AI Recommendation Sprint' : 'project'}.`} Set your own client fee. Resale spread is before labor, fees, taxes, and other agency costs.</p>
          </div>
        </section>}

        {consultSvc && <section id="wl-service-consultation" tabIndex={-1} aria-labelledby="consult-title" className="wl-consultation">
          <div className="wl-consultation-art"><img src="/services/wl-consult.webp" alt="Brock Misner: your market, your questions, one focused hour" width={1280} height={720} loading="lazy" /></div>
          <div className="wl-consultation-content">
            <p className="wl-eyebrow">Private strategy session</p><h2 id="consult-title">A second set of eyes.<br />A clear next step.</h2>
            <p>One focused hour with Brock Misner to work through your market, your client, and your questions.</p>
            <ul><li><Tick /> 60 minutes, one-to-one</li><li><Tick /> HD session recording</li><li><Tick /> An action checklist</li></ul>
            <div className="wl-consultation-purchase"><p><strong>{money(consultSvc.cents / 100)}</strong><span>one session</span></p><button type="button" disabled={!data.ready} onClick={() => order([{ service: consultSvc, option: null }])} className={cta}>Book a consultation <Arrow /></button></div>
            <p className="wl-fine-print">{data.bookingUrl ? 'Choose your time on Brock’s calendar after checkout.' : 'Share your preferred times in the order brief. Brock confirms by email.'}</p>
            <a href="/services/consultation" className="wl-consultation-detail">Explore the consultation <Arrow /></a>
          </div>
        </section>}

        {aioSvc && <details className="wl-faq"><summary>When is the AI Recommendation Sprint delivered? <Arrow down /></summary><p>The build takes 7–10 business days after your client brief, assets, and access are complete. A follow-up three-turn check across Google AI and ChatGPT is included 30 days after deployment, with a plain-English readout.</p></details>}
        {!cardCount && !consultSvc && <p className="wl-notice wl-notice-warm">No services are available for new orders right now. Your existing orders and reports are below.</p>}

        <div id="orders" className="wl-orders-section"><Orders orders={data.orders} admin={data.admin} safe={safe} bookingUrl={data.bookingUrl ?? ''} onChanged={load} /></div>
      </div>
      {ordering && availableItems(ordering, data.services) && (ctx || ordering.every((i) => i.service.type === 'consultation') || (!clientId && ordering.length === 1 && ordering[0].service.type === 'apple_maps')) && <OrderForm items={ordering} ctx={ctx} safe={safe} bookingUrl={data.bookingUrl ?? ''} onClose={() => setOrdering(null)} />}
    </div>
  );
}

function ClientSummary({ ctx }: { ctx: Ctx }) {
  const l = ctx.listing;
  const s = ctx.scan;
  return (
    <div className="wl-client-summary">
      <div className="wl-client-summary-panel">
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
      <div className="wl-client-summary-panel">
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

const input = 'wl-field wl-intake-input';
const area = 'wl-field wl-intake-input wl-textarea';

/** The order form, filled in from the listing and the latest scan, then on to Stripe. */
function OrderForm({ items, ctx, safe, bookingUrl, onClose }: { items: Item[]; ctx: Ctx | null; safe: boolean; bookingUrl: string; onClose: () => void }) {
  const l = ctx?.listing ?? null;
  const has = (t: ServiceType) => items.some((i) => i.service.type === t);
  const citation = has('citation_sync'), traffic = has('traffic_boost'), aioPkg = has('aio_package'), appleMaps = has('apple_maps'), consult = has('consultation');
  const onlyConsult = items.length === 1 && consult;
  const termOf = (i: Item) => ({ cents: i.option?.cents ?? i.service.cents, monthly: i.option ? i.option.monthly : i.service.monthly, name: i.service.name + (i.option ? ' · ' + i.option.name : '') });
  const total = items.reduce((n, i) => n + termOf(i).cents, 0);
  const priceLabel = usd(total) + (items.length > 1 ? ' total' : onlyConsult ? ' · one session' : ' · ' + (appleMaps ? 'once / one location' : traffic ? BILLING.sprint.unit : billing(termOf(items[0]).monthly).unit));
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
    existingAppleUrl: '',
    dispatchPhone: '',
    priorityMarkets: (ctx?.scan?.weakZipCodes ?? []).slice(0, 10).join(', '),
    priorityServices: '',
    moneyPages: '',
    gbpUrl: l?.mapsUrl ?? (ctx?.client.placeId ? 'https://www.google.com/maps/place/?q=place_id:' + ctx.client.placeId : ''),
    profileLinks: '',
    accessNotes: '',
    dispatchModel: '',
    pricingRules: '',
    responseCapacity: '',
    offers: '',
    differentiators: '',
    exclusions: '',
    assetFolder: '',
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
  const formRef = useRef<HTMLFormElement>(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  useEffect(() => { closeRef.current = onClose; busyRef.current = busy; }, [onClose, busy]);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    formRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(formRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]') ?? []).filter((element) => element.getClientRects().length > 0);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !formRef.current?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !formRef.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', handleKey); previousFocus?.focus({ preventScroll: true }); };
  }, []);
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
          : t === 'apple_maps'
            ? { business: f.business, address: f.address, phone: f.phone, category: f.category, website: f.website, hours: f.hours, existingAppleUrl: f.existingAppleUrl, notes: f.notes }
            : t === 'aio_package'
              ? { business: f.business, keywords: f.keywords, website: f.website, notes: f.notes, phone: f.phone, dispatchPhone: f.dispatchPhone, address: f.address, priorityMarkets: f.priorityMarkets, priorityServices: f.priorityServices, moneyPages: f.moneyPages, gbpUrl: f.gbpUrl, profileLinks: f.profileLinks, accessNotes: f.accessNotes, hours: f.hours, dispatchModel: f.dispatchModel, pricingRules: f.pricingRules, responseCapacity: f.responseCapacity, offers: f.offers, differentiators: f.differentiators, exclusions: f.exclusions, assetFolder: f.assetFolder }
              : t === 'consultation'
                ? { business: f.business, times: f.times, notes: f.notes }
                : { business: f.business, zips: f.zips, keywords: f.keywords, destination: f.destination, url: f.url };
      const d = await json<{ url: string }>(await fetch('/api/services', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client: ctx?.client.id ?? (items.length === 1 && appleMaps ? 'manual:apple_maps' : undefined), items: items.map((i) => ({ service: i.service.type, option: i.option?.key, intake: intakeFor(i.service.type) })) }) }));
      goPay(d.url, 'whitelabel');
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="wl-overlay">
      <div className="wl-drawer">
        <form ref={formRef} onSubmit={submit} onInvalidCapture={(event) => { const section = (event.target as HTMLElement).closest('details'); if (section) section.open = true; }} role="dialog" aria-modal="true" aria-labelledby="wl-order-title" aria-busy={busy} className="wl-order-form">
          <div className="wl-drawer-heading">
            <div>
              <span className="wl-eyebrow">Your white-label order</span>
              <h2 id="wl-order-title">{title}</h2>
            </div>
            <button type="button" onClick={onClose} disabled={busy} className="wl-close" aria-label="Close order brief">Close <span aria-hidden="true">×</span></button>
          </div>
          <div className="wl-order-summary">
            <div className="wl-order-total">
              <span>Order total</span>
              <strong>{safe ? 'Agency Wholesale Account' : priceLabel}</strong>
            </div>
            {ctx && !onlyConsult && <div className="flex items-center justify-between text-xs"><span className="text-slate-400">Client</span><span>{ctx.client.name}</span></div>}
            {items.map((i) => (
              <div key={i.service.type} className="wl-order-scope">
                <div className="flex items-start justify-between gap-3 text-sm font-semibold">
                  <span>{termOf(i).name}</span>
                  {!safe && items.length > 1 && <span className="shrink-0 tabular-nums">{usd(termOf(i).cents)}{termOf(i).monthly ? ' · one month' : ''}</span>}
                </div>
                {i.service.sla && <div className="wl-fine-print">{i.service.type === 'consultation' && bookingUrl ? 'Choose your time on the calendar after checkout.' : i.service.sla}</div>}
                <ul className="space-y-1">
                  {(i.option?.deliverables ?? i.service.deliverables ?? []).map((d) => <li key={d} className="flex items-start gap-2 text-sm"><Tick /><span>{d}</span></li>)}
                </ul>
              </div>
            ))}
          </div>
          <p className="wl-order-terms">One payment covers the scope shown above. No automatic renewal.</p>
          <div className="wl-brief-heading"><h3>Client brief</h3><p>{appleMaps ? 'Enter the facts for one business location. We check for an existing Apple Maps listing before setup and confirm timing after reviewing your brief.' : aioPkg ? 'Add the details you have now. We confirm any missing facts, assets, and access before the 7–10 business-day build begins.' : 'Review the details below so we can prepare your order.'}</p></div>
          {!aioPkg && !appleMaps && <label className="block text-sm"><span className="font-semibold">{onlyConsult ? 'Client or agency this is about (optional)' : 'Business name'}</span><input required={!onlyConsult} value={f.business} onChange={set('business')} className={input} /></label>}
          {appleMaps && (
            <fieldset className="wl-intake-section">
              <legend>Apple Maps business details</legend>
              <p className="wl-intake-help">{ctx ? 'Review the facts prefilled from your selected client.' : 'A new business can start here. No Google listing or previous scan is needed.'} Fields marked * are required.</p>
              <label><span className="font-semibold">Business name *</span><input required minLength={2} maxLength={300} autoComplete="organization" value={f.business} onChange={set('business')} className={input} /></label>
              <label><span className="font-semibold">Full business address *</span><textarea required rows={2} minLength={5} maxLength={400} autoComplete="street-address" value={f.address} onChange={set('address')} placeholder="Street, suite, city, state / region, postal code, and country" className={area} /></label>
              <div className="wl-intake-pair">
                <label><span className="font-semibold">Business phone *</span><input required type="tel" maxLength={60} autoComplete="tel" value={f.phone} onChange={set('phone')} className={input} /></label>
                <label><span className="font-semibold">Primary business category *</span><input required minLength={2} maxLength={120} value={f.category} onChange={set('category')} placeholder="Plumber, law firm, restaurant…" className={input} /></label>
              </div>
              <label><span className="font-semibold">Website (optional)</span><input type="url" maxLength={2000} value={f.website} onChange={set('website')} placeholder="https://" className={input} /></label>
              <label><span className="font-semibold">Business hours (optional)</span><textarea rows={2} maxLength={600} value={f.hours} onChange={set('hours')} placeholder="Mon–Fri 9 AM–5 PM; Sat–Sun closed" className={area} /></label>
              <label><span className="font-semibold">Existing Apple Maps listing URL (optional)</span><input type="url" maxLength={2000} value={f.existingAppleUrl} onChange={set('existingAppleUrl')} placeholder="https://maps.apple.com/…" className={input} /><span className="wl-field-help">If the business is already on Apple Maps, share its link so we can review the existing listing.</span></label>
              <label><span className="font-semibold">Fulfillment notes (optional)</span><textarea rows={3} maxLength={1500} value={f.notes} onChange={set('notes')} placeholder="Old business details, suite or entrance information, or anything else we should know" className={area} /></label>
            </fieldset>
          )}
          {consult && (
            <>
              {!bookingUrl && (
                <label className="block text-sm">
                  <span className="font-semibold">Consultation: times that suit you</span> <span className="text-slate-400">(two or three, with your time zone)</span>
                  <textarea required rows={3} value={f.times} onChange={set('times')} placeholder="Tuesday at 2:00 PM ET, or Thursday at 11:30 AM ET" className={area} />
                </label>
              )}
              {bookingUrl && <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">Consultation: you pick your time on Brock&apos;s calendar right after you pay.</p>}
            </>
          )}
          {traffic && !aioPkg && (
            <label className="block text-sm">
              <span className="font-semibold">Keywords people search</span>
              <textarea required rows={2} value={f.keywords} onChange={set('keywords')} placeholder="emergency plumber near me, water heater repair" className={area} />
            </label>
          )}
          {aioPkg && (
            <div className="wl-ai-intake">
              <fieldset className="wl-intake-section">
                <legend><span>A</span> Business identity &amp; target market</legend>
                <p className="wl-intake-help">Confirm the facts that should stay consistent across the website and business profiles. Fields marked * are required to continue.</p>
                <label><span className="font-semibold">Exact business / brand name *</span><input required maxLength={300} value={f.business} onChange={set('business')} className={input} /><span className="wl-field-help">Use the name on Google Business Profile.</span></label>
                <label><span className="font-semibold">Priority buyer keywords / first questions *</span><textarea required rows={2} value={f.keywords} onChange={set('keywords')} placeholder="emergency plumber near me, water heater replacement" className={area} /><span className="wl-field-help">Up to 25 keywords or prompts, separated by commas or new lines. These set the starting point for the Google AI and ChatGPT audit.</span></label>
                <div className="wl-intake-pair">
                  <label><span className="font-semibold">Primary phone</span><input type="tel" maxLength={60} value={f.phone} onChange={set('phone')} className={input} /></label>
                  <label><span className="font-semibold">After-hours / dispatch phone</span><input type="tel" maxLength={60} value={f.dispatchPhone} onChange={set('dispatchPhone')} className={input} /></label>
                </div>
                <label><span className="font-semibold">Primary street address</span><input maxLength={400} value={f.address} onChange={set('address')} className={input} /></label>
                <label><span className="font-semibold">Priority ZIP codes / cities</span><textarea rows={2} value={f.priorityMarkets} onChange={set('priorityMarkets')} placeholder="Your top 5–10 ZIP codes or cities" className={area} /><span className="wl-field-help">Review any ZIP codes prefilled from the latest scan.</span></label>
                <label><span className="font-semibold">Website</span><input type="url" maxLength={2000} value={f.website} onChange={set('website')} placeholder="https://" className={input} /></label>
                <label><span className="font-semibold">Your 1–2 highest-value services</span><textarea rows={2} maxLength={1200} value={f.priorityServices} onChange={set('priorityServices')} placeholder="Which services or case types should the hub focus on?" className={area} /></label>
                <label><span className="font-semibold">Priority service page URLs</span><textarea rows={2} value={f.moneyPages} onChange={set('moneyPages')} placeholder="Up to 10 full URLs, one per line" className={area} /></label>
                <label><span className="font-semibold">Google Business Profile / Maps URL</span><input type="url" maxLength={2000} value={f.gbpUrl} onChange={set('gbpUrl')} placeholder="https://" className={input} /></label>
                <label><span className="font-semibold">Key directory / profile URLs</span><textarea rows={2} value={f.profileLinks} onChange={set('profileLinks')} placeholder="Yelp, Apple Business Connect, Avvo, BBB… up to 20 URLs, one per line" className={area} /></label>
                <label><span className="font-semibold">Website and profile access notes</span><textarea rows={2} maxLength={1200} value={f.accessNotes} onChange={set('accessNotes')} placeholder="Who can grant access or approve changes?" className={area} /><span className="wl-field-help">Tell us how to coordinate access. Do not enter passwords or sign-in codes.</span></label>
              </fieldset>
              <details className="wl-intake-section wl-intake-disclosure">
                <summary><span><span className="wl-intake-letter">B</span> Facts buyers need to decide</span><Arrow down /></summary>
                <div className="wl-intake-disclosure-body">
                  <p className="wl-intake-help">Use the real operating rules your team can honor. You can confirm missing details after purchase.</p>
                  <label><span className="font-semibold">Business hours</span><textarea rows={2} maxLength={600} value={f.hours} onChange={set('hours')} className={area} /></label>
                  <label><span className="font-semibold">After-hours / dispatch model</span><textarea rows={2} maxLength={1000} value={f.dispatchModel} onChange={set('dispatchModel')} placeholder="Live staff 24/7, answering service, callback next business day…" className={area} /></label>
                  <label><span className="font-semibold">Pricing and fee rules</span><textarea rows={3} maxLength={2000} value={f.pricingRules} onChange={set('pricingRules')} placeholder="Estimates, diagnostic fees, upfront quotes, contingency fees, and emergency or after-hours policies" className={area} /></label>
                  <label><span className="font-semibold">Response time and capacity</span><textarea rows={3} maxLength={1500} value={f.responseCapacity} onChange={set('responseCapacity')} placeholder="Realistic arrival / callback window, parts carried, or who handles the work" className={area} /></label>
                  <label><span className="font-semibold">Current offers / promotions</span><textarea rows={2} maxLength={1500} value={f.offers} onChange={set('offers')} placeholder="Include the offer terms and end date, if applicable" className={area} /></label>
                  <label><span className="font-semibold">Top three reasons clients choose you</span><textarea rows={3} maxLength={1500} value={f.differentiators} onChange={set('differentiators')} placeholder="Specific experience, credentials, direct access, service standards, or warranties" className={area} /></label>
                  <label><span className="font-semibold">Work or areas you do not cover</span><textarea rows={2} maxLength={1500} value={f.exclusions} onChange={set('exclusions')} placeholder="Excluded services, case types, or geographic areas" className={area} /></label>
                </div>
              </details>
              <details className="wl-intake-section wl-intake-disclosure">
                <summary><span><span className="wl-intake-letter">C</span> Photos &amp; supporting proof</span><Arrow down /></summary>
                <div className="wl-intake-disclosure-body">
                  <p className="wl-intake-help">Provide one high-resolution cover image, 5–10 authentic work or office photos, and any case studies, press mentions, or standout reviews.</p>
                  <label><span className="font-semibold">Shared asset folder URL</span><input type="url" maxLength={2000} value={f.assetFolder} onChange={set('assetFolder')} placeholder="Google Drive, Dropbox, or another shared folder" className={input} /><span className="wl-field-help">Make the folder accessible to the fulfillment team when access is coordinated.</span></label>
                  <label><span className="font-semibold">Additional fulfillment notes</span><textarea rows={3} maxLength={1500} value={f.notes} onChange={set('notes')} placeholder="Anything else the team should know about the client or supplied assets" className={area} /></label>
                </div>
              </details>
            </div>
          )}
          {consult && !aioPkg && (
            <label className="block text-sm">
              <span className="font-semibold">What you want to work through</span> <span className="text-slate-400">(optional)</span>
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
                <div role="group" aria-label="Ad destination" className={seg + ' mt-2'}>
                  <button type="button" aria-pressed={f.destination === 'gbp'} onClick={() => pickDestination('gbp')} className={segBtn(f.destination === 'gbp')}>Promoted GBP pin</button>
                  <button type="button" aria-pressed={f.destination === 'landing'} onClick={() => pickDestination('landing')} className={segBtn(f.destination === 'landing')}>Local landing page</button>
                </div>
              </fieldset>
              <label className="block text-sm">
                <span className="font-semibold">{f.destination === 'gbp' ? 'Google listing link (Maps)' : 'Landing page address'}</span>
                <input required value={f.url} onChange={set('url')} placeholder="https://" className={input} />
              </label>
            </>
          )}
          {problem && <p role="alert" className="wl-notice wl-notice-error">{problem}</p>}
          <div className="wl-checkout-footer">
            <button type="submit" disabled={busy} className={cta}>
              {busy ? 'Opening secure checkout…' : `Continue to checkout${safe ? '' : ` · ${usd(total)}`}`} {!busy && <Arrow />}
            </button>
            <p>Review and pay securely on Stripe in the next step.</p>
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
    { id: 'progress', label: `Other (${orders.length - live})` },
  ];
  return (
    <section aria-labelledby="orders-title" className="wl-order-workspace">
      <div className="wl-orders-heading">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 id="orders-title">Your orders</h2>
            <span className="wl-orders-count">{orders.length}</span>
          </div>
          <p>Track fulfillment and access your white-label reports.</p>
        </div>
        <div className="wl-order-filters">
          <div role="group" aria-label="Filter orders" className="wl-order-tabs">
            {tabs.map((t) => (
              <button key={t.id} type="button" aria-pressed={filter === t.id} onClick={() => setFilter(t.id)}>{t.label}</button>
            ))}
          </div>
          <input type="search" aria-label="Filter client or product" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a client or service…" className={field + ' wl-order-search'} />
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="wl-empty-orders"><strong>{orders.length ? 'No matching orders' : 'Your first order starts here.'}</strong><p>{orders.length ? 'Try another client name, service, or status.' : 'Choose a service and client. Your order progress will appear here.'}</p>{!orders.length && <a href="#services">Explore services <Arrow /></a>}</div>
      ) : (
        <div className="wl-order-table">
          <table>
            <thead className="text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-3 pr-3 font-semibold">Ordered</th>
                <th className="py-3 pr-3 font-semibold">Client</th>
                <th className="py-3 pr-3 font-semibold">Product</th>
                <th className="py-3 pr-3 font-semibold">Status</th>
                {!safe && <th className="py-3 pr-3 font-semibold">Amount paid</th>}
                <th className="py-3 font-semibold">White-label report</th>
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
      <a href={m[2]} target="_blank" rel="noreferrer noopener" className="wl-order-link underline">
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
            <summary className="wl-order-link cursor-pointer">Order brief</summary>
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
      {!safe && <td className="py-3 pr-3 whitespace-nowrap">{usd(o.cents)}</td>}
      <td className="py-3">
        {admin ? (
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={`Proof report link for ${o.client}`} aria-describedby={o.service === 'apple_maps' ? `apple-proof-${o.id}` : undefined} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https:// link to the report" className="min-h-[36px] w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs" />
            {o.deliverableUrl && <a href={o.deliverableUrl} target="_blank" rel="noreferrer" className="wl-order-link text-xs font-semibold hover:underline">Open</a>}
            <button type="button" onClick={save} disabled={!changed || busy} className="wl-order-save min-h-[36px] rounded-lg px-3 text-xs font-bold disabled:bg-slate-800 disabled:text-slate-500">{busy ? 'Saving…' : 'Save'}</button>
            {o.service === 'apple_maps' && <p id={`apple-proof-${o.id}`} className="w-full text-xs text-slate-400">Before marking this order Live or Completed, add a white-label delivery report that includes the public live Apple Maps URL.</p>}
            {problem && <span role="alert" className="block w-full text-xs text-rose-300">{problem}</span>}
          </div>
        ) : o.deliverableUrl ? (
          <a href={o.deliverableUrl} target="_blank" rel="noreferrer" className="wl-order-link font-semibold hover:underline">View report <span aria-hidden="true">↗</span></a>
        ) : o.service === 'consultation' && bookingUrl && o.status !== 'completed' ? (
          <a href={bookingUrl} target="_blank" rel="noreferrer" className="font-semibold text-amber-300 hover:underline">Pick your time</a>
        ) : (
          <span className="text-slate-500">Not ready yet</span>
        )}
      </td>
    </tr>
  );
}
