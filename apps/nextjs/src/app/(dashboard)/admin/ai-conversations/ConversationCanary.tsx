'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { LayoutDashboard, Crosshair, Search, MapPin, ShieldCheck, Sparkles, UsersRound, Globe2, Video, RotateCcw, FileText, ChevronRight, Smartphone, Play, ArrowUpRight, SlidersHorizontal } from 'lucide-react';
import { reportTurns, turnArtifacts, evidenceCounts, compareConversationReports, reportOpen, TURN_STATES, type ConversationReport, type ConversationScanSummary } from '@/lib/conversationReport';
import { CENSUS_VINTAGE, METRICS, type CensusMetric } from '@/lib/censusLayer';
import type { ConversationReceipt } from '@stakeout/core/conversationCapture';
import '@/components/report-workspace.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import metricStyles from '@/components/ReportMetricsStrip.module.css';
import receiptStyles from '@/components/ReportPointInspector.module.css';
import styles from './ConversationReport.module.css';
import ConversationAnalytics from './ConversationAnalytics';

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
function UnknownPanels({labels,detail}:{labels:string[];detail:string}){
  return <div className={styles.panelGrid}>{labels.map(label=><section className={styles.panel+' '+styles.empty} key={label}><h3>{label}</h3><strong>Not measured</strong><p className={styles.note}>{detail}</p></section>)}</div>;
}
export default function ConversationCanary({initialId=''}:{initialId?:string}){
  const router=useRouter();
  const [ready,setReady]=useState(false),[scans,setScans]=useState<ConversationScanSummary[]>([]);
  const [id,setId]=useState(initialId),[report,setReport]=useState<ConversationReport|null>(null);
  const [error,setError]=useState(''),[loadError,setLoadError]=useState(''),[listError,setListError]=useState('');
  const [tab,setTab]=useState<Section>('overview'),[turn,setTurn]=useState(1),[executive,setExecutive]=useState(false);
  const [metric,setMetric]=useState<CensusMetric>(CENSUS_VINTAGE?'income':'off');
  const [selectedArtifact,setSelectedArtifact]=useState(''),[playing,setPlaying]=useState('');
  const [candidateText,setCandidateText]=useState<string|null>(null),[candidateError,setCandidateError]=useState('');
  const [baselineId,setBaselineId]=useState(''),[baseline,setBaseline]=useState<ConversationReport|null>(null),[baselineError,setBaselineError]=useState('');
  const [prompts,setPrompts]=useState(['','','','']),[business,setBusiness]=useState(''),[lat,setLat]=useState(''),[lng,setLng]=useState('');
  const [pointCount,setPointCount]=useState<1|9>(1),[pinId,setPinId]=useState('');
  const [busy,setBusy]=useState(false),[showLaunch,setShowLaunch]=useState(!initialId);
  const requestRef=useRef<{payload:string;key:string}|null>(null),launching=useRef(false),selectedIdRef=useRef(id),turnRef=useRef(turn);
  selectedIdRef.current=id;turnRef.current=turn;
  const inspector=useRef<HTMLElement>(null);
  useEffect(()=>{
    let active=true;let timer:ReturnType<typeof setTimeout>|undefined;const c=new AbortController();
    async function tick(){try{
      const x=await jsonFetch(api,c.signal);if(!active)return;
      setReady(x.ready===true);setScans(Array.isArray(x.scans)?x.scans:[]);setListError('');
      if(!selectedIdRef.current&&x.scans?.length){selectedIdRef.current=x.scans[0].id;setId(x.scans[0].id);setShowLaunch(false);}
    }catch(e){if(active){setReady(false);setListError(e instanceof Error?e.message:'Worker status unavailable.');}}
    if(active)timer=setTimeout(tick,8000);}
    void tick();return()=>{active=false;c.abort();if(timer)clearTimeout(timer)};
  },[]);
  useEffect(()=>{
    setReport(null);setLoadError('');setPlaying('');setSelectedArtifact('');setCandidateText(null);setCandidateError('');setBaselineId('');
    if(!id)return;let active=true;let timer:ReturnType<typeof setTimeout>|undefined;const c=new AbortController();
    async function tick(){try{const x=await jsonFetch(api+'/'+encodeURIComponent(id),c.signal);if(active){setReport(x);setLoadError('');}}catch(e){if(active)setLoadError(e instanceof Error?e.message:'Report unavailable.');}
    if(active)timer=setTimeout(tick,3000);}
    void tick();return()=>{active=false;c.abort();if(timer)clearTimeout(timer)};
  },[id]);
  useEffect(()=>{setBaseline(null);setBaselineError('');if(!baselineId)return;const c=new AbortController();let active=true;
    jsonFetch(api+'/'+encodeURIComponent(baselineId),c.signal).then(x=>{if(active)setBaseline(x)}).catch(e=>{if(active)setBaselineError(e instanceof Error?e.message:'Baseline unavailable.')});
    return()=>{active=false;c.abort()};
  },[baselineId]);
  const p=report?.pins.find(p=>p.id===pinId)??report?.pins[0],progress=p?.insights?.conversation?.progress,artifacts=progress?.artifacts??[];
  const turns=reportTurns(report,p?.id),selected=turns[turn-1],counts=evidenceCounts(report);
  const pointIndex=report?.pins.findIndex(x=>x.id===p?.id)??-1;
  const total=report?.pins.length??0;
  const selectedFiles=turnArtifacts(artifacts,turn),screens=selectedFiles.filter(a=>a.contentType==='image/png');
  const screenshot=screens.find(a=>a.name===selectedArtifact)??screens.at(-1);
  const videoFiles=artifacts.filter(a=>a.contentType==='video/mp4'),candidate=selectedFiles.find(a=>a.name==='t0'+turn+'.copy_candidate.txt');
  const video=videoFiles.find(a=>a.name===playing);
  const activeScan=scans.find(s=>reportOpen(s.status));
  const receiptUrl=(a:ConversationReceipt)=>api+'/'+encodeURIComponent(id)+'/artifact?pinId='+encodeURIComponent(p?.id??'')+'&name='+encodeURIComponent(a.name);
  const compare=report&&baseline?compareConversationReports(report,baseline):null;
  const activePinRef=useRef(p?.id);activePinRef.current=p?.id;
  useEffect(()=>{setCandidateText(null);setCandidateError('');setPlaying('');setSelectedArtifact('')},[p?.id]);
  useEffect(()=>{setCandidateText(null);setCandidateError('')},[turn,p?.id,candidate?.name,candidate?.sha256]);
  async function loadCandidate(){
    if(!candidate)return;setCandidateError('');
    const turnAt=turn,idAt=id,pinAt=p?.id;
    try{const x=await jsonFetch(receiptUrl(candidate)+'&preview=1');if(selectedIdRef.current===idAt&&turnRef.current===turnAt&&activePinRef.current===pinAt&&x.name==='t0'+turnAt+'.copy_candidate.txt')setCandidateText(x.text);}
    catch(e){if(selectedIdRef.current===idAt&&turnRef.current===turnAt&&activePinRef.current===pinAt)setCandidateError(e instanceof Error?e.message:'Candidate unavailable.');}
  }
  function chooseRun(next:string){selectedIdRef.current=next;setId(next);setPinId('');setTurn(1);setTab('overview');setShowLaunch(false);router.replace('/admin/ai-conversations'+(next?'?scanId='+encodeURIComponent(next):''));}
  function chooseTurn(t:number){setTurn(t);setSelectedArtifact('');setCandidateText(null);setCandidateError('');}
  function openReceipt(next:string){setPinId(next);inspector.current?.scrollIntoView({behavior:'smooth',block:'nearest'});}
  function repeatGrid(){if(!report||!p)return;setBusiness(report.targetBusiness);setPrompts(turns.map(t=>t.prompt??''));setLat(String(report.centerLat??p.lat));setLng(String(report.centerLng??p.lng));setPointCount(9);setShowLaunch(true);}
  async function launch(){
    if(!ready||busy||launching.current||activeScan)return;
    if(!business.trim()||prompts.some(x=>!x.trim()||x.trim().length>200)||!lat.trim()||!lng.trim()||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lng))){setError('Enter a business, four prompts, and finite coordinates.');return}
    setBusy(true);launching.current=true;setError('');
    const payload=JSON.stringify({prompts:prompts.map(x=>x.trim()),targetBusiness:business.trim(),centerLat:Number(lat),centerLng:Number(lng),pointCount});
    if(requestRef.current?.payload!==payload)requestRef.current={payload,key:crypto.randomUUID()};
    try{const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':requestRef.current.key},body:payload});const x=await r.json();
      if(!r.ok||typeof x.scanId!=='string')throw Error(x.error||'Canary not started');
      requestRef.current=null;chooseRun(x.scanId);
    }catch(e){setError(e instanceof Error?e.message:'Launch failed')}finally{setBusy(false);launching.current=false;}
  }
  const metrics=[
    {label:'Turns submitted',value:report?String(counts.submitted):'—',unit:report?'/ '+(total*4):undefined,context:'Recorded submission checkpoints',detail:'Not an answer or recommendation'},
    {label:'Answer candidates',value:report?String(counts.candidates):'—',unit:report?'/ '+(total*4):undefined,context:'Stored clipboard candidates',detail:'Semantic verification required'},
    {label:'Recommendation retention',value:'—',unit:undefined,context:'No verified recommendation set',detail:'Unknown, not zero'},
    {label:'Recordings available',value:report?String(counts.videos):'—',unit:undefined,context:'Validated video segments',detail:'Inspect the original phone session'},
  ];
  const headings:Record<Section,{title:string;description:string}>={
    overview:{title:'Conversation visibility map',description:'The requested test location and the evidence state of each turn.'},
    lifecycle:{title:'Conversation lifecycle',description:'Observed submissions, exact prompt matches and candidate coverage. Verified named, featured and cited signals are separate.'},
    competition:{title:'Competitor intelligence',description:'Compare literal business-name mentions across readable candidates; recommendation ranking is not verified.'},
    sources:{title:'AI source intelligence',description:'Inspect literal links in captured candidates. Links do not establish citation attribution.'},
    optimization:{title:'Conversion optimization',description:'Inspect opening-passage mentions and late discovery. Calls, leads and contact readiness are not measured.'},
    retests:{title:'Matched retest comparison',description:'Compare only identical requested coordinates, business and four-turn question chain.'},
    evidence:{title:'Evidence and recordings',description:'Immutable verified files received from the device. Clipboard content is not a verified answer.'},
  };
  const captureWarning=report&&!reportOpen(report.status)&&counts.files===0?'No device evidence was retrieved. Recommendation, ranking, citation and conversion metrics are unavailable.':null;
  return <div className={'report-workspace '+styles.work+(executive?' '+styles.exec:'')}>
    <header className="report-header">
      <div className="report-title-block">
        <div className="report-eyebrow"><Crosshair size={13}/> STAKEOUT <span>/</span> AI CONVERSION INTELLIGENCE <span className={'report-state report-state-'+(report?.status??'preview').toLowerCase()}>{report?.status.toLowerCase()??'Admin test'}</span></div>
        <h1>{report?.targetBusiness??'AI Conversion Intelligence'}</h1>
        <div className="report-query"><Search size={14}/><strong>{report?.keyword??'Four-turn conversation scan'}</strong>{p&&<><span className="report-divider"/>{p.city}, {p.stateCode}</>}<span className="report-divider"/>{total||1} {total===1?'point':'points'} · 4 turns per point</div>
      </div>
      <div className={'report-actions '+styles.actions}>
        <Link className="report-button" href="/demo/ai-conversation?points=1"><MapPin size={14}/> New test point</Link>
        {report&&<button type="button" className="report-button" onClick={repeatGrid}><RotateCcw size={14}/> Repeat as 3 × 3</button>}
        <button type="button" className="report-button" aria-pressed={executive} onClick={()=>{setExecutive(v=>!v);setTab('overview')}}><FileText size={14}/>{executive?'Analyst view':'Executive view'}</button>
        <button type="button" className="report-button" onClick={()=>window.print()}><FileText size={14}/> Print report</button>
        <button type="button" className="report-button report-button-primary" onClick={()=>setShowLaunch(v=>!v)}>{showLaunch?'Close setup':'Test setup'}</button>
      </div>
    </header>
    <div className="report-snapshot"><span><span className="report-snapshot-dot"/>{report?.createdAt?new Date(report.createdAt).toLocaleString():'No scan selected'}</span><span><Smartphone size={12}/> Google app · Mobile network requested</span><span>{ready?'Worker configuration ready':'Worker or mobile data not ready'}</span><span>Admin-only canary · no credit charge</span></div>
    <div className={styles.controls}>
      <label htmlFor="conversation-run" className={styles.statusline}>Scan</label>
      <select id="conversation-run" className={styles.select} value={id} onChange={e=>chooseRun(e.target.value)}><option value="">Select a conversation</option>{id&&!scans.some(s=>s.id===id)&&<option value={id}>Selected run</option>}{scans.map(s=><option key={s.id} value={s.id}>{s.keyword} · {s.status} · {new Date(s.createdAt).toLocaleString()}</option>)}</select>
      {activeScan&&activeScan.id!==id&&<button type="button" className="report-button" onClick={()=>chooseRun(activeScan.id)}>Open active test <ArrowUpRight size={12}/></button>}
      <span className={styles.statusline} role="status">{loadError?'Report update failed':reportOpen(report?.status)?'Live receipt polling · 3 seconds':report?'Stored evidence':'Awaiting report'}</span>
    </div>
    {(listError||loadError)&&<p className={styles.warning} role="alert">{listError||loadError}</p>}
    {showLaunch&&<section className={styles.panel} aria-label="Test setup"><h3>Launch conversation pilot</h3><p className={styles.note}>Use the map planner to select your location, or enter coordinates here. One active admin test at a time.</p>
      <form className={styles.launchForm} onSubmit={e=>{e.preventDefault();void launch()}}><div className={styles.fieldGrid}>
        <label>Grid size<select className={styles.select} value={pointCount} onChange={e=>setPointCount(e.target.value==='9'?9:1)}><option value={1}>1 point · free</option><option value={9}>3 × 3 · 9 points · free pilot</option></select></label><label>Tracked business<input className={styles.input} required maxLength={200} value={business} onChange={e=>setBusiness(e.target.value)}/></label>
        <label>Latitude<input className={styles.input} required type="number" step="any" value={lat} onChange={e=>setLat(e.target.value)}/></label>
        <label>Longitude<input className={styles.input} required type="number" step="any" value={lng} onChange={e=>setLng(e.target.value)}/></label>
        {prompts.map((v,i)=><label key={i}>T{i+1} prompt<input className={styles.input} required maxLength={200} value={v} onChange={e=>setPrompts(a=>a.map((x,j)=>i===j?e.target.value:x))}/></label>)}
      </div><div className={styles.controls}><button className="report-button report-button-primary" disabled={!ready||busy||!!activeScan} type="submit">{busy?'Submitting…':pointCount===9?'Start nine-point pilot':'Start one free test point'}</button><span className={styles.note}>{activeScan?'A test is already running.':!ready?'Worker not ready.':''}</span></div>{error&&<p role="alert" className={styles.warning}>{error}</p>}</form>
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
        {(captureWarning||p?.lastError)&&<p className={styles.warning} role="status">{captureWarning??''}{p?.lastError&&<> {p.lastError}</>}</p>}
        {total>1&&<div className={styles.controls}><label htmlFor="receipt-point">Inspect point</label><select id="receipt-point" className={styles.select} value={p?.id??''} onChange={e=>setPinId(e.target.value)}>{report?.pins.map((x,i)=><option key={x.id} value={x.id}>Point {i+1} · {x.city} · {x.status}</option>)}</select></div>}
        <div className={styles.turns} aria-label="Select conversation turn">{turns.map(t=><button type="button" key={t.turn} aria-pressed={turn===t.turn} onClick={()=>chooseTurn(t.turn)}><b>T{t.turn} · {t.turn===1?'INITIAL SEARCH':'FOLLOW-UP'}</b><strong>{t.prompt??'No prompt recorded'}</strong><small data-state={t.state}>{TURN_STATES[t.state]??'Unknown'}</small></button>)}</div>
        {tab==='overview'&&<div className="report-map-workspace">
          <section className="report-map-column" aria-label="Conversation map">
            <div className="report-section-heading"><div><span className="report-section-number">01</span><h2>{headings.overview.title}</h2></div><span>{total} requested points · T{turn}</span></div>
            <div className="report-map-context"><span>Query <strong>{selected.prompt??'—'}</strong></span><span>Click a point to inspect its receipt</span></div>
            <div className="report-map-toolbar"><div role="group" aria-label="Selected turn">{turns.map(t=><button key={t.turn} type="button" aria-pressed={turn===t.turn} onClick={()=>chooseTurn(t.turn)}>T{t.turn}</button>)}</div></div>
            {p?<ReportMap report={report!} pinId={p.id} turn={turn} metric={metric} onPoint={openReceipt}/>:<div className={'report-map-canvas '+styles.empty} style={{padding:20}}><strong>No test selected</strong><p className={styles.note}>Choose a stored conversation or launch a new test.</p></div>}
            <div className="report-map-context"><span>{p?coordinate(p):'No coordinates'}</span><span>Requested location · Google location not verified</span></div>
          </section>
          <aside ref={inspector} className={'report-map-inspector '+receiptStyles.inspector}>
            <div className={receiptStyles.header}><h2>Point receipt</h2><span className={receiptStyles.pointCount}>{p?(pointIndex+1)+' of '+total:'—'}</span></div>
            <div className={receiptStyles.pointHeading}><h3>Point {String(pointIndex+1).padStart(2,'0')} · T{turn}</h3></div>
            <p className={receiptStyles.business}><span>Tracked business</span>{report?.targetBusiness??'—'}</p>
            <dl className={receiptStyles.metrics}><div><dt>Recommendation</dt><dd data-compact="true">—</dd><small>Not verified</small></div><div><dt>Citation</dt><dd data-compact="true">—</dd><small>Not verified</small></div><div><dt>Capture</dt><dd data-compact="true">{TURN_STATES[selected.state]??'Unknown'}</dd></div></dl>
            <div className={receiptStyles.recording}>
              {video?<video controls preload="metadata" key={video.name} src={receiptUrl(video)}/>:screenshot?<img className={styles.previewImage} src={receiptUrl(screenshot)} alt={'Captured phone screenshot, turn '+turn}/>:<div className={receiptStyles.videoPlaceholder}><span className={receiptStyles.playIcon}><Play size={20}/></span><strong>{reportOpen(report?.status)?'Awaiting device receipt':'No screenshot available'}</strong><span>Original device evidence only</span></div>}
            </div>
            {videoFiles.length>0&&<select className={styles.select+' '+styles.screenshotSelect} aria-label="Recording segment" value={playing} onChange={e=>setPlaying(e.target.value)}><option value="">Show screenshot</option>{videoFiles.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select>}
            {screens.length>1&&<select className={styles.select+' '+styles.screenshotSelect} aria-label="Screenshot" value={screenshot?.name??''} onChange={e=>{setSelectedArtifact(e.target.value);setPlaying('')}}>{screens.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select>}
            <dl className={receiptStyles.context}><div><dt><MapPin size={15}/></dt><dd>{p?p.city+', '+p.stateCode:'—'}<small>{p?coordinate(p,5):'Requested coordinates unavailable'}</small></dd></div><div><dt><Search size={15}/></dt><dd>{selected.prompt??'—'}<small>{selected.submittedAt??'No submit checkpoint'}</small></dd></div><div><dt><Smartphone size={15}/></dt><dd>Google app<small>Actual answer surface unverified</small></dd></div></dl>
            <button type="button" className={receiptStyles.receiptButton} onClick={()=>{setExecutive(false);setTab('evidence')}}>Inspect all receipts <ChevronRight size={14}/></button>
          </aside>
          {report&&<div className="report-map-tracker"><ConversationAnalytics report={report} section="overview" onPoint={next=>{setPinId(next);setTab('overview')}}/></div>}
        </div>}
        {tab!=='overview'&&<section className="report-standalone-panel">
          <div className="report-view-heading"><span className="report-section-number">{String(sections.findIndex(s=>s.id===tab)+1).padStart(2,'0')}</span><div><h2>{headings[tab].title}</h2><p>{headings[tab].description}</p></div></div>
          {tab==='lifecycle'&&<><div className={styles.panel+' '+styles.tableScroll}><table className={styles.table}><thead><tr><th>Turn / prompt</th><th>Submission UTC</th><th>Prompt match</th><th>Candidate status</th><th>Receipts</th></tr></thead><tbody>{turns.map(t=><tr key={t.turn}><td><button type="button" className={styles.link} onClick={()=>chooseTurn(t.turn)}>T{t.turn}</button><br/>{t.prompt??'—'}</td><td>{t.submittedAt??'—'}</td><td>{t.exactPromptMatch===null?'Unknown':t.exactPromptMatch?'Exact':'Mismatch'}</td><td>{TURN_STATES[t.state]??'Unknown'}{t.candidateReview&&<><br/><small>{t.candidateReview.replaceAll('_',' ')}</small></>}</td><td>{turnArtifacts(artifacts,t.turn).length}</td></tr>)}</tbody></table></div><div className={styles.panel}><h3>T{turn} · answer candidate</h3>{candidate?<><button className="report-button" onClick={()=>void loadCandidate()}>Read raw candidate</button>{candidateText!==null&&<pre className={styles.candidate}>{candidateText}</pre>}{candidateError&&<p className={styles.warning}>{candidateError}</p>}<p className={styles.note}>Unverified clipboard text. Literal observations are separate from verified semantic metrics.</p></>:<p className={styles.note}>No candidate receipt for this turn.</p>}</div></>}
          {tab==='competition'&&(report?<ConversationAnalytics report={report} section="competition" onPoint={next=>{setPinId(next);setTab('overview')}}/>:<p className={styles.note}>Select a conversation.</p>)}
          {tab==='sources'&&(report?<ConversationAnalytics report={report} section="sources" onPoint={next=>{setPinId(next);setTab('overview')}}/>:<p className={styles.note}>Select a conversation.</p>)}
          {tab==='optimization'&&(report?<ConversationAnalytics report={report} section="optimization" onPoint={next=>{setPinId(next);setTab('overview')}}/>:<p className={styles.note}>Select a conversation.</p>)}
          {tab==='retests'&&<div className={styles.panel}><div className={styles.retestControls}><label htmlFor="conversation-baseline">Baseline run</label><select id="conversation-baseline" className={styles.select} value={baselineId} onChange={e=>setBaselineId(e.target.value)}><option value="">Choose a previous test</option>{scans.filter(s=>s.id!==id).map(s=><option key={s.id} value={s.id}>{s.keyword} · {s.status} · {new Date(s.createdAt).toLocaleString()}</option>)}</select></div>{baselineError&&<p className={styles.warning}>{baselineError}</p>}{compare?<>{!compare.comparable?<p className={styles.warning}>{compare.reasons.join(' ')}</p>:<><p className={styles.note}>Matched planned location and question chain. Search surface, observed location and recommendations are not yet verified.</p><table className={styles.table}><thead><tr><th>Receipt coverage</th><th>Baseline</th><th>Current</th><th>Delta</th></tr></thead><tbody>{(['submitted','candidates','matchedPrompts','screenshots','xml','videos','files','errors'] as const).map(k=><tr key={k}><th>{k}</th><td>{compare.previous[k]}</td><td>{compare.current[k]}</td><td>{compare.current[k]-compare.previous[k]}</td></tr>)}</tbody></table><p className={styles.note}>Semantic improvement: not measured.</p></>}</>:<p className={styles.note}>Select a separate completed or failed run for a matched evidence-coverage comparison.</p>}</div>}
          {tab==='evidence'&&<><div className={styles.panelGrid}><div className={styles.panel}><h3>Original recordings</h3>{videoFiles.length?videoFiles.map(a=><div key={a.name} style={{marginBottom:12}}><video controls preload="none" className={styles.previewImage} src={receiptUrl(a)}/><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a></div>):<p className={styles.note}>No validated video segments received.</p>}{progress?.recordingTerminal&&<p className={styles.note}>Recorder: {progress.recordingTerminal.reason} · {progress.recordingTerminal.completed} completed · {progress.recordingTerminal.failed} failed.</p>}</div><div className={styles.panel}><h3>T{turn} screenshot</h3>{screenshot?<><img className={styles.previewImage} src={receiptUrl(screenshot)} alt={'Captured screenshot for turn '+turn}/><select className={styles.select+' '+styles.screenshotSelect} value={screenshot.name} onChange={e=>setSelectedArtifact(e.target.value)} aria-label="Select screenshot">{screens.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select></>:<p className={styles.note}>No validated screenshot for selected turn.</p>}</div></div><div className={styles.panel+' '+styles.tableScroll}><h3>Artifact ledger · {artifacts.length} validated files</h3><table className={styles.table}><thead><tr><th>File</th><th>Size</th><th>Captured UTC</th><th>SHA-256</th></tr></thead><tbody>{artifacts.map(a=><tr key={a.name}><td><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a></td><td>{(a.bytes/1024).toFixed(1)} KB</td><td>{a.at}</td><td title={a.sha256}>{a.sha256?.slice(0,16)}…</td></tr>)}</tbody></table>{!artifacts.length&&<p className={styles.note}>No files received yet.</p>}{progress?.errors.map((e,i)=><p className={styles.warning} key={i}>{e.file}: {e.reason}</p>)}</div></>}
        </section>}
      </main>
    </div>
    <footer className="report-footer"><span>Stakeout Search / AI conversion intelligence</span><span>Observed evidence · admin canary · semantic verification pending</span></footer>
  </div>;
}
