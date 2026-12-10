'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import ConversationInvestigator, { ConversationInvestigatorAction, ConversationInvestigatorEmpty } from './ConversationInvestigator';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Share2, Download, GitBranch, Search, MapPin, Sparkles, UsersRound, Globe2, Video, RotateCcw, FileText, ChevronRight, Play, ArrowUpRight, SlidersHorizontal, Check } from 'lucide-react';
import { reportTurns, turnArtifacts, evidenceCounts, observationFingerprint, compareConversationReports, reportOpen, TURN_STATES, type ConversationReport, type ConversationScanSummary } from '@/lib/conversationReport';
import { phraseKey } from '@stakeout/core/conversationObservations';
import { conversationRankAppearance } from '@/lib/conversationRankMarker';
import { isTurnRecommendation, turnRankValue, type TurnRankValue } from '@/lib/conversationTurnRank';
import type { BranchId } from '@stakeout/core/conversationBranches';
import { CENSUS_VINTAGE, METRICS, type CensusMetric } from '@/lib/censusLayer';
import type { ConversationReceipt } from '@stakeout/core/conversationCapture';
import '@/components/report-workspace.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import ConversationHeadline from './ConversationHeadline';
import ConversationAbsenceReview from './ConversationAbsenceReview';
import ConversationRerun, { rerunNotice, type RerunResult } from './ConversationRerun';
import ConversationBrief from './ConversationBrief';
import ConversationBranches from './ConversationBranches';
import ConversationTurnCompetitors from './ConversationTurnCompetitors';
import ConversationCompetitorsAcrossPoints from './ConversationCompetitorsAcrossPoints';
import ui from './ConversationWorkspace.module.css';
import receiptStyles from '@/components/ReportPointInspector.module.css';
import styles from './ConversationReport.module.css';
import { CoverageChart, MentionChart, LoopMetrics, OpeningPassageTable, CaptureMatrix, SourceLedger, FinalXmlMentions, FinalXmlPointTable, finalXmlReceipt, usesFinalXml, receiptObservation, type ObservationSet } from './ConversationCharts';

