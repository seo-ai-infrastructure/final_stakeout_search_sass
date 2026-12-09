'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Check, ChevronLeft, ChevronRight, Copy, Expand, Focus, MapPin, MessageCircle, Shrink, X } from 'lucide-react';
import { SessionAwareHeader } from '@/components/SessionAwareHeader';
import { CONVERSATION_COUNTS, CONVERSATION_SHAPES, conversationDemoPoints, conversationPilotPoints, type ConversationCount, type ConversationShape } from '@/lib/aiConversationDemo';
import { conversationBusinessSource, type ConversationBusiness, type ConversationLocationSelection } from '@/lib/conversationLocations';
import ConversationLocationPicker from './ConversationLocationPicker';
import styles from './AIConversationDemo.module.css';

const ConversationMap = dynamic(() => import('./AIConversationMap'), {
  ssr: false,
  loading: () => <div className={styles.mapPlaceholder} role="status">Preparing your map…</div>,
});

const MARKETS = [
  { id: 'lakeland', name: 'Lakeland, Florida', lat: 28.0395, lng: -81.9498 },
  { id: 'orlando', name: 'Orlando, Florida', lat: 28.5383, lng: -81.3792 },
  { id: 'houston', name: 'Houston, Texas', lat: 29.7604, lng: -95.3698 },
  { id: 'new-york', name: 'New York, New York', lat: 40.7128, lng: -74.006 },
  { id: 'chicago', name: 'Chicago, Illinois', lat: 41.8781, lng: -87.6298 },
  { id: 'los-angeles', name: 'Los Angeles, California', lat: 34.0522, lng: -118.2437 },
] as const;
const SHAPE_COPY: Record<ConversationShape, { short: string; detail: string }> = {
  balance: { short: 'Different areas + distance bands', detail: 'Explore a mix of area profiles and distances.' },
  spokes: { short: 'Distance + direction', detail: 'Compare four directions at matched distances.' },
  hex: { short: 'Broad geographic spread', detail: 'Spread the sample across your selected area.' },
  multi: { short: 'Several neighborhood hubs', detail: 'Add detail around four separate area centers.' },
};
const METRICS = [
  { id: 'income', name: 'Income' }, { id: 'owners', name: 'Owners' },
  { id: 'age', name: 'Home age' }, { id: 'none', name: 'Off' },
] as const;
type Metric = typeof METRICS[number]['id'];
const INITIAL_PROMPTS = ['Plumber near me', 'Who can help with a water heater leak?', 'Which offer same-day service?', 'What should I ask before booking?'];

