'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ChevronRight, Crosshair, MapPin } from 'lucide-react';
import { CONVERSATION_SHAPES, conversationDemoPoints, conversationPilotPoints, type ConversationShape } from '@/lib/aiConversationDemo';
import type { ConversationLocationSelection } from '@/lib/conversationLocations';
import ConversationLocationPicker from './demo/ConversationLocationPicker';
import styles from './LabConversationPlanner.module.css';

const MapPreview = dynamic(() => import('./demo/AIConversationMap'), {
  ssr: false, loading: () => <p className={styles.mapLoading}>Loading map…</p>,
});
const counts = [1, 9, 16] as const;
type PointCount = typeof counts[number];
type Scan = { id: string; keyword: string; targetBusiness: string; totalPins: number; completedPins: number; failedPins: number; status: string; createdAt: string };
type ScanList = { ready: boolean; supportedPointCounts: number[]; creditBalance: number; creditsPerPin: number; scans: Scan[] };
const api = '/api/intelligence-lab/conversations';
const reportHref = (id: string) => '/intelligence-lab/ai-conversations/' + encodeURIComponent(id);
const isActive = (status: string) => ['QUEUED', 'RUNNING', 'SCHEDULED'].includes(status);
const credits = (amount: number) => amount.toLocaleString() + (amount === 1 ? ' credit' : ' credits');
const statusText: Record<string,string> = { SCHEDULED:'Scheduled', QUEUED:'Queued', RUNNING:'Running', PARTIAL:'Partial', COMPLETED:'Completed', FAILED:'Failed', CANCELLED:'Cancelled' };
const examples = ['Emergency plumber near me', 'Which handle water heater leaks?', 'Who offers same-day service?', 'Who should I call?'];

