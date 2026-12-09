'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import ConversationInvestigator, { ConversationInvestigatorEmpty } from './ConversationInvestigator';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { LayoutDashboard, Crosshair, Search, MapPin, ShieldCheck, Sparkles, UsersRound, Globe2, Video, RotateCcw, FileText, ChevronRight, Smartphone, Play, ArrowUpRight, SlidersHorizontal } from 'lucide-react';
import { reportTurns, turnArtifacts, evidenceCounts, observationFingerprint, compareConversationReports, reportOpen, TURN_STATES, type ConversationReport, type ConversationScanSummary } from '@/lib/conversationReport';
import { phraseKey } from '@stakeout/core/conversationObservations';
import { CENSUS_VINTAGE, METRICS, type CensusMetric } from '@/lib/censusLayer';
import type { ConversationReceipt } from '@stakeout/core/conversationCapture';
import '@/components/report-workspace.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import metricStyles from '@/components/ReportMetricsStrip.module.css';
import receiptStyles from '@/components/ReportPointInspector.module.css';
import styles from './ConversationReport.module.css';
import { CoverageChart, MentionChart, LoopMetrics, OpeningPassageTable, CaptureMatrix, SourceLedger, FinalXmlMentions, FinalXmlPointTable, finalXmlReceipt, usesFinalXml, receiptObservation, type ObservationSet } from './ConversationCharts';