import ConversationMapMetrics from './ConversationMapMetrics';
import ConversationPointTurnReceipt from './ConversationPointTurnReceipt';
const ReportMap=dynamic(()=>import('./ConversationReportMap'),{ssr:false,loading:()=> <div className="report-map-canvas flex items-center justify-center text-xs">Loading search location…</div>});
const api='/api/admin/conversations';
const sections=[
  {id:'overview',label:'Overview',Icon:MapPin},
  {id:'branches',label:'Branch trace',Icon:GitBranch},
  {id:'lifecycle',label:'Turn evidence',Icon:Sparkles},
  {id:'competition',label:'Competitors',Icon:UsersRound},
  {id:'sources',label:'AI sources',Icon:Globe2},
  {id:'optimization',label:'Optimization',Icon:SlidersHorizontal},
  {id:'retests',label:'Compare scans',Icon:RotateCcw},
  {id:'evidence',label:'Receipt archive',Icon:Video},
] as const;
type Section=typeof sections[number]['id'];
const coordinate=(p:{lat:number;lng:number},digits=6)=>p.lat.toFixed(digits)+', '+p.lng.toFixed(digits);
type ReportPoint = ConversationReport['pins'][number];
const locality = (point?:ReportPoint) => [point?.city,point?.stateCode].filter(Boolean).join(', ');
function scanLocality(report:ConversationReport|null){
  if (!report) return '';
  const {centerLat,centerLng,pins}=report;
  if (centerLat==null || centerLng==null) return locality(pins[0]);
  const longitudeScale=Math.cos(centerLat*Math.PI/180);
  const distance=(point:ReportPoint)=>(point.lat-centerLat)**2+((point.lng-centerLng)*longitudeScale)**2;
  return locality(pins.reduce<ReportPoint|undefined>((nearest,point)=>!nearest || distance(point)<distance(nearest)?point:nearest,undefined));
}
async function jsonFetch(url:string,signal?:AbortSignal){
  const r=await fetch(url,{cache:'no-store',signal});const d=await r.json();
  if(!r.ok)throw Error(d.error||'Report unavailable.');
  return d;
}
export default function ConversationCanary({initialId='', initialCompetitors=false}:{initialId?:string; initialCompetitors?:boolean}){
  const router=useRouter();
  const [ready,setReady]=useState(false),[scans,setScans]=useState<ConversationScanSummary[]>([]);
  const [listLoaded,setListLoaded]=useState(false);
  const [workerReason,setWorkerReason]=useState('Checking conversation worker readiness…');
  const [id,setId]=useState(initialId),[report,setReport]=useState<ConversationReport|null>(null);
  const [reportRefresh,setReportRefresh]=useState(0);
  const [rerunResult,setRerunResult]=useState<RerunResult|null>(null);
  const [selectedPinId,setSelectedPinId]=useState(''),[supportedPoints,setSupportedPoints]=useState<number[]>([]),[pointCount,setPointCount]=useState(16),[radiusMiles,setRadiusMiles]=useState(5);
  const [storedObservations,setObservations]=useState<(ObservationSet&{sourceKey:string})|null>(null);
  const [settledAnalysis,setSettledAnalysis]=useState<{requestKey:string;error:string}|null>(null);
  const [watchlistText,setWatchlistText]=useState(''),[watchlist,setWatchlist]=useState<string[]>([]),[watchlistError,setWatchlistError]=useState(''),[analysisRefresh,setAnalysisRefresh]=useState(0);
  const [error,setError]=useState(''),[loadError,setLoadError]=useState(''),[listError,setListError]=useState('');
  const [selectedTab,setTab]=useState<Section|null>(initialCompetitors ? 'competition' : null),[turn,setTurn]=useState(1),[executive,setExecutive]=useState(false);
  const [spotlight, setSpotlight] = useState(false);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [shareUrl,setShareUrl]=useState('');
  const [shareCopied,setShareCopied]=useState(false);
  const [sharing,setSharing]=useState(false),[shareError,setShareError]=useState('');
  const shareRequest=useRef<AbortController|null>(null);
  const [legendHost,setLegendHost]=useState<HTMLDivElement|null>(null);
  const [selectedFamily, setSelectedFamily] = useState<BranchId | null>(null);
  const branchNav = useRef<HTMLButtonElement>(null);
  const [investigatorOpen, setInvestigatorOpen] = useState(false);
  const investigatorPanelId = useId();
  const competitorNav = useRef<HTMLButtonElement>(null);
  const [receiptOrigin, setReceiptOrigin] = useState<'branches' | 'competition' | null>(null);
  const [allCompetitorPoints, setAllCompetitorPoints] = useState(false);
  const [metric,setMetric]=useState<CensusMetric>('off');
  const [selectedArtifact,setSelectedArtifact]=useState(''),[playing,setPlaying]=useState('');
  const [candidateText,setCandidateText]=useState<string|null>(null),[candidateError,setCandidateError]=useState('');
  const [reviewConflict, setReviewConflict] = useState(false);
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
    setReport(null);setShareUrl('');setShareCopied(false);setInvestigatorOpen(false);setReceiptOrigin(null);setAllCompetitorPoints(false);setSelectedFamily(null);setSelectedPinId('');setLoadError('');setPlaying('');setSelectedArtifact('');setCandidateText(null);setCandidateError('');setBaselineId('');setWatchlist([]);setWatchlistText('');setWatchlistError('');setObservations(null);setSettledAnalysis(null);
    setRerunResult(null);setSharing(false);setShareError('');
    return ()=>{shareRequest.current?.abort();shareRequest.current=null;};
  },[id]);
  useEffect(()=>{
    if(!id)return;let active=true;let timer:ReturnType<typeof setTimeout>|undefined;const c=new AbortController();
    async function tick(){let keepPolling=true;try{if(document.visibilityState!=='hidden'){const x=await jsonFetch(api+'/'+encodeURIComponent(id),c.signal);if(active){setReport(x);setLoadError('');keepPolling=reportOpen(x.status);}}}catch(e){if(active)setLoadError(e instanceof Error?e.message:'Report unavailable.');}
    if(active&&keepPolling)timer=setTimeout(tick,document.visibilityState==='hidden'?8000:3000);}
    void tick();return()=>{active=false;c.abort();if(timer)clearTimeout(timer)};
  },[id,reportRefresh]);
  useEffect(()=>{setBaseline(null);setBaselineError('');if(!baselineId)return;const c=new AbortController();let active=true;
    jsonFetch(api+'/'+encodeURIComponent(baselineId),c.signal).then(x=>{if(active)setBaseline(x)}).catch(e=>{if(active)setBaselineError(e instanceof Error?e.message:'Baseline unavailable.')});
    return()=>{active=false;c.abort()};
  },[baselineId]);
  const p=report?.pins.find(p=>p.id===selectedPinId)??report?.pins[0],pinId=p?.id??'',progress=p?.insights?.conversation?.progress,artifacts=progress?.artifacts??[];
  pinRef.current=pinId;
  const turns=reportTurns(report,pinId),selected=turns[turn-1],counts=evidenceCounts(report),totalPoints=report?.totalPins??report?.pins.length??0;
  const collectorErrorCount=progress?.errorCount??progress?.errors?.length??0;
  const submittedHere=turns.filter(t=>t.submittedAt).length;
  const pointIndex=report?.pins.findIndex(x=>x.id===pinId)??-1;
  const failedPinKey=report?.pins.filter(point=>point.status==='FAILED').map(point=>point.id).join(',')??'';
  const modernReport=report?.pins.some(usesFinalXml)??false;
  const tab=selectedTab??'overview';
  useEffect(() => {
    if (!id) return;
    const url = new URL(window.location.href);
    if (tab === 'competition') {
      url.searchParams.set('scanId', id);
      url.searchParams.set('tab', 'competitors');
    } else if (url.searchParams.get('tab') === 'competitors') {
      url.searchParams.delete('tab');
    } else return;
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [tab, id]);
  const modernPoint=usesFinalXml(p)||(!progress&&modernReport);
  const finalFile=finalXmlReceipt(p);
  const fingerprint=useMemo(()=>observationFingerprint(report),[report]);
  const watchKey=JSON.stringify(watchlist);
  const sourceKey=JSON.stringify([fingerprint,watchKey]);
  const requestKey=JSON.stringify([sourceKey,analysisRefresh]);
  const observations=storedObservations?.sourceKey===sourceKey?storedObservations:null;
  const hasReceiptText=counts.candidates>0||counts.finalXml>0;
  const observationsBusy=hasReceiptText && settledAnalysis?.requestKey!==requestKey;
  const observationError=settledAnalysis?.requestKey===requestKey?settledAnalysis.error:'';
  const branchStatus=counts.finalXml>0&&!observations
    ? observationsBusy?'loading':observationError?'failed':'ready'
    : 'ready';
  const visibleSections=sections.filter(s=>modernReport?!['sources','optimization'].includes(s.id):s.id!=='branches');
  const turnRanks = useMemo(() => {
    const values = new Map<string, TurnRankValue[]>();
    for (const point of report?.pins ?? []) {
      values.set(point.id, [1, 2, 3, 4].map(t => turnRankValue(receiptObservation(observations, point, t))));
    }
    return values;
  }, [report, observations]);
  const pointRanks = turnRanks.get(pinId);
  const selectedObservation=modernPoint?receiptObservation(observations,p,turn):observations?.observations.find(o=>o.pinId===pinId&&o.turn===turn);
  useEffect(()=>{
    if(!id||!report||report.id!==id)return;
    if(!hasReceiptText){setObservations(null);setSettledAnalysis(null);return;}
    let active=true;const c=new AbortController();
    fetch(api+'/'+encodeURIComponent(id)+'/observations',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({watchlist:JSON.parse(watchKey),fingerprint}),signal:c.signal})
      .then(async response=>{
        const value=await response.json();
        if (response.status === 409 && value.code === 'REPORT_CHANGED') {
          const refreshed=await jsonFetch(api+'/'+encodeURIComponent(id),c.signal);
          if (!active || selectedIdRef.current !== id) return;
          setObservations(null);
          if (observationFingerprint(refreshed) !== fingerprint) setReport(refreshed);
          else setSettledAnalysis({requestKey,error:'The scan evidence changed. Retry the evidence check.'});
          return;
        }
        if(!response.ok)throw Error(value.error||'Evidence observations unavailable.');
        if(active){setObservations({...value,sourceKey});setSettledAnalysis({requestKey,error:''});}
      }).catch(cause=>{
        if(active)setSettledAnalysis({requestKey,error:cause instanceof Error?cause.message:'Evidence observations unavailable.'});
      });
    return()=>{active=false;c.abort()};
  },[id,sourceKey,requestKey,watchKey,hasReceiptText,fingerprint]);
  const selectedFiles=turnArtifacts(artifacts,turn),screens=selectedFiles.filter(a=>a.contentType==='image/png'),xmlFiles=selectedFiles.filter(a=>a.contentType==='application/xml');
  const screenshot=screens.find(a=>a.name===selectedArtifact)??screens.at(-1);
  const videoFiles=artifacts.filter(a=>a.contentType==='video/mp4'),candidate=selectedFiles.find(a=>a.name==='t0'+turn+'.copy_candidate.txt');
  const candidateHash=useRef(candidate?.sha256);candidateHash.current=candidate?.sha256;
  const video=playing==='screenshot'?undefined:videoFiles.find(a=>a.name===playing)??videoFiles[0];
  const activeScan=scans.find(s=>reportOpen(s.status));
  function receiptUrl(a:Pick<ConversationReceipt,'name'|'sha256'>,pointId=pinId,attemptId?:string){
    const attempt=attemptId??report?.pins.find(point=>point.id===pointId)?.insights?.conversation?.progress?.attemptId;
    const params=new URLSearchParams({pinId:pointId,name:a.name,sha256:a.sha256});
    if(attempt)params.set('attempt',attempt);
    return api+'/'+encodeURIComponent(id)+'/artifact?'+params;
  }
  const finalHref=finalFile?receiptUrl(finalFile):null;
  const finalXmlTable=modernReport&&report&&p?<FinalXmlPointTable report={report} point={p} data={observations} receiptHref={finalHref} onTurn={t=>openReceipt(pinId,t)}/>:null;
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
  useEffect(() => { setReviewConflict(false); }, [id, pinId, turn]);
  function refreshAfterReview(scanId: string, reviewedPin: string, reviewedTurn: number, conflict = false) {
    if (selectedIdRef.current !== scanId) return;
    if (pinRef.current === reviewedPin && turnRef.current === reviewedTurn) setReviewConflict(conflict);
    setObservations(null);
    setAnalysisRefresh(value => value + 1);
  }
  function chooseRun(next:string){selectedIdRef.current=next;setId(next);setReport(null);setObservations(null);setSettledAnalysis(null);setSelectedPinId('');setTurn(1);setSpotlight(false);setExecutive(false);setTab(null);setShowLaunch(false);router.replace('/admin/ai-conversations'+(next?'?scanId='+encodeURIComponent(next):''));}
  function refreshRerunReport(scanId:string) {
    if (selectedIdRef.current===scanId) setReportRefresh(value=>value+1);
  }
  function onRerunQueued(scanId:string,result:RerunResult) {
    if (selectedIdRef.current!==scanId) return;
    setRerunResult(result);
    setReport(current=>current?.id===scanId ? {...current,status:'QUEUED'} : current);
    refreshRerunReport(scanId);
    if (result.credits>0) window.dispatchEvent(new Event('balance-change'));
  }
  function chooseTurn(t:number){setSpotlight(true);turnRef.current=t;setTurn(t);setSelectedArtifact('');setCandidateText(null);setCandidateError('');}
  function choosePoint(next:string,t?:number){
    setSelectedPinId(next);pinRef.current=next;
    if (t !== undefined) chooseTurn(t);
    setPlaying('');
  }
  function openReceipt(next:string,t?:number){
    if (tab !== 'overview') setReceiptOrigin(tab === 'branches' || tab === 'competition' ? tab : null);
    choosePoint(next,t);setExecutive(false);setTab('overview');
    requestAnimationFrame(()=>{
      const el=inspector.current;
      el?.focus({preventScroll:true});el?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'});
    });
  }
  function returnToAnalysis() {
    const next = receiptOrigin ?? 'branches';
    setTab(next);
    requestAnimationFrame(() => (next === 'competition' ? competitorNav : branchNav).current?.focus());
  }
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
  const headings:Record<Section,{title:string;description:string}>={
    branches:{title:'Branch trace',description:'Follow each prompt into the captured reply and the next prompt tested.'},
    overview:{title:'Visibility map',description:'The requested test location and the evidence state of each turn.'},
    lifecycle:{title:'Turn evidence',description:modernReport?'Phone checkpoints and reply text captured for the selected point.':'Observed submissions, exact prompt matches and candidate coverage. Verified named, featured and cited signals are separate.'},
    competition:{title:'Competitors',description:modernReport?'See which other businesses appeared as the conversation progressed.':'Compare names in the saved candidates for each turn.'},
    sources:{title:'AI source intelligence',description:modernReport?'Original XML receipts for each point in the scan.':'Explicit links found in readable candidates, grouped by domain and page.'},
    optimization:{title:'Conversation continuity',description:'Follow the tracked business through the question chain. Metrics below describe literal text observations.'},
    retests:{title:'Compare scans',description:'Compare only identical requested coordinates, business and four-turn question chain.'},
    evidence:{title:'Evidence and recordings',description:modernReport?'Final conversation XML and original recordings for the selected point.':'Immutable verified files received from the device. Clipboard content is not a verified answer.'},
  };
  const captureWarning=report&&!reportOpen(report.status)&&counts.files===0?'No device evidence was retrieved. Recommendation, ranking, citation and conversion metrics are unavailable.':p?.status==='FAILED'?'Capture at this point ended before completion. Open Evidence to inspect the available receipts.':null;
  const failedPointRetry=!executive && report?.id===id && !reportOpen(report.status) && failedPinKey &&
      <ConversationRerun key={id+':'+failedPinKey} scanId={id} completed={report.pins.filter(point=>point.status==='COMPLETED').length}
        total={totalPoints} onQueued={onRerunQueued} onRefresh={refreshRerunReport}/>;
  const pointControls=(
      <div className={styles.pointControls}><div><label htmlFor="conversation-point">Inspect point</label><select id="conversation-point" className={styles.select} value={pinId} disabled={!report?.pins.length} onChange={e=>{choosePoint(e.target.value);if(tab==='competition')setAllCompetitorPoints(false)}}>{!report?.pins.length&&<option value="">No point selected</option>}{report?.pins.map((point,i)=><option value={point.id} key={point.id}>Point {String(i+1).padStart(2,'0')} · {point.status}</option>)}</select></div><span className={styles.statusline}>{p?submittedHere+' / 4 prompts submitted at this point':''}</span><div className={styles.analysisStatus} role="status">{(observationError||!!observations?.readFailureCount)?<><span>Some receipt text could not be read.</span><button type="button" className={styles.link} onClick={()=>setAnalysisRefresh(x=>x+1)}>Retry</button></>:observationsBusy?(counts.finalXml?'Reading final XML…':'Reading candidate evidence…'):observations?'Receipt analysis ready':(counts.finalXml||counts.candidates)?'Awaiting text analysis':modernReport?'Awaiting final XML':'Awaiting readable candidates'}</div></div>
  );
  const market=scanLocality(report);
  const canShareWithGuests=modernReport && report?.status==='COMPLETED';
  const guestLinkDisplayed=!!shareUrl && new URL(shareUrl).pathname.startsWith('/share/conversation/');
  async function toggleShare(){
    if(shareUrl){setShareUrl('');return;}
    if(!report || report.id!==id || shareRequest.current)return;
    setShareCopied(false);setShareError('');
    if(!canShareWithGuests){
      const adminUrl=new URL('/admin/ai-conversations',window.location.origin);
      adminUrl.searchParams.set('scanId',report.id);
      if(tab==='competition')adminUrl.searchParams.set('tab','competitors');
      setShareUrl(adminUrl.href);return;
    }
    const controller=new AbortController();
    shareRequest.current=controller;
    setSharing(true);
    try{
      const response=await fetch(api+'/'+encodeURIComponent(report.id)+'/share',{
        method:'POST',cache:'no-store',signal:controller.signal,
      });
      if(!response.ok)throw Error('Could not create the guest link. Try sharing again.');
      const {url}=await response.json();
      if(typeof url!=='string' || !/^\/share\/conversation\/[A-Za-z0-9_-]+$/.test(url))throw Error('The guest link was unavailable. Try again.');
      const guestUrl=new URL(url,window.location.origin);
      if(tab==='competition')guestUrl.searchParams.set('tab','competitors');
      if(!controller.signal.aborted && selectedIdRef.current===report.id)setShareUrl(guestUrl.href);
    }catch(cause){
      if(!controller.signal.aborted && selectedIdRef.current===report.id)setShareError(cause instanceof Error?cause.message:'Could not share this report.');
    }finally{
      if(shareRequest.current===controller){shareRequest.current=null;setSharing(false);}
    }
  }
  return <div className={'report-workspace '+styles.work+' '+ui.workspace}>
    <div className={ui.shell}>
    <header className={ui.masthead}>
      <div className={ui.identity}><img src="/favicon.ico" width="32" height="32" alt=""/>
        <div><span>Stakeout Search</span><h1>AI Conversation Loop Report</h1></div></div>
      {report&&<div className={ui.scanIdentity}><strong>{report.targetBusiness}</strong>
        <span>{market&&<>{market} · </>}{totalPoints} {totalPoints===1?'search location':'search locations'}</span></div>}
      {report&&<div className={ui.query}><Search size={14} aria-hidden="true"/><span>Query</span><strong>{report.keyword}</strong></div>}
    </header>
    <div className={ui.commandBar}>
      {!executive&&report&&tab==='overview'&&<div className={ui.turnSwitch} role="group" aria-label="Select conversation turn">
        <button type="button" aria-pressed={!spotlight} onClick={()=>setSpotlight(false)}>All turns</button>
        {turns.map(t=><button type="button" key={t.turn} aria-label={'Turn '+t.turn} aria-pressed={spotlight && turn===t.turn} onClick={()=>chooseTurn(t.turn)} title={t.prompt||undefined}>T{t.turn}</button>)}
      </div>}
      <div className={ui.commands}>
        {executive&&<button type="button" className="report-button" onClick={()=>setExecutive(false)}><MapPin size={15}/>Analyst view</button>}
        <button type="button" disabled={!report} onClick={()=>window.print()} className="report-button" title="Print or save the executive brief as a PDF"><Download size={15}/>Export PDF</button>
        <button type="button" disabled={!report || sharing} className="report-button" aria-expanded={!!shareUrl} onClick={toggleShare}><Share2 size={15}/>{sharing?'Preparing link…':'Share report'}</button>
        <button type="button" className="report-button" aria-expanded={settingsOpen||!id} aria-controls="loop-report-settings" onClick={()=>setSettingsOpen(open=>!open)}><SlidersHorizontal size={15}/>Settings</button>
      </div>
    </div>
    {shareError&&<p role="alert" className={styles.warning}>{shareError}</p>}
    {shareUrl&&<section aria-label="Share report" className={ui.sharePanel}>
      <div><strong>{guestLinkDisplayed?'Share this report':'Share with an admin'}</strong><p>{guestLinkDisplayed?'Anyone with this link can explore a read-only copy of this scan.':'This version of the report is available to signed-in admins.'}</p></div>
      <input aria-label={guestLinkDisplayed?'Guest report link':'Admin report link'} readOnly value={shareUrl} onFocus={e=>e.currentTarget.select()}/>
      <button type="button" className="report-button" onClick={async e=>{
        const input=e.currentTarget.previousElementSibling as HTMLInputElement;
        try{await navigator.clipboard.writeText(shareUrl);setShareCopied(true);}catch{input.focus();input.select();}
      }}>{shareCopied?'Copied':'Copy link'}</button>
      <span className={styles.srOnly} role="status">{shareCopied?'Report link copied.':''}</span>
    </section>}
    <section id="loop-report-settings" aria-label="Report settings" hidden={!settingsOpen&&!!id} className={ui.settings}>
    <div className={'report-snapshot '+ui.snapshot}>
      {report?.createdAt && <span><span className="report-snapshot-dot"/><strong>{report.status.toLowerCase()}</strong><time dateTime={report.createdAt}>{new Date(report.createdAt).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}</time></span>}
      <div className={ui.scanPicker}>
        <label htmlFor="conversation-run">Scan history</label>
        <select id="conversation-run" className={styles.select} value={id} onChange={e=>chooseRun(e.target.value)}>
          <option value="" disabled={!!id}>Select a conversation</option>{id&&!scans.some(s=>s.id===id)&&<option value={id}>Selected run</option>}
          {scans.map(s=><option key={s.id} value={s.id}>{s.keyword} · {s.status} · {new Date(s.createdAt).toLocaleString()}</option>)}
        </select>
      </div>
      {activeScan&&activeScan.id!==id&&<button type="button" className="report-button" onClick={()=>chooseRun(activeScan.id)}>Open active scan <ArrowUpRight size={12}/></button>}
      {reportOpen(report?.status)&&<span role="status">Live · updates every 3 seconds</span>}
    </div>
    <div className={ui.settingActions}>
      <button type="button" disabled={!report} className="report-button" aria-pressed={executive} onClick={()=>{setExecutive(v=>!v);setInvestigatorOpen(false);setSettingsOpen(false);setShowLaunch(false)}}><FileText size={14}/>{executive?'Analyst view':'Executive view'}</button>
      <button type="button" className="report-button" aria-expanded={showLaunch} onClick={()=>setShowLaunch(v=>!v)}><SlidersHorizontal size={14}/>{showLaunch?'Close setup':'Scan setup'}</button>
      {CENSUS_VINTAGE&&<label className={ui.layerField}>Map layer <select className={styles.select} value={metric} onChange={e=>setMetric(e.target.value as CensusMetric)}><option value="off">Street map</option>{Object.entries(METRICS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label>}
    </div>
    {listLoaded&&!id&&!scans.length&&!listError&&<ConversationInvestigatorEmpty/>}
    {showLaunch&&<section className={styles.panel} aria-label="Scan setup"><div className={styles.panelHeading}><div><h3>Launch a conversation scan</h3></div>{report&&<button type="button" className="report-button" onClick={useCurrentSetup}>Use this business and question chain</button>}</div><p className={styles.note}>Four prompts run at each point. <Link href="/demo/ai-conversation?points=16" className={styles.link}>Preview the 16-point layout</Link>.</p>
      <form className={styles.launchForm} onSubmit={e=>{e.preventDefault();void launch()}}><div className={styles.fieldGrid}>
        <label>Point count<select className={styles.select} value={pointCount} onChange={e=>setPointCount(Number(e.target.value))}>{[1,9,16].map(n=><option value={n} key={n}>{n} {n===1?'point':'points'}{!supportedPoints.includes(n)?' · worker not ready':''}</option>)}</select></label>
        {pointCount===16&&<label>Radius (miles)<input className={styles.input} type="number" min="0.1" max="30" step="0.1" required value={radiusMiles} onChange={e=>setRadiusMiles(Number(e.target.value))}/></label>}
        <label>Tracked business<input className={styles.input} required maxLength={200} value={business} onChange={e=>setBusiness(e.target.value)}/></label>
        <label>Latitude<input className={styles.input} required type="number" step="any" value={lat} onChange={e=>setLat(e.target.value)}/></label>
        <label>Longitude<input className={styles.input} required type="number" step="any" value={lng} onChange={e=>setLng(e.target.value)}/></label>
        {prompts.map((v,i)=><label key={i}>T{i+1} prompt<input className={styles.input} required maxLength={200} value={v} onChange={e=>setPrompts(a=>a.map((x,j)=>i===j?e.target.value:x))}/></label>)}
      </div><div className={styles.controls}><button className="report-button report-button-primary" disabled={!ready||!supportedPoints.includes(pointCount)||busy||!!activeScan} type="submit">{busy?'Submitting…':'Start '+pointCount+'-point scan'}</button><span className={styles.note}>{activeScan?'A scan is already running.':!ready?workerReason||'Conversation worker is not ready.':!supportedPoints.includes(pointCount)?'Waiting for a worker that supports '+pointCount+' points.':pointCount===9?'3 × 3 grid · one-mile spacing.':'Four prompts run at each requested location.'}</span></div>{error&&<p role="alert" className={styles.warning}>{error}</p>}</form>
    </section>}
    </section>
    {(listError||loadError)&&<p className={styles.warning} role="alert">{listError||loadError}</p>}
    {!executive && rerunResult?.scanId===id && <p role="status" className={ui.rerunStatus}>{rerunNotice(rerunResult)}</p>}
    {report&&<div className={executive?ui.executivePanel:ui.printOnly}><ConversationBrief report={report} data={observations} branchStatus={branchStatus}/></div>}
    {!executive&&report&&report.id===id&&<ConversationInvestigator key={report.id} open={investigatorOpen} panelId={investigatorPanelId} report={report} watchlist={watchlist} onInspectPoint={openReceipt}/>}
    {!executive&&report&&<div className={'report-layout '+ui.analyst}>
      <div className={ui.explorer}>
        <nav className="report-navigation" aria-label="Report sections">
          {visibleSections.map(({id:section,label,Icon})=><button key={section} ref={section==='branches'?branchNav:section==='competition'?competitorNav:undefined} type="button" aria-current={tab===section?'page':undefined} onClick={()=>{setReceiptOrigin(null);setTab(section)}}>
            <Icon size={17} aria-hidden="true"/><span>{label}</span>{tab===section&&<ChevronRight className="report-nav-arrow" size={13} aria-hidden="true"/>}
          </button>)}
        </nav>
        <ConversationInvestigatorAction status={report.status} open={investigatorOpen} onToggle={()=>setInvestigatorOpen(open=>!open)} controlsId={investigatorPanelId}/>
      </div>
      <section aria-label="Scan analysis" className="report-content">
        {captureWarning&&<p className={styles.warning} role="status">{captureWarning}</p>}
        {tab!=='overview'&&<>{failedPointRetry}{pointControls}</>}
        {tab==='overview'&&(observationsBusy || !!observations?.readFailureCount)&&<div className={ui.readStatus} role="status">{observationsBusy?'Reading turn evidence…':<>Some receipts could not be read. <button type="button" className={styles.link} onClick={()=>setAnalysisRefresh(x=>x+1)}>Retry</button></>}</div>}
        {observationError&&<p className={styles.warning}>{observationError} {tab==='overview'&&<button type="button" className={styles.link} onClick={()=>setAnalysisRefresh(x=>x+1)}>Retry</button>}</p>}
        {tab!=='branches'&&tab!=='overview'&&tab!=='competition'&&<div className={styles.turns+' '+ui.turnPath} role="group" aria-label="Select conversation turn">{turns.map(t=><button type="button" key={t.turn} aria-pressed={turn===t.turn} onClick={()=>chooseTurn(t.turn)}><b>T{t.turn} · {t.turn===1?'INITIAL SEARCH':'FOLLOW-UP'}</b><strong>{t.prompt??'No prompt recorded'}</strong><small data-state={t.state} data-named={receiptObservation(observations,p,t.turn)?.mentions?.[0]===true}>{receiptObservation(observations,p,t.turn)?.mentions?.[0]===true?<><Check size={13}/>Name found</>:TURN_STATES[t.state]??'Unknown'}</small></button>)}</div>}
        {tab==='overview'&&<>
          <div ref={setLegendHost} className={ui.legendHost}/>
          {p && modernReport && <ConversationMapMetrics turnRanks={turnRanks} />}
          <div className="report-map-workspace">
          <section className="report-map-column" aria-label="Conversation map">
            {p?<ReportMap legendHost={legendHost} report={report!} pinId={pinId} activeTurn={spotlight ? turn : null} metric={metric} turnRanks={turnRanks} onPoint={openReceipt}/>:<div className={'report-map-canvas '+styles.empty} style={{padding:20}}><strong>No test selected</strong><p className={styles.note}>Choose a stored conversation or launch a new test.</p></div>}
            <div className={'report-map-context '+ui.locationNote}><span>{p?coordinate(p):'No coordinates'}</span><span>Requested location · Google location not verified</span></div>
          </section>
          <aside ref={inspector} tabIndex={-1} aria-label="Point receipt" className={'report-map-inspector '+receiptStyles.inspector+' '+ui.receipt}>
            <div className={receiptStyles.header}><h2>Point receipt</h2><div className={receiptStyles.navigation}>
              <button type="button" aria-label="Previous point" disabled={pointIndex<=0} onClick={()=>choosePoint(report.pins[pointIndex-1].id)}><ChevronLeft size={14}/>Prev</button>
              <button type="button" aria-label="Next point" disabled={pointIndex<0||pointIndex>=report.pins.length-1} onClick={()=>choosePoint(report.pins[pointIndex+1].id)}>Next<ChevronRight size={14}/></button>
            </div></div>
            <div className={ui.pointIdentity}><div className={ui.pointChooser}>
                <select id="loop-point-jump" aria-label="Inspect point" value={pinId} onChange={e=>choosePoint(e.target.value)}>
                  {report.pins.map((point,i)=><option key={point.id} value={point.id}>Point {i+1} of {totalPoints}</option>)}
                </select><ChevronRight size={12} aria-hidden="true"/></div>
              <h3>{locality(p)||'Search location'}{p?.rowIdx!=null&&p.colIdx!=null&&<small>R{p.rowIdx+1} · C{p.colIdx+1}</small>}</h3>
              {p&&<p>Requested location · {coordinate(p,4)}</p>}
            </div>
            {modernPoint && p && <ConversationPointTurnReceipt recordingHref={videoFiles[0]?receiptUrl(videoFiles[0]):undefined} report={report} point={p} turn={turn} data={observations} loading={observationsBusy} onTurn={chooseTurn}/>}
            {!modernPoint && p && <div className={ui.rankStrip} role="group" aria-label="Ranks at this point">
              {turns.map(t=>{
                const rank = pointRanks?.[t.turn - 1];
                const { label, description, fill } = conversationRankAppearance(rank);
                return <button key={t.turn} type="button" aria-label={'Turn '+t.turn+', '+description} title={description} data-recommended={isTurnRecommendation(rank) || undefined} aria-pressed={turn===t.turn} onClick={()=>chooseTurn(t.turn)}>
                  <span>T{t.turn}</span><b><i aria-hidden="true" style={{backgroundColor:fill}}/>{label}</b>
                </button>;
              })}
            </div>}
            {!modernPoint && <p className={ui.question}>{selected.prompt??'No prompt received'}</p>}
            <details className={ui.captureDetails}><summary>Capture details</summary>
            <dl className={ui.receiptFacts}><div><dt>Name in reply</dt><dd aria-live="polite">{pointRanks?.[turn-1]==='absent'?'20+ · Not found':selectedObservation?.mentions?.[0]===true?'Present':selectedObservation?.mentions?.[0]===false&&!modernPoint?'Absent in candidate':observationsBusy?'Reading…':'Unknown'}</dd></div><div><dt>Capture</dt><dd>{TURN_STATES[selected.state]??'Unknown'}</dd></div></dl>
            {modernPoint&&<div className={ui.quote}>
              {selectedObservation?.state==='UNAVAILABLE'&&<p>{selectedObservation.reason??'Reply text unavailable.'}</p>}
              {finalHref?<a className={ui.receiptLink} href={finalHref} target="_blank" rel="noreferrer"><FileText size={14}/>Open final conversation XML<ArrowUpRight size={14}/></a>:<p>Final XML unavailable for this point.</p>}
            </div>}
            {report.id===id && p && modernPoint && !reportOpen(report.status) && ['COMPLETED','FAILED'].includes(p.status) &&
              <ConversationRerun key={id+':'+p.id} scanId={id} selectedPoint={{id:p.id,number:pointIndex+1}}
                completed={report.pins.filter(point=>point.status==='COMPLETED').length} total={totalPoints} onQueued={onRerunQueued} onRefresh={refreshRerunReport}/>}
            <div className={receiptStyles.recording}>
              {video?<video controls preload="metadata" key={pinId+':'+video.name+':'+video.sha256} src={receiptUrl(video)}/>:screenshot?<img key={pinId+':'+screenshot.name+':'+screenshot.sha256} className={styles.previewImage} src={receiptUrl(screenshot)} alt={'Captured phone screenshot, turn '+turn}/>:<div className={receiptStyles.videoPlaceholder}><span className={receiptStyles.playIcon}><Play size={20}/></span><strong>{reportOpen(report?.status)?'Awaiting validated recording':'No validated recording available'}</strong></div>}
            </div>
            {(videoFiles.length>1||videoFiles.length>0&&screens.length>0)&&<><select className={styles.select+' '+styles.screenshotSelect} aria-label="Recording segment" value={playing==='screenshot'?'screenshot':video?.name??''} onChange={e=>setPlaying(e.target.value)}>{videoFiles.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}{screens.length>0&&<option value="screenshot">Show archived screenshot</option>}</select><p className={styles.note}>Session recordings can span multiple turns.</p></>}
            {screens.length>1&&<select className={styles.select+' '+styles.screenshotSelect} aria-label="Screenshot" value={screenshot?.name??''} onChange={e=>{setSelectedArtifact(e.target.value);setPlaying('screenshot')}}>{screens.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select>}
            {reviewConflict && <p className={styles.warning} role="alert">The turn evidence changed before the review could be saved.</p>}
            {modernPoint && videoFiles.length > 0 && !observationsBusy && !observationError &&
              selectedObservation?.state === 'XML_REPLY' && selectedObservation.finalXml?.excerpt &&
              selectedObservation.mentions?.[0] !== true && selectedObservation.rank == null && selectedObservation.absenceReviewKey &&
              <ConversationAbsenceReview key={selectedObservation.absenceReviewKey} scanId={id} pinId={pinId} turn={turn}
                target={report.targetBusiness} evidenceKey={selectedObservation.absenceReviewKey}
                verified={pointRanks?.[turn-1] === 'absent'} onRefresh={refreshAfterReview}/>}
            </details>
            {(modernReport || receiptOrigin === 'competition') && <button type="button" className={receiptStyles.receiptButton} onClick={returnToAnalysis}>
              {receiptOrigin === 'competition' ? <UsersRound size={14} aria-hidden="true"/> : <GitBranch size={14} aria-hidden="true"/>}
              {receiptOrigin === 'competition' ? 'Back to competitors' : receiptOrigin === 'branches' ? 'Back to branches' : 'Explore conversation branches'}<ChevronRight size={14}/>
            </button>}
            <button type="button" className={receiptStyles.receiptButton} onClick={()=>{setExecutive(false);setTab('evidence')}}>Inspect all receipts <ChevronRight size={14}/></button>
          </aside>
          <div className={'report-map-tracker '+styles.stack}>
            {failedPointRetry}
            {modernReport?(totalPoints>1?<CaptureMatrix report={report} pinId={pinId} turn={turn} data={observations} onSelect={openReceipt}/>:finalXmlTable):<>
              <div className={styles.panelGrid}><CoverageChart report={report} onTurn={chooseTurn}/><MentionChart data={observations}/></div>
              <LoopMetrics data={observations}/><CaptureMatrix report={report} pinId={pinId} turn={turn} data={observations} onSelect={openReceipt}/>
            </>}
          </div>
        </div></>}
        {tab==='branches'&&<ConversationBranches selectedFamily={selectedFamily} onSelectFamily={setSelectedFamily} report={report} data={observations} pinId={pinId} onInspect={openReceipt} branchStatus={branchStatus}/>}
        {tab!=='overview'&&tab!=='branches'&&<section className="report-standalone-panel">
          <div className="report-view-heading"><div><h2>{headings[tab].title}</h2><p>{headings[tab].description}</p></div></div>
          {tab==='lifecycle'&&modernPoint&&finalXmlTable}
          {tab==='lifecycle'&&!modernPoint&&<><div className={styles.panel+' '+styles.tableScroll}><table className={styles.table}><thead><tr><th>Turn / prompt</th><th>Submission UTC</th><th>Prompt match</th><th>Candidate status</th><th>Receipts</th></tr></thead><tbody>{turns.map(t=><tr key={t.turn}><td><button type="button" className={styles.link} onClick={()=>chooseTurn(t.turn)}>T{t.turn}</button><br/>{t.prompt??'—'}</td><td>{t.submittedAt??'—'}</td><td>{t.exactPromptMatch===null?'Unknown':t.exactPromptMatch?'Exact':'Mismatch'}</td><td>{TURN_STATES[t.state]??'Unknown'}{t.candidateReview&&<><br/><small>{t.candidateReview.replaceAll('_',' ')}</small></>}</td><td>{turnArtifacts(artifacts,t.turn).length}</td></tr>)}</tbody></table></div><div className={styles.panel}><h3>T{turn} · answer candidate</h3>{candidate?<><button className="report-button" onClick={()=>void loadCandidate()}>Read raw candidate</button>{candidateText!==null&&<pre className={styles.candidate}>{candidateText}</pre>}{candidateError&&<p className={styles.warning}>{candidateError}</p>}<p className={styles.note}>Unverified clipboard text. Charts describe literal names and links in this text, not recommendation intent.</p></>:<p className={styles.note}>No candidate receipt for this turn.</p>}</div></>}
          {tab==='competition'&&<div className={styles.stack}>
            {modernReport && totalPoints>1 && <div className={ui.competitorScope} role="group" aria-label="Competitor locations">
              <button type="button" aria-pressed={!allCompetitorPoints} onClick={()=>setAllCompetitorPoints(false)}>Selected point</button>
              <button type="button" aria-pressed={allCompetitorPoints} onClick={()=>setAllCompetitorPoints(true)}>All points</button>
            </div>}
            {modernReport && allCompetitorPoints && totalPoints>1
              ? <ConversationCompetitorsAcrossPoints report={report} data={observations} loading={observationsBusy} failed={!!observationError} onInspect={openReceipt}/>
              : <ConversationTurnCompetitors report={report} point={p} data={observations} loading={observationsBusy} failed={!!observationError} onInspect={openReceipt}/>}
            <section className={styles.panel}>
              <div className={styles.panelHeading}><h3>Competitor watchlist</h3><span className={styles.badge}>{watchlist.length} of 7 names</span></div>
              <p className={styles.note}>Compare specific names across points. Enter one business per line.</p>
              <form onSubmit={e=>{e.preventDefault();applyWatchlist()}} className={styles.watchlist}>
                <label htmlFor="competitor-names" className={styles.srOnly}>Competitor names, one per line</label>
                <textarea id="competitor-names" className={styles.input} rows={3} maxLength={710} value={watchlistText} onChange={e=>setWatchlistText(e.target.value)} placeholder="Business name, one per line"/>
                <button type="submit" className="report-button report-button-primary">Update comparison</button>
              </form>
              {watchlistError&&<p className={styles.warning} role="alert">{watchlistError}</p>}
            </section>
            {modernReport
              ? <FinalXmlMentions report={report} data={observations} watchlist={watchlist} onInspect={openReceipt}/>
              : <MentionChart data={observations} showAll/>}
            <CaptureMatrix report={report} pinId={pinId} turn={turn} data={observations} onSelect={(next,t)=>{choosePoint(next,t);setTab('lifecycle')}}/>
          </div>}
          {tab==='sources'&&<SourceLedger data={observations}/>}
          {tab==='optimization'&&modernReport&&finalXmlTable}
          {tab==='optimization'&&!modernReport&&<div className={styles.stack}><LoopMetrics data={observations}/><OpeningPassageTable data={observations} totalPoints={totalPoints}/><MentionChart data={observations}/><section className={styles.panel}><h3>Outcomes still require separate evidence</h3><p className={styles.note}>Contact readiness, recommendation intent, calls and bookings are not measured by these clipboard observations. Review the original phone evidence before interpreting a name occurrence as a recommendation.</p></section></div>}
          {tab==='retests'&&<div className={styles.panel}><div className={styles.retestControls}><label htmlFor="conversation-baseline">Baseline run</label><select id="conversation-baseline" className={styles.select} value={baselineId} onChange={e=>setBaselineId(e.target.value)}><option value="">Choose a previous test</option>{scans.filter(s=>s.id!==id).map(s=><option key={s.id} value={s.id}>{s.keyword} · {s.status} · {new Date(s.createdAt).toLocaleString()}</option>)}</select></div>{baselineError&&<p className={styles.warning}>{baselineError}</p>}{compare?<>{!compare.comparable?<p className={styles.warning}>{compare.reasons.join(' ')}</p>:<><p className={styles.note}>Matched planned location and question chain. Search surface, observed location and recommendations are not yet verified.</p><table className={styles.table}><thead><tr><th>Receipt coverage</th><th>Baseline</th><th>Current</th><th>Delta</th></tr></thead><tbody>{compareFields.map(k=><tr key={k}><th>{k==='repliesObserved'?'Live reply checkpoints':k==='repliesArchived'?'Replies established from XML':k==='finalXml'?'Final XML archives':k==='matchedPrompts'?'Exact prompt matches':k.charAt(0).toUpperCase()+k.slice(1)}</th><td>{compare.previous[k]}</td><td>{compare.current[k]}</td><td>{compare.current[k]-compare.previous[k]}</td></tr>)}</tbody></table><p className={styles.note}>Semantic improvement: not measured.</p></>}</>:<p className={styles.note}>Select a separate completed or failed run to compare evidence coverage.</p>}</div>}
          {tab==='evidence'&&<><div className={styles.panelGrid}><div className={styles.panel}><h3>Original recordings</h3>{videoFiles.length?videoFiles.map(a=><div key={pinId+':'+a.name} style={{marginBottom:12}}><video controls preload="none" className={styles.previewImage} src={receiptUrl(a)}/><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a></div>):<p className={styles.note}>No validated video segments received.</p>}{progress?.recordingTerminal&&<p className={styles.note}>Recorder: {progress.recordingTerminal.reason} · {progress.recordingTerminal.completed} completed · {progress.recordingTerminal.failed} failed.</p>}</div><div className={styles.panel}><h3>{modernPoint?'Final conversation XML':`T${turn} UI evidence`}</h3>{modernPoint?<>{finalHref&&finalFile?<><a className={styles.link} href={finalHref} target="_blank" rel="noreferrer">Open final conversation XML</a><small className={styles.cellNote}>{finalFile.at} · {(finalFile.bytes/1024).toFixed(1)} KB</small></>:<p className={styles.note}>Final XML unavailable for this point.</p>}</>:<><p className={styles.note}>Current captures use session video and UI XML. Screenshots are optional historical receipts.</p>{xmlFiles.length?<ul className={styles.xmlList}>{xmlFiles.map(a=><li key={pinId+':'+a.name}><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a><small className={styles.cellNote}>{a.at} · {(a.bytes/1024).toFixed(1)} KB</small></li>)}</ul>:<p className={styles.note}>No validated UI XML received for this turn.</p>}</>}{screenshot&&<details><summary className={styles.link}>Archived screenshots · {screens.length}</summary><img key={pinId+':'+screenshot.name+':'+screenshot.sha256} className={styles.previewImage} src={receiptUrl(screenshot)} alt={'Archived phone screenshot for turn '+turn}/><select className={styles.select+' '+styles.screenshotSelect} value={screenshot.name} onChange={e=>setSelectedArtifact(e.target.value)} aria-label="Select archived screenshot">{screens.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}</select></details>}</div></div><div className={styles.panel+' '+styles.tableScroll}><h3>Artifact ledger · {artifacts.length} validated files</h3><table className={styles.table}><thead><tr><th>File</th><th>Size</th><th>Captured UTC</th><th>SHA-256</th></tr></thead><tbody>{artifacts.map(a=><tr key={a.name}><td><a className={styles.link} href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a></td><td>{(a.bytes/1024).toFixed(1)} KB</td><td>{a.at}</td><td title={a.sha256}>{a.sha256?.slice(0,16)}…</td></tr>)}</tbody></table>{!artifacts.length&&<p className={styles.note}>No files received yet.</p>}{collectorErrorCount>0&&<p className={styles.warning}>The collector reported {collectorErrorCount} {collectorErrorCount===1?'error':'errors'} at this point. Only validated files are listed.</p>}</div></>}
          {tab==='evidence'&&p?.insights?.conversation?.previousCaptures?.map(capture=>
            <details className={ui.archiveIndex} key={capture.attemptId}>
              <summary>Previous run · Point {pointIndex+1} · {new Date(capture.archivedAt).toLocaleString()}</summary>
              <div className={styles.panel+' '+styles.tableScroll}><table className={styles.table}>
                <thead><tr><th>Saved receipt</th><th>Captured UTC</th></tr></thead>
                <tbody>{capture.artifacts.map(file=><tr key={file.name}><td>
                  <a className={styles.link} href={receiptUrl(file,p.id,capture.attemptId)} target="_blank" rel="noreferrer">{file.name}</a>
                </td><td>{file.at}</td></tr>)}</tbody>
              </table></div>
            </details>)}
          {tab==='evidence'&&modernReport&&totalPoints>1&&<details className={ui.archiveIndex}><summary>XML receipts for all {totalPoints} points</summary><div className={styles.panel+' '+styles.tableScroll}>
            <h3>Final conversation receipts</h3>
            <table className={styles.table}><thead><tr><th>Point</th><th>Coordinates</th><th>Final XML</th></tr></thead><tbody>
              {report?.pins.map((point,index)=>{
                const file=finalXmlReceipt(point);
                return <tr key={point.id}><th>Point {index+1}</th><td>{coordinate(point,5)}</td><td>{file?<a className={styles.link} href={receiptUrl(file,point.id)} target="_blank" rel="noreferrer">Open final conversation XML</a>:'Unavailable'}</td></tr>;
              })}
            </tbody></table>
          </div></details>}
        </section>}
        {tab==='overview'&&<details className={ui.captureOverview}><summary>Scan evidence summary</summary>
          <ConversationHeadline report={report} data={observations} loading={observationsBusy} failed={!!observationError}/>
        </details>}
      </section>
    </div>}
    </div>
  </div>;
}