function ShapeIcon({ shape }: { shape: ConversationShape }) {
  const points = shape === 'spokes' ? [[12, 3], [12, 8], [3, 12], [8, 12], [12, 12], [16, 12], [21, 12], [12, 16], [12, 21]]
    : shape === 'hex' ? [[7, 4], [17, 4], [2, 12], [12, 12], [22, 12], [7, 20], [17, 20]]
      : shape === 'multi' ? [[4, 4], [8, 6], [17, 4], [21, 6], [12, 12], [4, 18], [8, 20], [17, 18], [21, 20]]
        : [[6, 3], [18, 5], [3, 12], [12, 10], [21, 14], [7, 21], [17, 22]];
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{points.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.65" />)}</svg>;
}

/** Public planning preview; authenticated admins may launch supported conversation scans. */
export default function AIConversationDemo() {
  const router = useRouter();
  const [shape, setShape] = useState<ConversationShape>('balance');
  const [count, setCount] = useState<ConversationCount | 9>(16);
  const [center, setCenter] = useState({ lat: MARKETS[0].lat as number, lng: MARKETS[0].lng as number });
  const [marketId, setMarketId] = useState<string>('lakeland');
  const [areaLabel, setAreaLabel] = useState<string>('Lakeland, Florida');
  const [business, setBusiness] = useState<ConversationBusiness | null>(null);
  const [radius, setRadius] = useState(5);
  const [metric, setMetric] = useState<Metric>('income');
  const [selectedId, setSelectedId] = useState('location-01');
  const [turn, setTurn] = useState(0);
  const [prompts, setPrompts] = useState(INITIAL_PROMPTS);
  const [resetKey, setResetKey] = useState(0);
  const [census, setCensus] = useState({ sourceLabel: 'Polk County · ACS 2019–2023', available: true });
  const [presentation, setPresentation] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareLink, setShareLink] = useState('');
  const [adminAccess, setAdminAccess] = useState(false);
  const [workerReady, setWorkerReady] = useState(false);
  const [supportedPointCounts, setSupportedPointCounts] = useState<number[]>([]);
  const [workerReason, setWorkerReason] = useState('Checking worker configuration…');
  const [activeCanary, setActiveCanary] = useState('');
  const [canaryBusiness, setCanaryBusiness] = useState('');
  const [launchBusy, setLaunchBusy] = useState(false);
  const [launchError, setLaunchError] = useState('');
  const launchInFlight = useRef(false);
  const launchRequest = useRef<{ payload: string; key: string } | null>(null);
  const shell = useRef<HTMLElement>(null);
  const review = useRef<HTMLDialogElement>(null);
  const questions = useRef<HTMLDialogElement>(null);
  const share = useRef<HTMLDialogElement>(null);
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | undefined>();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedShape = params.get('shape');
    if (CONVERSATION_SHAPES.some(item => item.id === requestedShape)) setShape(requestedShape as ConversationShape);
    const requestedCount = Number(params.get('points'));
    if (requestedCount===9) setCount(9); else if (CONVERSATION_COUNTS.includes(requestedCount as ConversationCount)) setCount(requestedCount as ConversationCount);
    const requestedMarket = MARKETS.find(item => item.id === params.get('market'));
    if (requestedMarket) { setMarketId(requestedMarket.id); setAreaLabel(requestedMarket.name); setCenter({ lat: requestedMarket.lat, lng: requestedMarket.lng }); }
    if (params.has('lat') && params.has('lng')) {
      const lat = Number(params.get('lat')), lng = Number(params.get('lng'));
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 85 && Math.abs(lng) <= 180) {
        setCenter({ lat, lng });
        if (!requestedMarket || Math.abs(requestedMarket.lat - lat) > .0001 || Math.abs(requestedMarket.lng - lng) > .0001) { setMarketId('custom'); setAreaLabel('Custom map area'); }
      }
    }
    const requestedRadius = Number(params.get('radius'));
    if (Number.isFinite(requestedRadius) && requestedRadius >= .5 && requestedRadius <= 20) setRadius(requestedRadius);
    return () => { if (copyTimeout.current) clearTimeout(copyTimeout.current); };
  }, []);

  useEffect(() => {
    const fullScreenChanged = () => { if (!document.fullscreenElement) setPresentation(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !shell.current?.querySelector('dialog[open]') && !event.defaultPrevented && !document.fullscreenElement) setPresentation(false);
    };
    document.addEventListener('fullscreenchange', fullScreenChanged);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('fullscreenchange', fullScreenChanged); document.removeEventListener('keydown', escape); };
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const check = async () => {
      try {
        const res = await fetch('/api/admin/conversations', { cache: 'no-store', signal: controller.signal });
        if (!active) return;
        if (res.status === 401 || res.status === 403) { setAdminAccess(false); setWorkerReady(false); setSupportedPointCounts([]); return; }
        if (!res.ok) throw new Error('Worker status unavailable');
        const data = await res.json();
        if (!active) return;
        setAdminAccess(true); setWorkerReady(data.ready === true); setWorkerReason(data.reason ?? 'Worker not ready.');
        // An older worker may still run one point, but must never unlock a larger plan.
        setSupportedPointCounts(Array.isArray(data.supportedPointCounts)
          ? data.supportedPointCounts.filter((value: unknown): value is number => typeof value === 'number' && [1, 9, 16].includes(value))
          : [1]);
        setActiveCanary((Array.isArray(data.scans) ? data.scans : []).find((s: { id: string; status: string }) => ['QUEUED', 'RUNNING', 'SCHEDULED'].includes(s.status))?.id ?? '');
      } catch { if (active) {setWorkerReady(false);setWorkerReason('Worker status request failed.');} }
      if (active) timer = setTimeout(check, 8000);
    };
    void check();
    return () => { active = false; controller.abort(); if (timer) clearTimeout(timer); };
  }, []);

  const points = useMemo(() => count===9 ? conversationPilotPoints({...center,lat:Math.max(-84.999999,Math.min(84.999999,center.lat))}) : conversationDemoPoints(shape, count, center, radius).map(point => point.role === 'reference' ? { ...point, label: 'Area center' } : point), [shape, count, center, radius]);
  const liveLayout=count===1||count===9;
  const validPilotCenter=Math.abs(center.lat)<85&&points.every(p=>Math.abs(p.lat)<85&&Math.abs(p.lng)<=180);
  const selected = points.find(point => point.id === selectedId) ?? points[0];
  const shapeName = count === 9 ? '3 × 3 grid · one-mile spacing' : count === 1 ? 'Single point' : (CONVERSATION_SHAPES.find(item => item.id === shape)?.name ?? 'Market Balance');
  const marketName = areaLabel;
  const businessReference = business?.center ? { ...business.center, name: business.name, sourceLabel: conversationBusinessSource(business) } : null;
  const moveCenter = useCallback((next: { lat: number; lng: number }) => {
    setCenter(next); setMarketId('custom'); setAreaLabel('Custom map area'); setSelectedId('location-01');
  }, []);

  const selectLocation = useCallback((selection: ConversationLocationSelection) => {
    if (selection.kind === 'business') {
      setBusiness(selection.business);
      if (!selection.business.center) return;
      setCenter(selection.business.center);
      setAreaLabel(selection.business.address || selection.business.name);
    } else {
      setCenter(selection.center);
      setAreaLabel(selection.label);
    }
    setMarketId('custom');
    setSelectedId('location-01');
    setResetKey(value => value + 1);
  }, []);

  function recenterOnBusiness() {
    if (!business?.center) return;
    setCenter(business.center);
    setMarketId('custom');
    setAreaLabel(business.address || business.name);
    setSelectedId('location-01');
    setResetKey(value => value + 1);
  }

  function useCurrentBusinessCenter() {
    setBusiness(current => current ? { ...current, center: { ...center }, centerSource: 'chosen' } : null);
  }

  function changeMarket(id: string) {
    const market = MARKETS.find(item => item.id === id);
    if (!market) return;
    setMarketId(id); setAreaLabel(market.name); setCenter({ lat: market.lat, lng: market.lng }); setSelectedId('location-01');
  }

  function selectAdjacent(direction: number) {
    const index = points.findIndex(point => point.id === selected.id);
    setSelectedId(points[(index + direction + points.length) % points.length].id);
  }

  const targetBusiness = (business?.name ?? canaryBusiness).trim();
  const validChain = prompts.length === 4 && prompts.every(p => p.trim().length > 0 && p.trim().length <= 200 && !/[\x00-\x1f\x7f]/.test(p.trim()));
  const adminScan = adminAccess && (count === 1 || count === 9 || count === 16);
  const sizeReady = supportedPointCounts.includes(count);
  const canLaunch = adminScan && validPilotCenter && workerReady && sizeReady && !activeCanary && !!targetBusiness && targetBusiness.length <= 200 && validChain && !launchBusy;

  async function launchConversationScan() {
    if (!canLaunch || launchInFlight.current) return;
    launchInFlight.current = true; setLaunchBusy(true); setLaunchError('');
    const payload = JSON.stringify({ targetBusiness, prompts: prompts.map(p => p.trim()), centerLat: center.lat, centerLng: center.lng, pointCount: count, shape, radiusMiles: radius });
    if (launchRequest.current?.payload !== payload) launchRequest.current = { payload, key: crypto.randomUUID() };
    try {
      const res = await fetch('/api/admin/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': launchRequest.current.key }, body: payload });
      const data = await res.json();
      if (!res.ok || typeof data.scanId !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(data.scanId)) throw new Error(data.error || 'The conversation scan could not be started.');
      setActiveCanary(data.scanId);
      router.push('/admin/ai-conversations?scanId=' + encodeURIComponent(data.scanId));
    } catch (error) { setLaunchError(error instanceof Error ? error.message : 'The test could not be started.'); }
    finally { setLaunchBusy(false); launchInFlight.current = false; }
  }

  async function copyDemoLink() {
    const url = new URL(window.location.pathname, window.location.origin);
    url.search = new URLSearchParams({ shape, points: String(count), market: marketId, radius: String(radius), lat: center.lat.toFixed(6), lng: center.lng.toFixed(6) }).toString();
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      if (copyTimeout.current) clearTimeout(copyTimeout.current);
      copyTimeout.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      setShareLink(url.toString()); share.current?.showModal();
    }
  }

  async function togglePresentation() {
    if (document.fullscreenElement) { await document.exitFullscreen(); setPresentation(false); return; }
    if (presentation) { setPresentation(false); return; }
    setPresentation(true);
    try { await shell.current?.requestFullscreen?.(); } catch { /* The fixed full-window layout remains available. */ }
  }

  return <div className={styles.page}>
    <SessionAwareHeader><header className={styles.guestHeader}>
      <a href="/" className={styles.brand} aria-label="Stakeout Search home"><img src="/brand/stakeout-mark.png" width="32" height="32" alt="" /><span>STAKEOUT <small>SEARCH</small></span></a>
      <nav aria-label="Demo navigation"><a href="/demo/demographics">Report demo</a><a href="/intelligence">Intelligence</a><a href="/login">Sign in</a></nav>
      <span className={styles.headerTag}>INTERACTIVE PREVIEW</span>
    </header></SessionAwareHeader>

    <main ref={shell} className={`${styles.shell} ${presentation ? styles.presentation : ''}`}>
      <header className={styles.heading}>
        <div><div className={styles.eyebrow}>STAKEOUT / CONVERSATIONAL SEARCH</div><h1>AI Conversation Scan</h1><p>Plan where to search. Follow the conversation through four turns.</p></div>
        <div className={styles.headingActions}>
          <span className={styles.previewBadge}><span />{adminScan ? `Admin · ${count}-point scan` : 'Preview · no sessions used'}</span>
          <button type="button" className={styles.iconButton} title="Copy the map setup; business details and questions are not included" aria-label={copied ? 'Demo link copied' : 'Copy demo link'} onClick={() => void copyDemoLink()}>{copied ? <Check size={17} /> : <Copy size={17} />}</button>
          <button type="button" className={styles.iconButton} title={presentation ? 'Exit presentation mode' : 'Presentation mode for recording'} aria-label={presentation ? 'Exit presentation mode' : 'Enter presentation mode'} aria-pressed={presentation} onClick={() => void togglePresentation()}>{presentation ? <Shrink size={18} /> : <Expand size={18} />}</button>
        </div>
      </header>

      <div className={styles.workspace}>
        <aside className={styles.sidebar} aria-label="Conversation scan setup">
          <div className={styles.settings}>
            <section className={styles.marketSection}>
              <ConversationLocationPicker center={center} label={areaLabel} onSelect={selectLocation} />
              {business && <div className={styles.businessCard} aria-label="Selected business" aria-live="polite">
                <div className={styles.businessCardHeading}><span className={styles.businessIcon}><Building2 size={16} /></span><div><span className={styles.label}>{business.source === 'gbp' ? 'GOOGLE PROFILE' : business.source === 'saved' ? 'SAVED BUSINESS' : 'GOOGLE MAPS LINK'}</span><strong>{business.name}</strong></div><button type="button" aria-label="Remove selected business" title="Change business or continue with only the scan area" onClick={() => setBusiness(null)}><X size={14} /></button></div>
                {business.address && <p>{business.address}</p>}
                <small>{conversationBusinessSource(business)}</small>
                {business.center ? <><button type="button" className={styles.recenterButton} onClick={recenterOnBusiness}><Focus size={13} />Recenter on business</button><p className={styles.businessHint}>Moving the scan area keeps this business selected.</p></> : <><p className={styles.businessHint}>Search its address or drag the red point, then choose this center.</p><button type="button" className={styles.recenterButton} onClick={useCurrentBusinessCenter}><MapPin size={13} />Use this center for business</button></>}
              </div>}
              <details className={styles.marketExamples}><summary>Example cities</summary><label className={styles.label} htmlFor="conversation-market">QUICK PRESET</label><div className={styles.marketSelect}><MapPin size={15} /><select id="conversation-market" value={marketId} onChange={event => changeMarket(event.target.value)}>{marketId === 'custom' && <option value="custom">Custom map area</option>}{MARKETS.map(market => <option key={market.id} value={market.id}>{market.name}</option>)}</select></div></details>
              <p className={styles.hint}>Drag the red point to move the scan area.</p>
            </section>

            <section className={styles.shapeSection} hidden={liveLayout}>
              <span className={styles.label}>SAMPLING LAYOUT</span>
              <div className={styles.shapeChoices} aria-label="Sampling layout">{CONVERSATION_SHAPES.map(item => <button key={item.id} type="button" className={styles.shapeChoice} aria-pressed={shape === item.id} onClick={() => setShape(item.id)}>
                <span className={styles.shapeIcon}><ShapeIcon shape={item.id} /></span><span><strong>{item.name}</strong><small>{SHAPE_COPY[item.id].short}</small></span><span className={styles.choiceCount}>{count}</span>
              </button>)}</div>
            </section>

            <section>
              <span className={styles.label}>LOCATIONS PER SCAN</span>
              <div className={styles.countChoices} aria-label="Number of locations">{([1, 9, 16, 24, 36, 48] as const).map(value => <button key={value} type="button" aria-pressed={count === value} onClick={() => { setCount(value); setSelectedId('location-01'); setLaunchError(''); }}>{value === 1 ? '1' : value}</button>)}</div>
              <p className={styles.hint}>{count === 1 ? 'Single point · drag the red marker to the test location.' : count === 9 ? '3 × 3 · fixed one-mile spacing. Center is point 5.' : count === 16 ? '16 locations · four turns at every point.' : 'Planning preview · this size cannot be launched yet.'}</p>
            </section>

            <section hidden={liveLayout}>
              <label className={styles.radiusLabel} htmlFor="conversation-radius"><span className={styles.label}>AREA RADIUS</span><strong>{radius.toLocaleString(undefined, { maximumFractionDigits: 1 })} <small>mi</small></strong></label>
              <input id="conversation-radius" className={styles.range} type="range" min="0.5" max="20" step="0.5" value={radius} onChange={event => setRadius(Number(event.target.value))} />
              <p className={styles.hint}>More points add detail within this same area.</p>
            </section>

            <section>
              <span className={styles.label}>CENSUS CONTEXT</span>
              <div className={styles.metricChoices} aria-label="Census map layer">{METRICS.map(item => <button key={item.id} type="button" aria-pressed={metric === item.id} onClick={() => setMetric(item.id)}>{item.name}</button>)}</div>
              <p className={styles.hint}>{census.available ? census.sourceLabel : 'This demo’s Census layer covers Polk County, FL.'}</p>
            </section>
          </div>

          <div className={styles.budgetFooter}>
            <div className={styles.budget} aria-live="polite"><div><span className={styles.label}>PLANNED PHONE SESSIONS</span><strong>{points.length}</strong></div><span className={styles.turnsPill}>T1–T4<br /><b>included</b></span><p>{points.length} locations × 1 session · up to {points.length * 4} answers</p></div>
            <button type="button" className={styles.reviewButton} onClick={() => review.current?.showModal()}>{adminScan ? `Review ${count}-point scan` : `Review ${points.length} ${points.length === 1 ? 'location' : 'locations'}`} <ChevronRight size={17} /></button>
            <p className={styles.previewNote}>{adminScan ? (workerReady && sizeReady ? `Admin scan · ${count} free phone ${count === 1 ? 'session' : 'sessions'}` : !workerReady ? workerReason : 'Waiting for support for this scan size') : 'Explore the plan. Scanning is not enabled.'}</p>
          </div>
        </aside>

        <section className={styles.mapPanel} aria-label={`${shapeName} with ${count} planned locations`}>
          <div className={styles.mapToolbar}>
            <div><strong>{shapeName}</strong><span>{count} {count === 1 ? 'location' : 'locations'} <i /> {marketName}</span></div>
            <div className={styles.toolbarActions}><button type="button" aria-label="Edit question chain" onClick={() => questions.current?.showModal()}><MessageCircle size={15} /><span>Question chain</span></button><button type="button" aria-label="Fit all locations on the map" title="Fit all locations" onClick={() => setResetKey(value => value + 1)}><Focus size={17} /></button></div>
          </div>

          <div className={styles.mapStage}>
            <ConversationMap points={points} center={center} radiusMiles={count === 1 ? 0.5 : count===9?1.5:radius} shape={count===9?'balance':shape} selectedId={selected.id} onSelect={setSelectedId} onCenterChange={moveCenter} businessReference={businessReference} metric={metric} resetKey={resetKey} onCensusStatus={setCensus} />
          </div>

          <div className={styles.inspector}>
            <div className={styles.locationDetail}>
              <div className={styles.locationHeading}><span className={styles.locationNumber} data-role={selected.role}>{String(selected.number).padStart(2, '0')}</span><div><span className={styles.label}>SELECTED LOCATION</span><strong>{selected.role === 'reference' ? 'Area center' : selected.role === 'gap' ? 'Coverage gap' : selected.role === 'hub' ? 'Area hub' : 'Area sample'}</strong></div><div className={styles.stepButtons} hidden={count === 1}><button type="button" aria-label="Previous location" onClick={() => selectAdjacent(-1)}><ChevronLeft size={15} /></button><button type="button" aria-label="Next location" onClick={() => selectAdjacent(1)}><ChevronRight size={15} /></button></div></div>
              <p>{selected.lat.toFixed(5)}, {selected.lng.toFixed(5)} <span>·</span> {selected.distanceMiles.toFixed(1)} mi from area center</p>
            </div>
            <div className={styles.questionDetail}>
              <div className={styles.turnChoices} aria-label="Planned conversation turn">{[0, 1, 2, 3].map(index => <button key={index} type="button" aria-pressed={turn === index} onClick={() => setTurn(index)}>T{index + 1}</button>)}<span>1 session · 4 turns</span></div>
              <p>{prompts[turn] || 'Add a question to this turn.'}</p><small>Planned prompt · no answer captured</small>
            </div>
          </div>
          <div className={styles.mapFootnote}>Geographic sampling patterns over a real map. Census layers add area context; locations are not selected from Census data. {adminScan ? 'The scan will use these exact planned locations.' : 'No scan results are shown.'}</div>
        </section>
      </div>

      <dialog ref={review} className={styles.dialog} aria-labelledby="conversation-review-title">
        <div className={styles.dialogHeading}><div><span className={styles.eyebrow}>LOCATION PLAN</span><h2 id="conversation-review-title">{shapeName} · {points.length} locations</h2></div><button type="button" aria-label="Close location plan" onClick={() => review.current?.close()}><X size={20} /></button></div>
        <p>{adminScan ? `${count} real phone ${count === 1 ? 'session' : 'sessions'}, with the same T1–T4 prompts at every location below. No credits charged. Start the scan when your setup is ready.` : 'One planned phone session at each location, with T1–T4 included. This preview does not start scans.'}</p>
        <div className={styles.tableWrap}><table><thead><tr><th>Point</th><th>Selection role</th><th>Coordinates</th><th>Sessions</th></tr></thead><tbody>{points.map(point => <tr key={point.id}><td><button type="button" onClick={() => { setSelectedId(point.id); review.current?.close(); }}>{String(point.number).padStart(2, '0')}</button></td><td>{point.label}</td><td>{point.lat.toFixed(6)}, {point.lng.toFixed(6)}</td><td>1</td></tr>)}</tbody></table></div>
        {adminScan ? <div className={styles.canaryLaunch}>
          <div className={styles.promptFields}><label><span>Tracked business</span><input required maxLength={200} type="text" value={business?.name ?? canaryBusiness} readOnly={!!business} placeholder="Enter the business name" onChange={e => setCanaryBusiness(e.target.value)} /></label></div>
          <div className={styles.canaryPrompts}>{prompts.map((prompt,i) => <div key={i}><strong>T{i+1}</strong><span>{prompt || 'Missing prompt'}</span></div>)}</div>
          {!validChain && <p role="alert">Each prompt must contain 1–200 characters.</p>}
          {!workerReady && <p role="status">{workerReason}</p>}
          {!validPilotCenter && <p role="alert">Move the center so all points are within the supported map bounds.</p>}
          {workerReady && !sizeReady && <p role="status">The worker is not ready for {count} points yet. This page will update automatically.</p>}
          <p className={styles.fleetNote}>Phones are assigned from the available fleet. <a href="/admin/devices" target="_blank" rel="noopener noreferrer">Review phones before starting</a>.</p>
          {activeCanary && <p>A conversation scan is already active. <a href={'/admin/ai-conversations?scanId='+encodeURIComponent(activeCanary)}>Open its report</a>.</p>}
          {launchError && <p role="alert">{launchError}</p>}
          <div className={styles.dialogFooter}><button type="button" className={styles.secondaryButton} onClick={() => {review.current?.close();questions.current?.showModal();}}>Edit questions</button><button type="button" disabled={!canLaunch} onClick={() => void launchConversationScan()}>{launchBusy ? 'Starting…' : `Start ${count}-point scan`}</button></div>
        </div> : <div className={styles.dialogFooter}><span>{points.length} sessions planned · 0 used</span><button type="button" onClick={() => review.current?.close()}>Back to map</button></div>}
      </dialog>

      <dialog ref={questions} className={styles.dialog} aria-labelledby="conversation-questions-title">
        <div className={styles.dialogHeading}><div><span className={styles.eyebrow}>FOUR TURNS. ONE SESSION.</span><h2 id="conversation-questions-title">Your question chain</h2></div><button type="button" aria-label="Close question chain" onClick={() => questions.current?.close()}><X size={20} /></button></div>
        <p>{adminScan ? `These four prompts will run at all ${count} ${count === 1 ? 'location' : 'locations'} when you start the scan.` : 'Preview the same sequence at every location. These questions stay in the demo; they are not sent to a phone or search engine.'}</p>
        <div className={styles.promptFields}>{prompts.map((prompt, index) => <label key={index}><span>T{index + 1} <small>{index === 0 ? 'Initial search' : 'Follow-up question'}</small></span><input type="text" maxLength={200} value={prompt} onChange={event => setPrompts(current => current.map((value, i) => i === index ? event.target.value : value))} /></label>)}</div>
        <div className={styles.dialogFooter}><span>Same four turns at all {count} locations</span><button type="button" onClick={() => questions.current?.close()}>{adminScan ? 'Save question chain' : 'Use in preview'}</button></div>
      </dialog>

      <dialog ref={share} className={styles.dialog} aria-labelledby="conversation-share-title"><div className={styles.dialogHeading}><h2 id="conversation-share-title">Share this map setup</h2><button type="button" aria-label="Close share link" onClick={() => share.current?.close()}><X size={20} /></button></div><p>This link includes the map center, shape, radius, and point count. Business details and questions are not included.</p><input className={styles.shareInput} readOnly value={shareLink} onFocus={event => event.currentTarget.select()} /></dialog>
    </main>
  </div>;
}