export default function LabConversationPlanner() {
  const router = useRouter();
  const [list, setList] = useState<ScanList|null>(null);
  const [listError, setListError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [count, setCount] = useState<PointCount>(1);
  const [business, setBusiness] = useState('');
  const [prompts, setPrompts] = useState(['', '', '', '']);
  const [center, setCenter] = useState({lat: 28.0395, lng: -81.9498});
  const [area, setArea] = useState('Lakeland, Florida');
  const [needsArea, setNeedsArea] = useState(false);
  const [shape, setShape] = useState<ConversationShape>('balance');
  const [radius, setRadius] = useState(5);
  const [selectedId, setSelectedId] = useState('location-01');
  const [mapFit, setMapFit] = useState(0);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState('');
  const request = useRef<{body: string; key: string} | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const res = await fetch(api, {cache:'no-store', signal:controller.signal});
        if (!res.ok) {
          if (res.status===401 || res.status===403) {
            setList(null);
            setListError('Sign in with an active Intelligence Lab membership to use this workspace.');
            return;
          }
          throw new Error('Scan availability could not be refreshed.');
        }
        const next: ScanList = await res.json();
        if (controller.signal.aborted) return;
        setList(next);
        setListError('');
      } catch {
        if (controller.signal.aborted) return;
        setListError('Scan availability could not be refreshed.');
      }
      if (!controller.signal.aborted) timer=setTimeout(update, 15000);
    }
    void update();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [refresh]);

  const points = useMemo(() => count===9
    ? conversationPilotPoints({...center,lat:Math.min(84.999999, Math.max(-84.999999, center.lat))})
    : conversationDemoPoints(shape, count, center, radius), [shape, count, center, radius]);
  const selectedPoint = points.find(p=>p.id===selectedId) ?? points[0];
  const moveCenter = useCallback((next: {lat: number; lng: number}) => {
    setCenter(next); setNeedsArea(false); setArea('Custom map center'); setSelectedId('location-01');
  }, []);
  function selectArea(selection: ConversationLocationSelection) {
    if (selection.kind==='business') {
      setBusiness(selection.business.name);
      if (!selection.business.center) { setNeedsArea(true); return; }
      setCenter(selection.business.center);
      setArea(selection.business.address || selection.business.name);
    } else {
      setCenter(selection.center); setArea(selection.label);
    }
    setNeedsArea(false); setSelectedId('location-01'); setMapFit(n=>n+1);
  }

  const activeScan = list?.scans.find(s=>isActive(s.status));
  const rate = list?.creditsPerPin;
  const total = rate==null ? null : count*rate;
  const outsideMap = Math.abs(center.lat)>=85 || points.some(p=>Math.abs(p.lat)>=85 || Math.abs(p.lng)>180);
  const shortfall = total!=null && list ? Math.max(0, total-list.creditBalance) : 0;
  const ready = !!list?.ready && list.supportedPointCounts.includes(count);
  const available = !!list && !listError && ready && !activeScan && !shortfall && !outsideMap && !launching;
  const costLabel = total==null ? 'Checking price…' : credits(total);

  async function launch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current || !available || total==null) return;
    if (!business.trim() || prompts.some(p=>!p.trim() || /[\x00-\x1f\x7f]/.test(p.trim()))) {
      setLaunchError('Enter the business name and all four prompts.'); return;
    }
    const body = JSON.stringify({targetBusiness: business.trim(), prompts: prompts.map(p=>p.trim()), centerLat:center.lat,
      centerLng:center.lng, pointCount:count, shape, radiusMiles:radius, credits:total});
    if (request.current?.body!==body) request.current={body, key:crypto.randomUUID()};
    submitting.current=true; setLaunching(true); setLaunchError('');
    try {
      const res = await fetch(api, {method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':request.current.key},body});
      const result = await res.json();
      if (!res.ok || typeof result.scanId!=='string') throw new Error(result.error || 'Could not start your scan.');
      router.push(reportHref(result.scanId));
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : 'Could not start your scan.');
      setRefresh(n=>n+1); submitting.current=false; setLaunching(false);
    }
  }

  return <div className={styles.page}>
    <header className={styles.heading}><div><Link href="/intelligence-lab" className={styles.back}><ArrowLeft size={14}/> Intelligence Lab</Link>
      <h1>AI Conversation Loop</h1><p>Follow your business through four Google AI turns at up to 16 locations per scan.</p></div>
      <a className={styles.historyLink} href="#lab-conversation-history">Your scans <ChevronRight size={16}/></a></header>

    <div className={styles.planner}>
      <form onSubmit={launch} className={styles.setup} aria-labelledby="lab-scan-setup">
        <h2 id="lab-scan-setup">Scan setup</h2>
        <label className={styles.field}>Tracked business<input value={business} onChange={e=>setBusiness(e.target.value)} placeholder="Business name as shown on Google" maxLength={200} required/></label>
        <ConversationLocationPicker center={center} label={area} onSelect={selectArea} signInHref="/login?next=%2Fintelligence-lab%2Fai-conversations"/>
        {needsArea && <p role="status" className={styles.notice}>This business has no saved coordinates. The scan is centered on {area}. Choose an address or drag the red point to change it.</p>}
        <fieldset className={styles.fieldset}><legend>Search locations</legend><div className={styles.counts}>{counts.map(n=>
          <button key={n} type="button" aria-pressed={count===n} onClick={()=>{setCount(n);setSelectedId('location-01');setMapFit(v=>v+1);}}>{n} {n===1?'point':'points'}</button>
        )}</div></fieldset>
        {count===9 && <p className={styles.note}>3 × 3 grid with one mile between points.</p>}
        {count===16 && <div className={styles.placement}><label className={styles.field}>Layout<select value={shape} onChange={e=>setShape(e.target.value as ConversationShape)}>{CONVERSATION_SHAPES.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className={styles.field}>Radius · {radius} mi<input type="range" value={radius} min={0.5} max={20} step={0.5} onChange={e=>setRadius(Number(e.target.value))}/></label></div>}
        <fieldset className={styles.fieldset}><legend>Conversation prompts</legend>{prompts.map((prompt,i)=><label className={styles.prompt} key={i}>
          <span>T{i+1}</span><input aria-label={'Turn '+(i+1)+(i===0?' initial search':' follow-up')} required maxLength={200} placeholder={examples[i]} value={prompt} onChange={e=>setPrompts(old=>old.map((p,j)=>j===i?e.target.value:p))}/></label>)}</fieldset>
        <div className={styles.budget}><span>{rate==null?'Total':count+' × '+credits(rate)+' per point'}</span><strong>{costLabel}</strong></div>
        {list && <p className={styles.note}>Workspace balance · {credits(list.creditBalance)}</p>}
        {activeScan ? <p role="status" className={styles.notice}>One scan can run at a time in your workspace. <Link href={reportHref(activeScan.id)}>View active scan</Link></p>
          : list && !listError && !ready && <p role="status" className={styles.notice}>Scanning is temporarily unavailable for this point count.</p>}
        {shortfall>0 && <p role="status" className={styles.notice}>Your balance is {credits(shortfall)} short for this scan.</p>}
        {outsideMap && <p role="status" className={styles.notice}>Move the center so every point is within the supported map bounds.</p>}
        {listError && <p role="status" className={styles.notice}>{listError} <button type="button" onClick={()=>setRefresh(v=>v+1)}>Retry</button></p>}
        {launchError && <p role="alert" className={styles.notice}>{launchError}</p>}
        <button className={styles.launch} type="submit" disabled={!available}>{launching?'Starting scan…':total===null?'Start scan':'Start scan · '+costLabel}<ChevronRight size={17}/></button>
      </form>
      <section className={styles.mapCard} aria-label="Planned search locations"><header><div><h2>Location preview</h2><p>{area} · {count} {count===1?'point':'points'}</p></div>
        <button type="button" className={styles.fit} aria-label="Fit all planned locations" title="Fit all planned locations" onClick={()=>setMapFit(v=>v+1)}><Crosshair size={18}/></button></header>
        <div className={styles.map}><MapPreview center={center} points={points} shape={count===9?'balance':shape} radiusMiles={count===1 ? 0.5 : count===9 ? 1.5 : radius}
          selectedId={selectedPoint.id} onSelect={setSelectedId} onCenterChange={moveCenter} metric="none" resetKey={mapFit}/></div>
        <footer><MapPin size={14}/><span>Point {String(selectedPoint.number).padStart(2,'0')} · {selectedPoint.lat.toFixed(5)}, {selectedPoint.lng.toFixed(5)}</span></footer>
      </section>
    </div>

    <section id="lab-conversation-history" className={styles.history}><h2>Your scans</h2>
      {list?.scans.length ? <div className={styles.tableWrap}><table><thead><tr><th>Business / initial search</th><th>Created</th><th>Points</th><th>Status</th><th aria-label="Open scan"/></tr></thead>
        <tbody>{list.scans.map(scan=><tr key={scan.id}><td><strong>{scan.targetBusiness}</strong><span>{scan.keyword}</span></td>
          <td><time dateTime={scan.createdAt}>{new Date(scan.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}</time></td><td>{scan.totalPins}</td>
          <td>{statusText[scan.status]??'Unknown'}{isActive(scan.status)&&<small>{scan.completedPins+scan.failedPins} / {scan.totalPins} finished</small>}</td>
          <td><Link aria-label={'Open scan for '+scan.targetBusiness+' · '+scan.keyword} href={reportHref(scan.id)}>Open <ChevronRight size={15}/></Link></td></tr>)}</tbody></table></div>
        : <p className={styles.note}>{listError?'Your scan history is unavailable.':list?'Your first scan will appear here.':'Loading your scans…'}</p>}
    </section>
  </div>;
}