const ReportMap=dynamic(()=>import('./ConversationReportMap'),{ssr:false,loading:()=> <div className="report-map-canvas flex items-center justify-center text-xs">Loading search location…</div>});
const api='/api/admin/conversations';
const sections=[
  {id:'overview',label:'Overview',Icon:LayoutDashboard},
  {id:'lifecycle',label:'AI tracker',Icon:Sparkles},
  {id:'competition',label:'Competitors',Icon:UsersRound},
  {id:'sources',label:'AI sources',Icon:Globe2},
  {id:'optimization',label:'Optimization',Icon:SlidersHorizontal},
  {id:'retests',label:'Retest comparison',Icon:RotateCcw},
  {id:'evidence',label:'Evidence',Icon:Video},
] as const;
type Section=typeof sections[number]['id'];
const coordinate=(p:{lat:number;lng:number},digits=6)=>p.lat.toFixed(digits)+', '+p.lng.toFixed(digits);
async function jsonFetch(url:string,signal?:AbortSignal){
  const r=await fetch(url,{cache:'no-store',signal});const d=await r.json();
  if(!r.ok)throw Error(d.error||'Report unavailable.');
  return d;
}
export default function ConversationCanary({initialId=''}:{initialId?:string}){
  const router=useRouter();
  const [ready,setReady]=useState(false),[scans,setScans]=useState<ConversationScanSummary[]>([]);
  const [listLoaded,setListLoaded]=useState(false);
  const [workerReason,setWorkerReason]=useState('Checking conversation worker readiness…');
  const [id,setId]=useState(initialId),[report,setReport]=useState<ConversationReport|null>(null);
  const [selectedPinId,setSelectedPinId]=useState(''),[supportedPoints,setSupportedPoints]=useState<number[]>([]),[pointCount,setPointCount]=useState(16),[radiusMiles,setRadiusMiles]=useState(5);
  const [lastUpdated,setLastUpdated]=useState('');
  const [storedObservations,setObservations]=useState<(ObservationSet&{fingerprint:string})|null>(null),[observationsBusy,setObservationsBusy]=useState(false),[observationError,setObservationError]=useState('');
  const [watchlistText,setWatchlistText]=useState(''),[watchlist,setWatchlist]=useState<string[]>([]),[watchlistError,setWatchlistError]=useState(''),[analysisRefresh,setAnalysisRefresh]=useState(0);
  const [error,setError]=useState(''),[loadError,setLoadError]=useState(''),[listError,setListError]=useState('');
  const [tab,setTab]=useState<Section>('overview'),[turn,setTurn]=useState(1),[executive,setExecutive]=useState(false);
  const [metric,setMetric]=useState<CensusMetric>(CENSUS_VINTAGE?'income':'off');
  const [selectedArtifact,setSelectedArtifact]=useState(''),[playing,setPlaying]=useState('');
  const [candidateText,setCandidateText]=useState<string|null>(null),[candidateError,setCandidateError]=useState('');
  const [baselineId,setBaselineId]=useState(''),[baseline,setBaseline]=useState<ConversationReport|null>(null),[baselineError,setBaselineError]=useState('');
  const [prompts,setPrompts]=useState(['','','','']),[business,setBusiness]=useState(''),[lat,setLat]=useState(''),[lng,setLng]=useState('');
  const [busy,setBusy]=useState(false),[showLaunch,setShowLaunch]=useState(!initialId);
  const requestRef=useRef<{payload:string;key:string}|null>(null),launching=useRef(false),selectedIdRef=useRef(id),turnRef=useRef(turn),pinRef=useRef('');
  selectedIdRef.current=id;turnRef.current=turn;
  const inspector=useRef<HTMLElement>(null);
  useEffect(()=>{
    let active=true;let timer:ReturnType<typeof setTimeout>|undefined;const c=new AbortController();
    async function tick(){try{
      const x=await jsonFetch(api,c.signal);if(!active)return;
      setReady(x.ready===true);setWorkerReason(typeof x.reason==='string'?x.reason:'');setSupportedPoints(Array.isArray(x.supportedPointCounts)?x.supportedPointCounts:[]);setScans(Array.isArray(x.scans)?x.scans:[]);setListLoaded(true);setListError('');
      if(!selectedIdRef.current&&x.scans?.length){selectedIdRef.current=x.scans[0].id;setId(x.scans[0].id);setShowLaunch(false);}
    }catch(e){if(active){setReady(false);setWorkerReason('Worker status could not be refreshed.');setListError(e instanceof Error?e.message:'Worker status unavailable.');}}
    if(active)timer=setTimeout(tick,8000);}
    void tick();return()=>{active=false;c.abort();if(timer)clearTimeout(timer)};
  },[]);
  useEffect(()=>{
    setReport(null);setSelectedPinId('');setLastUpdated('');setLoadError('');setPlaying('');setSelectedArtifact('');setCandidateText(null);setCandidateError('');setBaselineId('');setObservations(null);
    if(!id)return;let active=true;let timer:ReturnType<typeof setTimeout>|undefined;const c=new AbortController();
    async function tick(){let keepPolling=true;try{if(document.visibilityState!=='hidden'){const x=await jsonFetch(api+'/'+encodeURIComponent(id),c.signal);if(active){setReport(x);setLastUpdated(new Date().toISOString());setLoadError('');keepPolling=reportOpen(x.status);}}}catch(e){if(active)setLoadError(e instanceof Error?e.message:'Report unavailable.');}
    if(active&&keepPolling)timer=setTimeout(tick,document.visibilityState==='hidden'?8000:3000);}
    void tick();return()=>{active=false;c.abort();if(timer)clearTimeout(timer)};
  },[id]);
  useEffect(()=>{setBaseline(null);setBaselineError('');if(!baselineId)return;const c=new AbortController();let active=true;
    jsonFetch(api+'/'+encodeURIComponent(baselineId),c.signal).then(x=>{if(active)setBaseline(x)}).catch(e=>{if(active)setBaselineError(e instanceof Error?e.message:'Baseline unavailable.')});
    return()=>{active=false;c.abort()};
  },[baselineId]);
  const p=report?.pins.find(p=>p.id===selectedPinId)??report?.pins[0],pinId=p?.id??'',progress=p?.insights?.conversation?.progress,artifacts=progress?.artifacts??[];
  pinRef.current=pinId;
  const turns=reportTurns(report,pinId),selected=turns[turn-1],counts=evidenceCounts(report),totalPoints=report?.totalPins??report?.pins.length??0;
  const collectorErrorCount=progress?.errorCount??progress?.errors?.length??0;
  const submittedHere=turns.filter(t=>t.submittedAt).length;
  const terminal=progress?.sessionTerminal;
  const sessionSummary=terminal?.state==='FINAL_XML_SAVED'?'Final XML saved':terminal?.state==='ALL_CANDIDATES_SAVED_UNVERIFIED'?'Four candidates saved':terminal?.state==='PARTIAL'?'Capture incomplete':terminal?'Capture ended':'Awaiting session checkpoint';
  const pointIndex=report?.pins.findIndex(x=>x.id===pinId)??-1;
  const modernReport=report?.pins.some(usesFinalXml)??false;
  const modernPoint=usesFinalXml(p)||(!progress&&modernReport);
  const finalFile=finalXmlReceipt(p);
  const fingerprint=useMemo(()=>observationFingerprint(report),[report]);
  const watchKey=JSON.stringify(watchlist);
  const observations=modernReport&&storedObservations?.fingerprint!==fingerprint?null:storedObservations;
  const selectedObservation=modernPoint?receiptObservation(observations,p,turn):observations?.observations.find(o=>o.pinId===pinId&&o.turn===turn);
  useEffect(()=>{
    if(!id||!report||report.id!==id)return;
    if(!counts.candidates&&!counts.finalXml){setObservations(null);setObservationError('');setObservationsBusy(false);return;}
    let active=true;const c=new AbortController();setObservationsBusy(true);setObservationError('');
    fetch(api+'/'+encodeURIComponent(id)+'/observations',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({watchlist:JSON.parse(watchKey)}),signal:c.signal}).then(async r=>{const x=await r.json();if(!r.ok)throw Error(x.error||'Evidence observations unavailable.');if(active)setObservations({...x,fingerprint});}).catch(e=>{if(active)setObservationError(e instanceof Error?e.message:'Evidence observations unavailable.');}).finally(()=>{if(active)setObservationsBusy(false)});
    return()=>{active=false;c.abort()};
  },[id,fingerprint,watchKey,analysisRefresh]);
  const selectedFiles=turnArtifacts(artifacts,turn),screens=selectedFiles.filter(a=>a.contentType==='image/png'),xmlFiles=selectedFiles.filter(a=>a.contentType==='application/xml');
  const screenshot=screens.find(a=>a.name===selectedArtifact)??screens.at(-1);
  const videoFiles=artifacts.filter(a=>a.contentType==='video/mp4'),candidate=selectedFiles.find(a=>a.name==='t0'+turn+'.copy_candidate.txt');
  const candidateHash=useRef(candidate?.sha256);candidateHash.current=candidate?.sha256;
  const video=playing==='screenshot'?undefined:videoFiles.find(a=>a.name===playing)??videoFiles[0];
  const activeScan=scans.find(s=>reportOpen(s.status));
  const receiptUrl=(a:Pick<ConversationReceipt,'name'|'sha256'>,pointId=pinId)=>api+'/'+encodeURIComponent(id)+'/artifact?'+new URLSearchParams({pinId:pointId,name:a.name,sha256:a.sha256}).toString();
  const finalHref=finalFile?receiptUrl(finalFile):null;
  const finalXmlTable=modernReport&&report&&p?<FinalXmlPointTable report={report} point={p} data={observations} receiptHref={finalHref} onTurn={chooseTurn}/>:null;
  const compare=report&&baseline?compareConversationReports(report,baseline):null;
  const modernBaseline=baseline?.pins.some(usesFinalXml)??false;
  const compareFields=modernReport!==modernBaseline?['submitted','matchedPrompts','videos','files','errors'] as const
    :modernReport?['submitted','repliesObserved','repliesArchived','finalXml','matchedPrompts','videos','files','errors'] as const
    :['submitted','candidates','matchedPrompts','screenshots','xml','videos','files','errors'] as const;
  useEffect(()=>{setSelectedArtifact('');setPlaying('')},[id,pinId,turn]);
  useEffect(()=>{setCandidateText(null);setCandidateError('')},[id,pinId,turn,candidate?.sha256]);
  async function loadCandidate(){
    if(!candidate)return;setCandidateError('');
    const turnAt=turn,idAt=id,pinAt=pinId,hashAt=candidate.sha256;
    try{const x=await jsonFetch(receiptUrl(candidate)+'&preview=1');if(selectedIdRef.current===idAt&&turnRef.current===turnAt&&pinRef.current===pinAt&&candidateHash.current===hashAt&&x.name==='t0'+turnAt+'.copy_candidate.txt')setCandidateText(x.text);}
    catch(e){if(selectedIdRef.current===idAt&&turnRef.current===turnAt&&pinRef.current===pinAt&&candidateHash.current===hashAt)setCandidateError(e instanceof Error?e.message:'Candidate unavailable.');}
  }
  function chooseRun(next:string){selectedIdRef.current=next;setId(next);setReport(null);setObservations(null);setSelectedPinId('');setTurn(1);setTab('overview');setShowLaunch(false);router.replace('/admin/ai-conversations'+(next?'?scanId='+encodeURIComponent(next):''));}
  function chooseTurn(t:number){turnRef.current=t;setTurn(t);setSelectedArtifact('');setCandidateText(null);setCandidateError('');}
  function choosePoint(next:string,t=turn){setSelectedPinId(next);pinRef.current=next;chooseTurn(t);setPlaying('');}
  function openReceipt(next:string,t=turn){choosePoint(next,t);if(window.matchMedia('(min-width: 1100px)').matches)inspector.current?.scrollIntoView({behavior:'smooth',block:'nearest'});}
  function useCurrentSetup(){if(!report||!p)return;setBusiness(report.targetBusiness);setLat(String(report.centerLat??p.lat));setLng(String(report.centerLng??p.lng));setPrompts(turns.map(t=>t.prompt??''));setShowLaunch(true);}
  function applyWatchlist(){const names=watchlistText.split('\n').map(x=>x.trim()).filter(Boolean);if(names.length>7||names.some(x=>x.length>100||!phraseKey(x))){setWatchlistError('Enter up to seven names, one per line, no longer than 100 characters each.');return;}setWatchlist([...new Map(names.map(n=>[phraseKey(n),n])).values()]);setWatchlistError('');setObservations(null);setAnalysisRefresh(x=>x+1);}
  async function launch(){
    if(!ready||!supportedPoints.includes(pointCount)||busy||launching.current||activeScan)return;
    if(!business.trim()||prompts.some(x=>!x.trim()||x.trim().length>200)||!lat.trim()||!lng.trim()||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lng))){setError('Enter a business, four prompts, and finite coordinates.');return}
    setBusy(true);launching.current=true;setError('');
    const payload=JSON.stringify({prompts:prompts.map(x=>x.trim()),targetBusiness:business.trim(),centerLat:Number(lat),centerLng:Number(lng),pointCount,...(pointCount===16?{shape:'balance',radiusMiles}:{})});
    if(requestRef.current?.payload!==payload)requestRef.current={payload,key:crypto.randomUUID()};
    try{const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':requestRef.current.key},body:payload});const x=await r.json();
      if(!r.ok||typeof x.scanId!=='string')throw Error(x.error||'Scan not started');
      requestRef.current=null;chooseRun(x.scanId);
    }catch(e){setError(e instanceof Error?e.message:'Launch failed')}finally{setBusy(false);launching.current=false;}
  }
  const metrics=[
    {label:'Turns submitted',value:report?String(counts.submitted):'—',unit:report?'/ '+totalPoints*4:undefined,context:'Across all requested points',detail:'Recorded submission checkpoints'},
    modernReport?{label:'Replies observed',value:String(counts.repliesObserved),unit:'/ '+totalPoints*4,context:'Live reply checkpoints',detail:counts.repliesArchived+' additional replies established from XML'}:{label:'Answer candidates',value:report?String(counts.candidates):'—',unit:report?'/ '+totalPoints*4:undefined,context:'Stored clipboard candidates',detail:'Semantic verification required'},
    modernReport?{label:'Final XML archives',value:String(counts.finalXml),unit:'/ '+totalPoints,context:'Points with a saved final XML',detail:'Select a point to open its XML'}:{label:'Points with evidence',value:report?String(report.pins.filter(p=>p.insights?.conversation?.progress?.artifacts.length).length):'—',unit:report?'/ '+totalPoints:undefined,context:'At least one validated receipt',detail:'Select a point to inspect its receipts'},
    {label:'Recordings available',value:report?String(counts.videos):'—',unit:undefined,context:'Validated video segments',detail:'Inspect the original phone session'},
  ];
  const headings:Record<Section,{title:string;description:string}>={
    overview:{title:'Conversation visibility map',description:'The requested test location and the evidence state of each turn.'},
    lifecycle:{title:'Conversation lifecycle',description:modernReport?'Phone checkpoints and reply text captured for the selected point.':'Observed submissions, exact prompt matches and candidate coverage. Verified named, featured and cited signals are separate.'},
    competition:{title:'Competitor intelligence',description:modernReport?'Business and competitor names found in captured replies, by turn and point.':'Compare literal name occurrences in readable candidate text, with a separate denominator for each turn.'},
    sources:{title:'AI source intelligence',description:modernReport?'Original XML receipts for each point in the scan.':'Explicit links found in readable candidates, grouped by domain and page.'},
    optimization:{title:'Conversation continuity',description:'Follow the tracked business through the question chain. Metrics below describe literal text observations.'},
    retests:{title:'Matched retest comparison',description:'Compare only identical requested coordinates, business and four-turn question chain.'},
    evidence:{title:'Evidence and recordings',description:modernReport?'Final conversation XML and original recordings for the selected point.':'Immutable verified files received from the device. Clipboard content is not a verified answer.'},
  };
  const captureWarning=report&&!reportOpen(report.status)&&counts.files===0?'No device evidence was retrieved. Recommendation, ranking, citation and conversion metrics are unavailable.':p?.status==='FAILED'?'Capture at this point ended before completion. Open Evidence to inspect the available receipts.':null;
  return <div className={'report-workspace '+styles.work+(executive?' '+styles.exec:'')}>
    <header className="report-header">
      <div className="report-title-block">
        <div className="report-eyebrow"><Crosshair size={13}/> STAKEOUT <span>/</span> AI CONVERSION INTELLIGENCE <span className={'report-state report-state-'+(report?.status??'preview').toLowerCase()}>{report?.status.toLowerCase()??'Admin test'}</span></div>
        <h1>{report?.targetBusiness??'AI Conversion Intelligence'}</h1>
        <div className="report-query"><Search size={14}/><strong>{report?.keyword??'Four-turn conversation scan'}</strong>{p&&<><span className="report-divider"/>{p.city}, {p.stateCode}</>}<span className="report-divider"/>{totalPoints||pointCount} points · 4 turns</div>
      </div>
      <div className={'report-actions '+styles.actions}>
        <Link className="report-button" href="/demo/ai-conversation?points=16"><MapPin size={14}/> Plan 16-point scan</Link>
        <button type="button" className="report-button" aria-pressed={executive} onClick={()=>{setExecutive(v=>!v);setTab('overview')}}><FileText size={14}/>{executive?'Analyst view':'Executive view'}</button>
        <button type="button" className="report-button" onClick={()=>window.print()}><FileText size={14}/> Print report</button>
        <button type="button" className="report-button report-button-primary" onClick={()=>setShowLaunch(v=>!v)}>{showLaunch?'Close setup':'Scan setup'}</button>
      </div>
    </header>
    <div className="report-snapshot"><span><span className="report-snapshot-dot"/>{report?.createdAt?new Date(report.createdAt).toLocaleString():'No scan selected'}</span><span><Smartphone size={12}/> Google app · Mobile network requested</span><span>{ready?'Worker configuration ready':workerReason||'Conversation worker is not ready.'}</span><span>Admin pilot · no credit charge</span></div>
    <div className={styles.controls}>
      <label htmlFor="conversation-run" className={styles.statusline}>Scan</label>
      <select id="conversation-run" className={styles.select} value={id} onChange={e=>chooseRun(e.target.value)}><option value="">Select a conversation</option>{id&&!scans.some(s=>s.id===id)&&<option value={id}>Selected run</option>}{scans.map(s=><option key={s.id} value={s.id}>{s.keyword} · {s.status} · {new Date(s.createdAt).toLocaleString()}</option>)}</select>
      {activeScan&&activeScan.id!==id&&<button type="button" className="report-button" onClick={()=>chooseRun(activeScan.id)}>Open active scan <ArrowUpRight size={12}/></button>}
      <span className={styles.statusline} role="status">{loadError?'Showing last received report · update failed':reportOpen(report?.status)?'Live · updates every 3 seconds':report?'Stored evidence':'Awaiting report'}{lastUpdated&&' · updated '+new Date(lastUpdated).toLocaleTimeString()}</span>
    </div>
    {(listError||loadError)&&<p className={styles.warning} role="alert">{listError||loadError}</p>}
    {report&&report.id===id&&<ConversationInvestigator key={report.id} report={report} watchlist={watchlist}
      onInspectPoint={(point,selectedTurn)=>{
      choosePoint(point,selectedTurn);setExecutive(false);setTab('overview');
      requestAnimationFrame(()=>inspector.current?.scrollIntoView({behavior:'smooth',block:'center'}));
    }}/>}
    {listLoaded&&!id&&!scans.length&&!listError&&<ConversationInvestigatorEmpty/>}
    {showLaunch&&<section className={styles.panel} aria-label="Scan setup"><div className={styles.panelHeading}><div><span className={styles.kicker}>NEXT RUN</span><h3>Launch a conversation scan</h3></div>{report&&<button type="button" className="report-button" onClick={useCurrentSetup}>Use this business and question chain</button>}</div><p className={styles.note}>Choose 1, 9 or 16 points. The 16-point balanced layout uses the center plus 15 surrounding points; the map planner shows the exact locations. One active scan at a time.</p>
      <form className={styles.launchForm} onSubmit={e=>{e.preventDefault();void launch()}}><div className={styles.fieldGrid}>
        <label>Point count<select className={styles.select} value={pointCount} onChange={e=>setPointCount(Number(e.target.value))}>{[1,9,16].map(n=><option value={n} key={n}>{n} {n===1?'point':'points'}{!supportedPoints.includes(n)?' · worker not ready':''}</option>)}</select></label>
        {pointCount===16&&<label>Radius (miles)<input className={styles.input} type="number" min="0.1" max="30" step="0.1" required value={radiusMiles} onChange={e=>setRadiusMiles(Number(e.target.value))}/></label>}
        <label>Tracked business<input className={styles.input} required maxLength={200} value={business} onChange={e=>setBusiness(e.target.value)}/></label>
        <label>Latitude<input className={styles.input} required type="number" step="any" value={lat} onChange={e=>setLat(e.target.value)}/></label>
        <label>Longitude<input className={styles.input} required type="number" step="any" value={lng} onChange={e=>setLng(e.target.value)}/></label>
        {prompts.map((v,i)=><label key={i}>T{i+1} prompt<input className={styles.input} required maxLength={200} value={v} onChange={e=>setPrompts(a=>a.map((x,j)=>i===j?e.target.value:x))}/></label>)}
      </div><div className={styles.controls}><button className="report-button report-button-primary" disabled={!ready||!supportedPoints.includes(pointCount)||busy||!!activeScan} type="submit">{busy?'Submitting…':'Start '+pointCount+'-point scan'}</button><span className={styles.note}>{activeScan?'A scan is already running.':!ready?workerReason||'Conversation worker is not ready.':!supportedPoints.includes(pointCount)?'Waiting for a worker that supports '+pointCount+' points.':pointCount===9?'3 × 3 grid · one-mile spacing.':'Four prompts run at each requested location.'}</span></div>{error&&<p role="alert" className={styles.warning}>{error}</p>}</form>
    </section>}
    <section className={metricStyles.strip} aria-label="Conversation summary"><dl className={metricStyles.metrics}>{metrics.map(m=><div className={metricStyles.metric} key={m.label}><dt className={metricStyles.label}>{m.label}</dt><dd className={metricStyles.value}>{m.value}{m.unit&&<span className={metricStyles.unit}>{m.unit}</span>}</dd><dd className={metricStyles.context}>{m.context}</dd><dd className={metricStyles.detail}>{m.detail}</dd></div>)}</dl></section>
    <div className="report-layout">
      <aside className={'report-rail '+styles.rail} aria-label="Scan explorer">
        <div className="report-rail-heading">Scan explorer</div>
        <div className="report-navigation">{sections.map(({id:section,label,Icon})=><button type="button" key={section} aria-current={tab===section?'page':undefined} onClick={()=>setTab(section)}><Icon size={16}/>{label}{tab===section&&<ChevronRight size={12} className="report-nav-arrow"/>}</button>)}</div>
        <div className="report-layer-controls"><div className="report-rail-heading">Map layers</div><label htmlFor="conversation-census">Neighborhood context</label><select id="conversation-census" className={styles.select} value={metric} disabled={!CENSUS_VINTAGE} onChange={e=>setMetric(e.target.value as CensusMetric)}><option value="off">Off</option>{Object.entries(METRICS).map(([k,v])=><option value={k} key={k}>{v.label}</option>)}</select><p className={styles.note}>Census area estimates are not audience or lead observations.</p></div>
        <div className="report-rail-foot"><ShieldCheck size={17}/><p>Receipt-backed telemetry</p><span>{counts.files} validated files<br/>{counts.errors} collector errors</span></div>
      </aside>
      <main className="report-content">
        {captureWarning&&<p className={styles.warning} role="status">{captureWarning}</p>}
        <div className={styles.pointControls}><div><label htmlFor="conversation-point">Inspect point</label><select id="conversation-point" className={styles.select} value={pinId} disabled={!report?.pins.length} onChange={e=>choosePoint(e.target.value)}>{!report?.pins.length&&<option value="">No point selected</option>}{report?.pins.map((point,i)=><option value={point.id} key={point.id}>Point {String(i+1).padStart(2,'0')} · {point.status}</option>)}</select></div><span className={styles.statusline}>{p?submittedHere+' / 4 prompts submitted at this point':''}</span><div className={styles.analysisStatus} role="status">{observationError?<><span>Text analysis update failed{observations?' · showing previous observations':''}</span><button type="button" className={styles.link} onClick={()=>setAnalysisRefresh(x=>x+1)}>Retry</button></>:observationsBusy?(counts.finalXml?'Reading final XML…':'Reading candidate evidence…'):observations?'Text observations · '+new Date(observations.generatedAt).toLocaleTimeString():(counts.finalXml||counts.candidates)?'Awaiting text analysis':modernReport?'Awaiting final XML':'Awaiting readable candidates'}</div></div>
        {observationError&&<p className={styles.warning}>{observationError}</p>}
        <div className={styles.turns} aria-label="Select conversation turn">{turns.map(t=><button type="button" key={t.turn} aria-pressed={turn===t.turn} onClick={()=>chooseTurn(t.turn)}><b>T{t.turn} · {t.turn===1?'INITIAL SEARCH':'FOLLOW-UP'}</b><strong>{t.prompt??'No prompt recorded'}</strong><small data-state={t.state}>{TURN_STATES[t.state]??'Unknown'}</small></button>)}</div>
        {tab==='overview'&&<div className="report-map-workspace">
          <section className="report-map-column" aria-label="Conversation map">
            <div className="report-section-heading"><div><span className="report-section-number">01</span><h2>{headings.overview.title}</h2></div><span>{totalPoints} requested {totalPoints===1?'point':'points'} · T{turn}</span></div>
            <div className="report-map-context"><span>Query <strong>{selected.prompt??'—'}</strong></span><span>Click a point to inspect its receipt</span></div>
            <div className="report-map-toolbar"><div role="group" aria-label="Selected turn">{turns.map(t=><button key={t.turn} type="button" aria-pressed={turn===t.turn} onClick={()=>chooseTurn(t.turn)}>T{t.turn}</button>)}</div></div>
            {p?<ReportMap report={report!} pinId={pinId} turn={turn} metric={metric} onPoint={openReceipt}/>:<div className={'report-map-canvas '+styles.empty} style={{padding:20}}><strong>No test selected</strong><p className={styles.note}>Choose a stored conversation or launch a new test.</p></div>}
            <div className="report-map-context"><span>{p?coordinate(p):'No coordinates'}</span><span>Requested location · Google location not verified</span></div>
          </section>
          <aside ref={inspector} className={'report-map-inspector '+receiptStyles.inspector}>
            <div className={receiptStyles.header}><h2>Point receipt</h2><span className={receiptStyles.pointCount}>{p?(pointIndex+1)+' of '+totalPoints:'—'}</span></div>
            <div className={receiptStyles.pointHeading}><h3>Point {String(pointIndex+1).padStart(2,'0')} · T{turn}</h3></div>
            <p className={receiptStyles.business}><span>Tracked business</span>{report?.targetBusiness??'—'}</p>
            <dl className={receiptStyles.metrics}><div><dt>Name in text</dt><dd data-compact="true">{selectedObservation?.mentions?.[0]===true?'Present':modernPoint?'Unknown':selectedObservation?.mentions?.[0]===false?'Absent':'—'}</dd><small>{modernPoint?'Captured reply text':'Unverified candidate'}</small></div><div><dt>Recommendation</dt><dd data-compact="true">—</dd><small>Not verified</small></div><div><dt>Capture</dt><dd data-compact="true">{TURN_STATES[selected.state]??'Unknown'}</dd></div></dl>
            {modernPoint&&<div className={styles.panel}>
              {selectedObservation?.state==='XML_REPLY'&&selectedObservation.finalXml?.excerpt&&<p className={styles.candidate}>{selectedObservation.finalXml.excerpt}</p>}
              {selectedObservation?.state==='UNAVAILABLE'&&selectedObservation.reason&&<p className={styles.note}>{selectedObservation.reason}</p>}
              {finalHref?<a className={styles.link} href={finalHref} target="_blank" rel="noreferrer">Open final conversation XML</a>:<p className={styles.note}>Final XML unavailable for this point.</p>}
            </div>}
            <div className={receiptStyles.recording}>
              {video?<video controls preload="metadata" key={pinId+':'+video.name} src={receiptUrl(video)}/>:screenshot?<img key={pinId+':'+screenshot.name+':'+screenshot.sha256} className={styles.previewImage} src={receiptUrl(screenshot)} alt={'Captured phone screenshot, turn '+turn}/>:<div className={receiptStyles.videoPlaceholder}><span className={receiptStyles.playIcon}><Play size={20}/></span><strong>{reportOpen(report?.status)?'Awaiting validated recording':'No validated recording available'}</strong><span>Video and UI XML are captured for this session</span></div>}
            </div>
            {videoFiles.length>0&&<><select className={styles.select+' '+styles.screenshotSelect} aria-label="Recording segment" value={playing==='screenshot'?'screenshot':video?.name??''} onChange={e=>setPlaying(e.target.value)}>{videoFiles.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}{screens.length>0&&<option value="screenshot">Show archived screenshot</option>}</select><p className={styles.note}>Session recordings can span multiple turns.</p></>}
            {screens.length>1&&<select className={styles.select+' '+styles.screenshotSelect} aria-label="Screenshot" value={screenshot?.name??''} onChange={e=>{setSelectedArtifact(e.target.value);setPlaying('screenshot')}}>{screens.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select>}
            <dl className={receiptStyles.context}><div><dt><MapPin size={15}/></dt><dd>{p?p.city+', '+p.stateCode:'—'}<small>{p?coordinate(p,5):'Requested coordinates unavailable'}</small></dd></div><div><dt><Search size={15}/></dt><dd>{selected.prompt??'—'}<small>{selected.submittedAt??'No submit checkpoint'}</small></dd></div><div><dt><Smartphone size={15}/></dt><dd>{sessionSummary}<small>{terminal?.at??'Google app'}</small></dd></div></dl>
            <button type="button" className={receiptStyles.receiptButton} onClick={()=>{setExecutive(false);setTab('evidence')}}>Inspect all receipts <ChevronRight size={14}/></button>
          </aside>
          <div className={'report-map-tracker '+styles.stack}><div className={styles.panelGrid}><CoverageChart report={report} onTurn={chooseTurn}/>{modernReport?<FinalXmlMentions report={report} data={observations}/>:<MentionChart data={observations}/>}</div>{finalXmlTable}{!modernReport&&<LoopMetrics data={observations}/>}<CaptureMatrix report={report} pinId={pinId} turn={turn} data={observations} onSelect={openReceipt}/></div>
        </div>}
        {tab!=='overview'&&<section className="report-standalone-panel">
          <div className="report-view-heading"><span className="report-section-number">{String(sections.findIndex(s=>s.id===tab)+1).padStart(2,'0')}</span><div><h2>{headings[tab].title}</h2><p>{headings[tab].description}</p></div></div>
          {tab==='lifecycle'&&modernPoint&&finalXmlTable}
          {tab==='lifecycle'&&!modernPoint&&<><div className={styles.panel+' '+styles.tableScroll}><table className={styles.table}><thead><tr><th>Turn / prompt</th><th>Submission UTC</th><th>Prompt match</th><th>Candidate status</th><th>Receipts</th></tr></thead><tbody>{turns.map(t=><tr key={t.turn}><td><button type="button" className={styles.link} onClick={()=>chooseTurn(t.turn)}>T{t.turn}</button><br/>{t.prompt??'—'}</td><td>{t.submittedAt??'—'}</td><td>{t.exactPromptMatch===null?'Unknown':t.exactPromptMatch?'Exact':'Mismatch'}</td><td>{TURN_STATES[t.state]??'Unknown'}{t.candidateReview&&<><br/><small>{t.candidateReview.replaceAll('_',' ')}</small></>}</td><td>{turnArtifacts(artifacts,t.turn).length}</td></tr>)}</tbody></table></div><div className={styles.panel}><h3>T{turn} · answer candidate</h3>{candidate?<><button className="report-button" onClick={()=>void loadCandidate()}>Read raw candidate</button>{candidateText!==null&&<pre className={styles.candidate}>{candidateText}</pre>}{candidateError&&<p className={styles.warning}>{candidateError}</p>}<p className={styles.note}>Unverified clipboard text. Charts describe literal names and links in this text, not recommendation intent.</p></>:<p className={styles.note}>No candidate receipt for this turn.</p>}</div></>}
          {tab==='competition'&&<div className={styles.stack}><section className={styles.panel}><div className={styles.panelHeading}><div><span className={styles.kicker}>WATCHLIST</span><h3>Track competitors by name</h3></div><span className={styles.badge}>{watchlist.length} of 7 names</span></div><p className={styles.note}>The tracked business is included automatically. Add one exact business name per line.</p><form onSubmit={e=>{e.preventDefault();applyWatchlist()}} className={styles.watchlist}><label htmlFor="competitor-names" className={styles.srOnly}>Competitor names, one per line</label><textarea id="competitor-names" className={styles.input} rows={3} maxLength={710} value={watchlistText} onChange={e=>setWatchlistText(e.target.value)} placeholder="Business name, one per line"/><button type="submit" className="report-button report-button-primary">Update comparison</button></form>{watchlistError&&<p className={styles.warning} role="alert">{watchlistError}</p>}</section>{modernReport?<><FinalXmlMentions report={report} data={observations}/>{finalXmlTable}</>:<MentionChart data={observations} showAll/>}<CaptureMatrix report={report} pinId={pinId} turn={turn} data={observations} onSelect={(p,t)=>{choosePoint(p,t);setTab('lifecycle')}}/></div>}
          {tab==='sources'&&(modernReport?<div className={styles.panel+' '+styles.tableScroll}>
            <h3>Final conversation receipts</h3>
            <table className={styles.table}><thead><tr><th>Point</th><th>Coordinates</th><th>Final XML</th></tr></thead><tbody>
              {report?.pins.map((point,index)=>{
                const file=finalXmlReceipt(point);
                return <tr key={point.id}><th>Point {index+1}</th><td>{coordinate(point,5)}</td><td>{file?<a className={styles.link} href={receiptUrl(file,point.id)} target="_blank" rel="noreferrer">Open final conversation XML</a>:'Unavailable'}</td></tr>;
              })}
            </tbody></table>
          </div>:<SourceLedger data={observations}/>)}
          {tab==='optimization'&&modernReport&&finalXmlTable}
          {tab==='optimization'&&!modernReport&&<div className={styles.stack}><LoopMetrics data={observations}/><OpeningPassageTable data={observations} totalPoints={totalPoints}/><MentionChart data={observations}/><section className={styles.panel}><h3>Outcomes still require separate evidence</h3><p className={styles.note}>Contact readiness, recommendation intent, calls and bookings are not measured by these clipboard observations. Review the original phone evidence before interpreting a name occurrence as a recommendation.</p></section></div>}
          {tab==='retests'&&<div className={styles.panel}><div className={styles.retestControls}><label htmlFor="conversation-baseline">Baseline run</label><select id="conversation-baseline" className={styles.select} value={baselineId} onChange={e=>setBaselineId(e.target.value)}><option value="">Choose a previous test</option>{scans.filter(s=>s.id!==id).map(s=><option key={s.id} value={s.id}>{s.keyword} · {s.status} · {new Date(s.createdAt).toLocaleString()}</option>)}</select></div>{baselineError&&<p className={styles.warning}>{baselineError}</p>}{compare?<>{!compare.comparable?<p className={styles.warning}>{compare.reasons.join(' ')}</p>:<><p className={styles.note}>Matched planned location and question chain. Search surface, observed location and recommendations are not yet verified.</p><table className={styles.table}><thead><tr><th>Receipt coverage</th><th>Baseline</th><th>Current</th><th>Delta</th></tr></thead><tbody>{compareFields.map(k=><tr key={k}><th>{k==='repliesObserved'?'Live reply checkpoints':k==='repliesArchived'?'Replies established from XML':k==='finalXml'?'Final XML archives':k}</th><td>{compare.previous[k]}</td><td>{compare.current[k]}</td><td>{compare.current[k]-compare.previous[k]}</td></tr>)}</tbody></table><p className={styles.note}>Semantic improvement: not measured.</p></>}</>:<p className={styles.note}>Select a separate completed or failed run for a matched evidence-coverage comparison.</p>}</div>}
          {tab==='evidence'&&<><div className={styles.panelGrid}><div className={styles.panel}><h3>Original recordings</h3>{videoFiles.length?videoFiles.map(a=><div key={pinId+':'+a.name} style={{marginBottom:12}}><video controls preload="none" className={styles.previewImage} src={receiptUrl(a)}/><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a></div>):<p className={styles.note}>No validated video segments received.</p>}{progress?.recordingTerminal&&<p className={styles.note}>Recorder: {progress.recordingTerminal.reason} · {progress.recordingTerminal.completed} completed · {progress.recordingTerminal.failed} failed.</p>}</div><div className={styles.panel}><h3>{modernPoint?'Final conversation XML':`T${turn} UI evidence`}</h3>{modernPoint?<>{finalHref&&finalFile?<><a className={styles.link} href={finalHref} target="_blank" rel="noreferrer">Open final conversation XML</a><small className={styles.cellNote}>{finalFile.at} · {(finalFile.bytes/1024).toFixed(1)} KB</small></>:<p className={styles.note}>Final XML unavailable for this point.</p>}</>:<><p className={styles.note}>Current captures use session video and UI XML. Screenshots are optional historical receipts.</p>{xmlFiles.length?<ul className={styles.xmlList}>{xmlFiles.map(a=><li key={pinId+':'+a.name}><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a><small className={styles.cellNote}>{a.at} · {(a.bytes/1024).toFixed(1)} KB</small></li>)}</ul>:<p className={styles.note}>No validated UI XML received for this turn.</p>}</>}{screenshot&&<details><summary className={styles.link}>Archived screenshots · {screens.length}</summary><img key={pinId+':'+screenshot.name+':'+screenshot.sha256} className={styles.previewImage} src={receiptUrl(screenshot)} alt={'Archived phone screenshot for turn '+turn}/><select className={styles.select+' '+styles.screenshotSelect} value={screenshot.name} onChange={e=>setSelectedArtifact(e.target.value)} aria-label="Select archived screenshot">{screens.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select></details>}</div></div><div className={styles.panel+' '+styles.tableScroll}><h3>Artifact ledger · {artifacts.length} validated files</h3><table className={styles.table}><thead><tr><th>File</th><th>Size</th><th>Captured UTC</th><th>SHA-256</th></tr></thead><tbody>{artifacts.map(a=><tr key={a.name}><td><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a></td><td>{(a.bytes/1024).toFixed(1)} KB</td><td>{a.at}</td><td title={a.sha256}>{a.sha256?.slice(0,16)}…</td></tr>)}</tbody></table>{!artifacts.length&&<p className={styles.note}>No files received yet.</p>}{collectorErrorCount>0&&<p className={styles.warning}>The collector reported {collectorErrorCount} {collectorErrorCount===1?'error':'errors'} at this point. Only validated files are listed.</p>}</div></>}
        </section>}
      </main>
    </div>
    <footer className="report-footer"><span>Stakeout Search / AI conversion intelligence</span><span>Receipt-backed observations · admin pilot · semantic verification pending</span></footer>
  </div>;
}
