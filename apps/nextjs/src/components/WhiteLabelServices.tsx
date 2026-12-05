'use client';
import { useEffect, useRef, useState } from 'react';
import { goPay } from '@/lib/ga';
import './white-label-services.css';

/**
 * Agency Partner Fulfillment: available services, a resale calculator,
 * the consultation, and every paid order with its status and proof report. An agency picks a
 * client, and the order form opens filled in from the listing and the latest scan. Open to every
 * account. Nothing here appears on scan reports, share links or embeds.
 */

type ServiceType = 'citation_sync' | 'traffic_boost' | 'aio_package' | 'apple_maps' | 'consultation';
type CalculatorService = 'local_pack' | 'full_stack' | 'cit' | 'apple';
type BillingMode = 'one_time' | 'monthly';
type Option = { key: string; name: string; cents: number; recurringCents?: number; monthly: boolean; resaleLow: number; resaleHigh: number; badge?: string; summary?: string; deliverables: string[] };
type Item = { service: Service; option: Option | null; billing?: BillingMode };
type Service = { type: ServiceType; name: string; cents: number; monthly: boolean; resale: string; blurb?: string; includes?: { title: string; note: string }[]; options?: Option[]; deliverables?: string[]; sla?: string };
type Client = { id: string; name: string; profile: string | null; location: string | null; placeId: string | null; source: 'listing' | 'scans' };
type Photo = { url: string; thumb: string };
type Listing = { name: string; address: string; phone: string; website: string; category: string; hours: string; description: string; logo: string | null; photos: Photo[]; mapsUrl: string | null };
type Scan = { id: string; keyword: string; gridSize: number; at: string; outerPins: number; weakOuterPinsCount: number; weakZipCodes: string[]; trackedKeywords: string[]; aioCitedDomains: string[] };
type Ctx = { client: Client; listing: Listing | null; listingProblem: string | null; scan: Scan | null };
type Order = { id: string; createdAt: string; client: string; service: string; serviceName: string; status: string; cents: number; monthly: boolean; billing?: BillingMode | 'unknown'; subscriptionStatus?: string | null; cancelAtPeriodEnd?: boolean; currentPeriodEnd?: string | null; canManageBilling?: boolean; deliverableUrl: string | null; buyer: string | null; intake: string[] | null };
type Data = { ready: boolean; services: Service[]; clients: Client[]; orders: Order[]; admin: boolean; bookingUrl?: string; canManageBilling?: boolean };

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
const OWNER_MONTHLY_NOTE = 'Only the account owner can start monthly auto-renewal. You can still choose a one-month purchase.';
// "monthly" describes the delivery period; the explicit billing choice controls renewal.
const BILLING = {
  month: { unit: 'for one month', option: 'One-month service', note: 'One payment. No automatic renewal.' },
  project: { unit: 'one-time', option: 'One-time project', note: 'One payment for the complete project.' },
};
const billing = (monthly: boolean) => monthly ? BILLING.month : BILLING.project;
const availableItems = (items: Item[], services: Service[]) => items.length > 0 && items.every((item) => {
  const current = services.find((service) => service.type === item.service.type);
  if (!current) return false;
  const option = current.options?.find((choice) => choice.key === item.option?.key);
  if (current.options?.length && !option) return false;
  return item.billing !== 'monthly' || Boolean(option?.recurringCents && option.recurringCents > 0);
});
const optionCents = (option: Option, mode: BillingMode) => mode === 'monthly' && option.recurringCents ? option.recurringCents : option.cents;
function resaleExample(service: Service, option: Option | null, mode: BillingMode = 'one_time') {
  if (option && Number.isFinite(option.resaleLow) && option.resaleLow > 0) return option.resaleLow;
  const listed = /\$\s*([\d,]+(?:\.\d{1,2})?)/.exec(service.resale);
  return listed ? Number(listed[1].replace(/,/g, '')) : service.type === 'apple_maps' ? 197 : (option ? optionCents(option, mode) : service.cents) / 100;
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
function ServiceCard({ id, img, alt, art, name, category, line, pick, price, unit, note, points, detailHref, featured, onOrder, disabled }: { id: ServiceType; img?: string; alt?: string; art?: React.ReactNode; name: string; category: string; line: string; pick: React.ReactNode; price: string; unit: string; note: string; points: string[]; detailHref: string; featured?: boolean; onOrder: () => void; disabled: boolean }) {
  return (
    <article id={'wl-service-' + id} tabIndex={-1} className={'wl-service-card' + (featured ? ' wl-service-featured' : '')}>
      <div className="wl-service-art">{art ?? (img ? <img src={img} alt={alt ?? ''} width={1280} height={720} loading="lazy" /> : null)}</div>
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

/** Workflow illustrations describe the service; they do not simulate client results. */
function PartnerWorkflowArt({ fullStack = false }: { fullStack?: boolean }) {
  return (
    <div className={'wl-workflow-art' + (fullStack ? ' wl-workflow-art-full' : '')}>
      <div className="wl-workflow-top"><span>{fullStack ? 'Answer engine coverage' : 'Local execution'}</span><strong>{fullStack ? '02' : '01'}</strong></div>
      {fullStack ? (
        <>
          <div className="wl-engine-list" aria-label="Platforms covered">{['Google', 'ChatGPT', 'Claude', 'Perplexity', 'Gemini'].map((engine) => <span key={engine}>{engine}</span>)}</div>
          <ol className="wl-turn-path"><li><span>Turn 1</span><strong>Discover</strong></li><li><span>Turn 2</span><strong>Compare</strong></li><li><span>Turn 3</span><strong>Decide</strong></li></ol>
          <p className="wl-workflow-caption"><span className="wl-ready-dot" aria-hidden="true" /> Managed visibility work. Documented evidence.</p>
        </>
      ) : (
        <>
          <div className="wl-local-workflow">
            <div className="wl-demand-grid" aria-hidden="true">{Array.from({ length: 25 }, (_, i) => <span key={i} className={i === 12 ? 'is-location' : [6, 8, 16, 18].includes(i) ? 'is-nearby' : undefined}>{i === 12 ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></svg> : null}</span>)}</div>
            <ol className="wl-local-steps"><li><span>01</span><strong>Local demand</strong></li><li><span>02</span><strong>Real devices</strong></li><li><span>03</span><strong>Telemetry receipts</strong></li></ol>
          </div>
          <p className="wl-workflow-caption"><span className="wl-ready-dot" aria-hidden="true" /> From local intent to a clear delivery record.</p>
        </>
      )}
    </div>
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
  const [billingMode, setBillingMode] = useState<BillingMode>('one_time');
  const [calcSvc, setCalcSvc] = useState<CalculatorService>('local_pack');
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
      const cancelledOrder = q.get('service_cancel');
      if (cancelledOrder) {
        setNotice('Closing your canceled checkout…');
        fetch('/api/services/orders/' + encodeURIComponent(cancelledOrder) + '/billing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel_checkout' }) })
          .then((r) => json<{ ok: boolean }>(r))
          .then(() => { setNotice('Checkout canceled. You can choose another plan or billing option.'); load(); })
          .catch((error) => { setNotice(`We couldn’t reset this checkout for a different plan: ${(error as Error).message}`); load(); });
      } else setNotice('Checkout canceled: nothing was charged.');
      return;
    }
    setNoticeTone('info');
    setNotice('Confirming your order…');
    fetch('/api/services/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: paid }) })
      .then((r) => json<{ client: string; bookingUrl?: string | null }>(r))
      .then((d) => {
        setNoticeTone('success');
        setNotice(`Order received for ${d.client}. Follow its progress and access your delivery report in Your orders.`);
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
    if (query.get('option') && !selectedOption) {
      setNoticeTone('info');
      setNotice('That package has changed. Review the current fulfillment plans below before starting a new order.');
      return;
    }
    if (selectedService.type === 'traffic_boost') setCalcSvc('local_pack');
    if (selectedService.type === 'aio_package') setCalcSvc('full_stack');
    if ((selectedService.type === 'traffic_boost' || selectedService.type === 'aio_package') && query.get('billing') === 'monthly') {
      if (data.canManageBilling === false) { setNoticeTone('info'); setNotice(OWNER_MONTHLY_NOTE); }
      else setBillingMode('monthly');
    }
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
    if (!data || !ordering) return;
    const ownerRequired = data.canManageBilling === false && ordering.some((item) => item.billing === 'monthly');
    if (!ownerRequired && availableItems(ordering, data.services)) return;
    setOrdering(null);
    setNoticeTone('info');
    setNotice(ownerRequired ? OWNER_MONTHLY_NOTE : 'This service is no longer available for new orders. Please choose an available service below.');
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
  const localPackSvc = svc('traffic_boost'), fullStackSvc = svc('aio_package'), citeSvc = svc('citation_sync'), appleSvc = svc('apple_maps'), consultSvc = svc('consultation');
  const localPack = localPackSvc?.options?.find((option) => option.key === 'local_pack') ?? null;
  const fullStack = fullStackSvc?.options?.find((option) => option.key === 'full_stack') ?? null;
  const cardCount = [localPack && localPackSvc, fullStack && fullStackSvc, citeSvc, appleSvc].filter(Boolean).length;
  const partnerOptions = [localPack, fullStack].filter((option): option is Option => Boolean(option));
  const monthlyAvailable = partnerOptions.length > 0 && partnerOptions.every((option) => typeof option.recurringCents === 'number' && option.recurringCents > 0);
  const canStartMonthly = data.canManageBilling !== false;
  const selectedBilling: BillingMode = monthlyAvailable && canStartMonthly ? billingMode : 'one_time';
  const planBillingNote = (option: Option) => selectedBilling === 'monthly' ? `Save ${usd(option.cents - optionCents(option, selectedBilling))} versus a one-month purchase. Renews monthly until canceled.` : BILLING.month.note;

  // Apple Maps can start from new business details without a listing or a prior scan.
  const order = (items: Item[]) => {
    if (!canStartMonthly && items.some((item) => item.billing === 'monthly')) {
      setBillingMode('one_time');
      setNoticeTone('info');
      setNotice(OWNER_MONTHLY_NOTE);
      return;
    }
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
  if (localPackSvc && localPack) calculatorOptions.push({ key: 'local_pack', service: localPackSvc, option: localPack });
  if (fullStackSvc && fullStack) calculatorOptions.push({ key: 'full_stack', service: fullStackSvc, option: fullStack });
  if (citeSvc) calculatorOptions.push({ key: 'cit', service: citeSvc, option: null });
  if (appleSvc) calculatorOptions.push({ key: 'apple', service: appleSvc, option: null });
  const calc = calculatorOptions.find((choice) => choice.key === calcSvc) ?? calculatorOptions[0];
  const calcIsPartner = calc?.key === 'local_pack' || calc?.key === 'full_stack';
  const wholesale = calc ? (calc.option ? optionCents(calc.option, calcIsPartner ? selectedBilling : 'one_time') : calc.service.cents) / 100 : 0;
  const fee = calc ? clientFees[calc.key] ?? resaleExample(calc.service, calc.option, calcIsPartner ? selectedBilling : 'one_time') : 0;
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
              <p>Backend Local Pack &amp; AI Search Execution Built for Agencies.</p>
              <p>Deploy real-device local demand signals, Google AI Overview visibility, and multi-turn answer engine visibility for your clients—backed by verifiable telemetry receipts your agency can present as its own.</p>
              <div className="wl-intro-notes"><span><Tick /> Agency-ready evidence</span><span><Tick /> Your client. Your pricing.</span></div>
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
            <div><p className="wl-eyebrow">Choose your fulfillment plan</p><h2 id="services-title">The right scope. The receipts to back it.</h2></div>
            <p>Execution for your clients.<br />Evidence for your agency.</p>
          </div>
          {partnerOptions.length > 0 && <fieldset className="wl-billing-choice"><legend>Choose how you pay</legend><div role="group" aria-label="Fulfillment billing"><button type="button" aria-pressed={selectedBilling === 'one_time'} onClick={() => setBillingMode('one_time')} className={selectedBilling === 'one_time' ? 'is-selected' : ''}><strong>One-month purchase</strong><span>No automatic renewal</span></button>{monthlyAvailable && <button type="button" disabled={!canStartMonthly} aria-describedby={!canStartMonthly ? 'wl-monthly-owner-note' : undefined} aria-pressed={selectedBilling === 'monthly'} onClick={() => setBillingMode('monthly')} className={selectedBilling === 'monthly' ? 'is-selected' : ''} style={!canStartMonthly ? { opacity: .55, cursor: 'not-allowed' } : undefined}><strong>Monthly auto-renew</strong><span>Discounted monthly rate</span></button>}</div><p>{selectedBilling === 'monthly' ? 'Renews each month until canceled. Manage billing or cancel from Your orders.' : 'Pay once for one month of fulfillment at one business location.'}</p>{monthlyAvailable && !canStartMonthly && <p id="wl-monthly-owner-note">{OWNER_MONTHLY_NOTE}</p>}</fieldset>}
          <div className={'wl-service-grid wl-partner-grid' + (cardCount === 1 ? ' wl-service-grid-single' : '')}>
            {localPackSvc && localPack && <ServiceCard
              id="traffic_boost"
              art={<PartnerWorkflowArt />}
              category="Tier 1 · Local demand"
              name="Local Pack Demand Engine"
              line="Managed local search and engagement execution, with a clear record of the work performed."
              pick={<div className="wl-package-label wl-sprint-label"><span aria-hidden="true">✓</span><div><strong>One business location</strong><span>Monthly grid + telemetry summary</span></div></div>}
              price={money(optionCents(localPack, selectedBilling) / 100)}
              unit={selectedBilling === 'monthly' ? 'per location / month' : 'per location · one month'}
              note={planBillingNote(localPack)}
              points={['Real-device search and engagement workflows', 'Local demand, keyword, and service-area targeting', 'Monthly grid measurements and telemetry summary', 'Delivery receipts your agency can present as its own']}
              detailHref="/services/local-pack-demand-engine"
              disabled={!data.ready || loadingCtx}
              onOrder={() => order([{ service: localPackSvc, option: localPack, billing: selectedBilling }])}
            />}
            {fullStackSvc && fullStack && <ServiceCard
              id="aio_package"
              featured
              art={<PartnerWorkflowArt fullStack />}
              category="Tier 2 · Includes everything in Tier 1"
              name="Full-Stack AI & Multi-Turn Visibility"
              line="Add Google AI Overview and multi-turn answer engine visibility work to your local execution."
              pick={<div className="wl-package-label wl-sprint-label"><span aria-hidden="true">✓</span><div><strong>One business location · full coverage</strong><span>Device receipts + citation snapshots every two weeks</span></div></div>}
              price={money(optionCents(fullStack, selectedBilling) / 100)}
              unit={selectedBilling === 'monthly' ? 'per location / month' : 'per location · one month'}
              note={planBillingNote(fullStack)}
              points={['Everything in Local Pack Demand Engine', 'Google AI Overview visibility work', 'Turn 1–3 coverage across Google, ChatGPT, Claude, Perplexity, and Gemini', 'Device receipts and citation snapshots every two weeks', 'Executive proof deck for your client conversations']}
              detailHref="/services/full-stack-ai-visibility"
              disabled={!data.ready || loadingCtx}
              onOrder={() => order([{ service: fullStackSvc, option: fullStack, billing: selectedBilling }])}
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
              points={['Existing Apple Maps listing checked first', 'Business name, address, phone, and category', 'Listing setup and publication follow-through', 'Live Apple Maps link + agency delivery report']}
              detailHref="/services/apple-maps-listing"
              disabled={!data.ready || loadingCtx || Boolean(clientId && !ctx)}
              onOrder={() => order([{ service: appleSvc, option: null }])}
            />}
          </div>
          <div className="wl-fulfillment-note"><Tick /><p>Reports document the work performed and observed visibility. Rankings and AI recommendations vary. Review the scope before checkout, then track delivery and access receipts in <a href="#orders">your orders</a>.</p></div>
          {localPack && fullStack && <aside className="wl-upgrade-note"><div><strong>Expanding an existing client’s scope?</strong><p>The current plan difference is {usd(optionCents(fullStack, selectedBilling) - optionCents(localPack, selectedBilling))} per location {selectedBilling === 'monthly' ? 'each month' : 'for a one-month purchase'}. Support will review your current service period and confirm the upgrade scope and charge.</p></div><a href="mailto:support@stakeoutsearch.com?subject=Agency%20Partner%20Fulfillment%20upgrade">Discuss an upgrade <Arrow /></a></aside>}
        </section>}

        {calc && <section id="calc" aria-labelledby="calc-title" className="wl-calculator">
          <div className="wl-calculator-intro"><p className="wl-eyebrow">Your agency. Your margin.</p><h2 id="calc-title">Price it your way.</h2><p>Compare your client fee with the wholesale cost of the package you selected.</p></div>
          <div className="wl-calculator-fields">
            <div><label htmlFor="wl-svc">Service</label><select id="wl-svc" value={calc.key} onChange={(e) => setCalcSvc(e.target.value as CalculatorService)} className={field}>{calculatorOptions.map((choice) => <option key={choice.key} value={choice.key}>{choice.service.name}</option>)}</select></div>
            <div><label htmlFor="wl-fee">Your client fee ($)</label><input id="wl-fee" type="number" min={0} step={1} inputMode="numeric" value={fee} onChange={(e) => setClientFees((current) => ({ ...current, [calc.key]: Math.max(0, Number(e.target.value) || 0) }))} className={field} /></div>
            <div className="wl-calculation" aria-live="polite" aria-atomic="true"><div><span>Wholesale cost</span><strong>{money(wholesale)}</strong></div><div><span>Resale spread</span><strong>{money(spread)}</strong></div></div>
            <p className="wl-fine-print">{calc.key === 'apple' ? `For one Apple Maps location. ${money(resaleExample(calc.service, calc.option))} is an editable example client fee.` : calcIsPartner ? `For one business location with ${selectedBilling === 'monthly' ? 'monthly auto-renewal' : 'a one-month purchase'}.` : 'For the selected project.'} Set your own client fee. Resale spread is before labor, fees, taxes, and other agency costs.</p>
          </div>
        </section>}

        {consultSvc && <section id="wl-service-consultation" tabIndex={-1} aria-labelledby="consult-title" className="wl-consultation">
          <div className="wl-consultation-art wl-consultation-mark" aria-hidden="true"><span>Private strategy</span><strong>60<span>minutes</span></strong><p>Brock Misner</p><span>One conversation. A clear next step.</span></div>
          <div className="wl-consultation-content">
            <p className="wl-eyebrow">Private strategy session</p><h2 id="consult-title">A second set of eyes.<br />A clear next step.</h2>
            <p>One focused hour with Brock Misner to work through your market, your client, and your questions.</p>
            <ul><li><Tick /> 60 minutes, one-to-one</li><li><Tick /> HD session recording</li><li><Tick /> An action checklist</li></ul>
            <div className="wl-consultation-purchase"><p><strong>{money(consultSvc.cents / 100)}</strong><span>one session</span></p><button type="button" disabled={!data.ready} onClick={() => order([{ service: consultSvc, option: null }])} className={cta}>Book a consultation <Arrow /></button></div>
            <p className="wl-fine-print">{data.bookingUrl ? 'Choose your time on Brock’s calendar after checkout.' : 'Share your preferred times in the order brief. Brock confirms by email.'}</p>
            <a href="/services/consultation" className="wl-consultation-detail">Explore the consultation <Arrow /></a>
          </div>
        </section>}

        {(localPack || fullStack) && <details className="wl-faq"><summary>What evidence does my agency receive? <Arrow down /></summary><p>Local Pack Demand Engine includes a monthly grid and telemetry summary. Full-Stack includes that local execution plus device receipts and citation snapshots every two weeks, with an executive proof deck for client reporting. These records show the managed work and observed results across the agreed scope.</p></details>}
        {!cardCount && !consultSvc && <p className="wl-notice wl-notice-warm">No services are available for new orders right now. Your existing orders and reports are below.</p>}

        <div id="orders" className="wl-orders-section"><Orders orders={data.orders} admin={data.admin} safe={safe} bookingUrl={data.bookingUrl ?? ''} onChanged={load} /></div>
      </div>
      {ordering && (canStartMonthly || ordering.every((item) => item.billing !== 'monthly')) && availableItems(ordering, data.services) && (ctx || ordering.every((i) => i.service.type === 'consultation') || (!clientId && ordering.length === 1 && ordering[0].service.type === 'apple_maps')) && <OrderForm items={ordering} ctx={ctx} safe={safe} bookingUrl={data.bookingUrl ?? ''} onClose={() => setOrdering(null)} />}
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
  const fullStackOrder = items.some((item) => item.service.type === 'aio_package' && item.option?.key === 'full_stack');
  const localExecution = traffic || fullStackOrder;
  const recurring = items.some((item) => item.billing === 'monthly');
  const onlyConsult = items.length === 1 && consult;
  const termOf = (i: Item) => ({ cents: i.option ? optionCents(i.option, i.billing ?? 'one_time') : i.service.cents, monthly: i.option ? i.option.monthly : i.service.monthly, name: i.service.name + (i.option && !['local_pack', 'full_stack'].includes(i.option.key) && i.option.name !== i.service.name ? ' · ' + i.option.name : '') });
  const total = items.reduce((n, i) => n + termOf(i).cents, 0);
  const priceLabel = usd(total) + (recurring ? ' / month · one location' : items.length > 1 ? ' total' : onlyConsult ? ' · one session' : localExecution ? ' · one month / one location' : ' · ' + (appleMaps ? 'once / one location' : billing(termOf(items[0]).monthly).unit));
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
              ? { business: f.business, keywords: f.keywords, website: f.website, notes: f.notes, phone: f.phone, dispatchPhone: f.dispatchPhone, address: f.address, priorityMarkets: f.priorityMarkets, priorityServices: f.priorityServices, moneyPages: f.moneyPages, gbpUrl: fullStackOrder && f.destination === 'gbp' ? f.url : f.gbpUrl, profileLinks: f.profileLinks, accessNotes: f.accessNotes, hours: f.hours, dispatchModel: f.dispatchModel, pricingRules: f.pricingRules, responseCapacity: f.responseCapacity, offers: f.offers, differentiators: f.differentiators, exclusions: f.exclusions, assetFolder: f.assetFolder, zips: f.zips, destination: f.destination, url: f.url }
              : t === 'consultation'
                ? { business: f.business, times: f.times, notes: f.notes }
                : { business: f.business, zips: f.zips, keywords: f.keywords, destination: f.destination, url: f.url };
      const d = await json<{ url: string }>(await fetch('/api/services', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client: ctx?.client.id ?? (items.length === 1 && appleMaps ? 'manual:apple_maps' : undefined), items: items.map((i) => ({ service: i.service.type, option: i.option?.key, billing: i.service.type === 'consultation' ? 'one_time' : i.billing ?? 'one_time', intake: intakeFor(i.service.type) })) }) }));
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
              <span className="wl-eyebrow">Your agency fulfillment order</span>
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
          <p className="wl-order-terms">{recurring ? `${usd(total)} per location, billed automatically each month until canceled. Manage billing or cancel from Your orders.` : localExecution ? 'One payment covers one month of fulfillment at one business location. No automatic renewal.' : 'One payment covers the scope shown above. No automatic renewal.'}</p>
          <div className="wl-brief-heading"><h3>Client brief</h3><p>{appleMaps ? 'Enter the facts for one business location. We check for an existing Apple Maps listing before setup and confirm timing after reviewing your brief.' : fullStackOrder ? 'Confirm the local execution targets and the business facts for Google AI and multi-turn answer engine work. We coordinate missing assets and access before execution begins.' : 'Review the details below so we can prepare your order.'}</p></div>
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
                <label><span className="font-semibold">Priority buyer keywords / first questions *</span><textarea required rows={2} value={f.keywords} onChange={set('keywords')} placeholder="emergency plumber near me, water heater replacement" className={area} /><span className="wl-field-help">Up to 25 keywords or prompts, separated by commas or new lines. These guide the local execution and Turn 1–3 visibility work across Google, ChatGPT, Claude, Perplexity, and Gemini.</span></label>
                <div className="wl-intake-pair">
                  <label><span className="font-semibold">Primary phone</span><input type="tel" maxLength={60} value={f.phone} onChange={set('phone')} className={input} /></label>
                  <label><span className="font-semibold">After-hours / dispatch phone</span><input type="tel" maxLength={60} value={f.dispatchPhone} onChange={set('dispatchPhone')} className={input} /></label>
                </div>
                <label><span className="font-semibold">Primary street address</span><input maxLength={400} value={f.address} onChange={set('address')} className={input} /></label>
                <label><span className="font-semibold">Priority ZIP codes / cities</span><textarea rows={2} value={f.priorityMarkets} onChange={set('priorityMarkets')} placeholder="Your top 5–10 ZIP codes or cities" className={area} /><span className="wl-field-help">Review any ZIP codes prefilled from the latest scan.</span></label>
                <label><span className="font-semibold">Website</span><input type="url" maxLength={2000} value={f.website} onChange={set('website')} placeholder="https://" className={input} /></label>
                <label><span className="font-semibold">Your 1–2 highest-value services</span><textarea rows={2} maxLength={1200} value={f.priorityServices} onChange={set('priorityServices')} placeholder="Which services or case types should the fulfillment work prioritize?" className={area} /></label>
                <label><span className="font-semibold">Priority service page URLs</span><textarea rows={2} value={f.moneyPages} onChange={set('moneyPages')} placeholder="Up to 10 full URLs, one per line" className={area} /></label>
                {(!fullStackOrder || f.destination === 'landing') && <label><span className="font-semibold">Google Business Profile / Maps URL</span><input type="url" maxLength={2000} value={f.gbpUrl} onChange={set('gbpUrl')} placeholder="https://" className={input} /></label>}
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
          {localExecution && (
            <>
              <label className="block text-sm">
                <span className="font-semibold">ZIP codes for local execution</span> <span className="text-slate-400">(review the areas prefilled from your latest scan)</span>
                <textarea required rows={2} value={f.zips} onChange={set('zips')} placeholder="33801, 33803" className={area} />
              </label>
              <fieldset className="text-sm">
                <legend className="font-semibold">Search and engagement destination</legend>
                <div role="group" aria-label="Search and engagement destination" className={seg + ' mt-2'}>
                  <button type="button" aria-pressed={f.destination === 'gbp'} onClick={() => pickDestination('gbp')} className={segBtn(f.destination === 'gbp')}>Google Business Profile</button>
                  <button type="button" aria-pressed={f.destination === 'landing'} onClick={() => pickDestination('landing')} className={segBtn(f.destination === 'landing')}>Local landing page</button>
                </div>
              </fieldset>
              <label className="block text-sm">
                <span className="font-semibold">{f.destination === 'gbp' ? 'Google listing link (Maps)' : 'Landing page address'}</span>
                <input required type="url" maxLength={2000} value={f.url} onChange={set('url')} placeholder="https://" className={input} />
              </label>
            </>
          )}
          {problem && <p role="alert" className="wl-notice wl-notice-error">{problem}</p>}
          <div className="wl-checkout-footer">
            <button type="submit" disabled={busy} className={cta}>
              {busy ? 'Opening secure checkout…' : `Continue to checkout${safe ? '' : ` · ${usd(total)}${recurring ? '/month' : ''}`}`} {!busy && <Arrow />}
            </button>
            <p>{recurring ? 'Review the monthly renewal terms and pay securely on Stripe in the next step.' : 'Review and pay securely on Stripe in the next step.'}</p>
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
          <p>Track fulfillment and access your delivery reports.</p>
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
                {!safe && <th className="py-3 pr-3 font-semibold">Order amount</th>}
                <th className="py-3 font-semibold">Delivery report</th>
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
  const [billingBusy, setBillingBusy] = useState<'cancel' | 'portal' | null>(null);
  const [billingProblem, setBillingProblem] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const changed = status !== o.status || link !== (o.deliverableUrl ?? '');
  async function manageBilling(action: 'cancel' | 'portal') {
    setBillingBusy(action);
    setBillingProblem('');
    try {
      const result = await json<{ ok?: boolean; url?: string }>(await fetch('/api/services/orders/' + encodeURIComponent(o.id) + '/billing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }));
      if (action === 'portal') {
        if (!result.url) throw new Error('The billing settings link is unavailable. Please try again.');
        window.location.assign(result.url);
      } else {
        setConfirmCancel(false);
        onChanged();
      }
    } catch (error) {
      setBillingProblem((error as Error).message);
    } finally {
      setBillingBusy(null);
    }
  }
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
      <td className="py-3 pr-3">{o.serviceName}
        {o.billing === 'monthly' && <div className="wl-order-billing">
          <p>{o.subscriptionStatus === 'canceled' ? 'Monthly plan ended' : o.cancelAtPeriodEnd ? 'Renewal canceled' : 'Monthly auto-renew'}</p>
          {o.currentPeriodEnd && <p>{o.cancelAtPeriodEnd ? 'Ends ' : 'Current period through '}{dateOf(o.currentPeriodEnd)}</p>}
          {o.subscriptionStatus && !['active', 'canceled'].includes(o.subscriptionStatus) && <p>Status: {o.subscriptionStatus.replace(/_/g, ' ')}</p>}
          {o.canManageBilling && <div className="wl-billing-actions">
            <button type="button" disabled={Boolean(billingBusy)} onClick={() => manageBilling('portal')}>{billingBusy === 'portal' ? 'Opening billing…' : 'Manage billing'}</button>
            {!o.cancelAtPeriodEnd && o.subscriptionStatus !== 'canceled' && <button type="button" disabled={Boolean(billingBusy)} aria-expanded={confirmCancel} onClick={() => setConfirmCancel(true)}>Cancel renewal</button>}
          </div>}
          {o.canManageBilling && confirmCancel && <div className="wl-cancel-confirm" role="group" aria-label={`Confirm cancellation for ${o.client}`}><p>Cancel automatic renewal? This plan will end at the close of its current billing period{o.currentPeriodEnd ? ` on ${dateOf(o.currentPeriodEnd)}` : ''}.</p><div><button type="button" disabled={Boolean(billingBusy)} onClick={() => manageBilling('cancel')}>{billingBusy === 'cancel' ? 'Canceling…' : 'Confirm cancellation'}</button><button type="button" disabled={Boolean(billingBusy)} onClick={() => setConfirmCancel(false)}>Keep auto-renew</button></div></div>}
          {billingProblem && <p role="alert" className="wl-error-text">{billingProblem}</p>}
        </div>}
        {o.billing === 'one_time' && o.monthly && <p className="wl-order-billing">One-month purchase · no automatic renewal</p>}
      </td>
      <td className="py-3 pr-3">
        {admin ? (
          <select aria-label={`Status of the order for ${o.client}`} value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-[36px] rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs">
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        ) : (
          <span className={'inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ' + tag.tone}>{tag.label}</span>
        )}
      </td>
      {!safe && <td className="py-3 pr-3 whitespace-nowrap">{usd(o.cents)}{o.billing === 'monthly' ? '/month' : ''}</td>}
      <td className="py-3">
        {admin ? (
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={`Proof report link for ${o.client}`} aria-describedby={o.service === 'apple_maps' ? `apple-proof-${o.id}` : undefined} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https:// link to the report" className="min-h-[36px] w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs" />
            {o.deliverableUrl && <a href={o.deliverableUrl} target="_blank" rel="noreferrer" className="wl-order-link text-xs font-semibold hover:underline">Open</a>}
            <button type="button" onClick={save} disabled={!changed || busy} className="wl-order-save min-h-[36px] rounded-lg px-3 text-xs font-bold disabled:bg-slate-800 disabled:text-slate-500">{busy ? 'Saving…' : 'Save'}</button>
            {o.service === 'apple_maps' && <p id={`apple-proof-${o.id}`} className="w-full text-xs text-slate-400">Before marking this order Live or Completed, add an agency delivery report that includes the public live Apple Maps URL.</p>}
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
