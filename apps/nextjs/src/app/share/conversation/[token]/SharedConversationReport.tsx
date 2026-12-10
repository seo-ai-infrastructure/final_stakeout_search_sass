'use client';

import { useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronLeft, ChevronRight, Download, GitBranch, MapPin, Search, Sparkles, UsersRound } from 'lucide-react';
import { conversationRankAppearance, conversationRankTextColor, CONVERSATION_RANK_SCALE, RECOMMENDED_GOLD } from '@/lib/conversationRankMarker';
import { conversationListRank, isTurnRecommendation } from '@/lib/conversationTurnRank';
import { conversationMapMetrics } from '@/lib/conversationMapMetrics';
import type { ConversationShareSnapshot, SharedConversationPoint, SharedConversationTurn } from '@/lib/conversationShareSnapshot';
import PointTurnTimeline, {outcomeLabel} from '@/app/(dashboard)/admin/ai-conversations/ConversationTurnTimeline';
import ConversationMapMetrics from '@/app/(dashboard)/admin/ai-conversations/ConversationMapMetrics';
import ui from '@/app/(dashboard)/admin/ai-conversations/ConversationWorkspace.module.css';
import styles from '@/app/(dashboard)/admin/ai-conversations/ConversationReport.module.css';
import timelineStyles from '@/app/(dashboard)/admin/ai-conversations/ConversationPointTurnReceipt.module.css';
import receiptStyles from '@/components/ReportPointInspector.module.css';
import '@/components/report-workspace.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import { SharedBranches, SharedCompetitors } from './SharedAnalysisTabs';
import guest from './SharedConversationReport.module.css';

const ReportMap = dynamic(() => import('@/app/(dashboard)/admin/ai-conversations/ConversationReportMap'), {
  ssr: false,
  loading: () => <div className="report-map-canvas flex items-center justify-center text-xs">Loading search locations…</div>,
});
const sections = [
  {id:'overview', label:'Overview', Icon:MapPin},
  {id:'branches', label:'Branch trace', Icon:GitBranch},
  {id:'turns', label:'Turn evidence', Icon:Sparkles},
  {id:'competitors', label:'Competitors', Icon:UsersRound},
] as const;
type Section = typeof sections[number]['id'];
type Inspect = (id: string, turn?: number) => void;
const locality = (point: SharedConversationPoint) => [point.city, point.stateCode].filter(Boolean).join(', ');
const coordinates = (point: SharedConversationPoint, digits=6) => point.lat.toFixed(digits)+', '+point.lng.toFixed(digits);

function resultLabel(step: SharedConversationTurn) {
  const {label} = conversationRankAppearance(step.rank);
  const secondary = isTurnRecommendation(step.rank) ? conversationListRank(step.rank) : null;
  return secondary ? label + ' · #' + secondary : label;
}

function PointMatrix({points, active, turn, onInspect}:{
  points: SharedConversationPoint[]; active: string; turn: number; onInspect: Inspect;
}) {
  return <section className={styles.panel}>
    <div className={styles.panelHeading}><div><span className={styles.kicker}>POINT × TURN</span><h3>Grid capture matrix</h3></div>
      <span className={styles.note}>Select a cell to inspect its turn</span></div>
    <div className={styles.matrixGrid}>{points.map(point => <div className={styles.matrixPoint} key={point.id} data-selected={point.id === active}>
      <div className={styles.matrixPointHead}><b>Point {String(point.number).padStart(2,'0')}</b><small>{point.status.toLowerCase()}</small></div>
      <div className={styles.matrixCells}>{point.turns.map(step => {
        const appearance = conversationRankAppearance(step.rank);
        const recommended = isTurnRecommendation(step.rank);
        const reading = step.rank === null ? step.matrixStatus : resultLabel(step);
        return <button type="button" key={step.turn} data-state={step.rank===null?'UNKNOWN':'rank'} data-recommended={recommended || undefined}
          aria-pressed={point.id === active && turn === step.turn}
          aria-label={'Point '+point.number+', turn '+step.turn+', '+appearance.description} title={appearance.description}
          onClick={() => onInspect(point.id,step.turn)} style={step.rank===null?undefined:{backgroundColor:appearance.fill,color:conversationRankTextColor(appearance.fill)}}>
          <small>T{step.turn}</small><strong>{reading}</strong></button>;
      })}</div>
    </div>)}</div>
    <div className={styles.legend} aria-label="Capture matrix key">
      <span><b className={styles.recommendedKey} style={{backgroundColor:RECOMMENDED_GOLD,color:conversationRankTextColor(RECOMMENDED_GOLD)}}>R</b>Lead recommendation</span>
      {CONVERSATION_RANK_SCALE.map(({key,label,fill}) => <span key={key}><i aria-hidden="true" style={{backgroundColor:fill}}/>{label}</span>)}
      <span>M · Named without a numbered rank</span><span>20+ · Not found in the reviewed turn</span><span>Read · reply available, rank unknown</span><span>Live / Saved · reply checkpoint</span><span>S · submitted</span><span>— · unknown</span>
    </div>
  </section>;
}

function PrintReport({snapshot}: {snapshot: ConversationShareSnapshot}) {
  const metrics = conversationMapMetrics(new Map(snapshot.points.map(point => [point.id,point.turns.map(step=>step.rank)])));
  const counts = (part:number,total:number) => total ? part+' / '+total+' points' : '—';
  return <section className={ui.printOnly+' '+guest.print} aria-label="Printable report">
    <header><b>Stakeout Search</b><h1>AI Conversation Loop Report</h1>
      <p>{snapshot.targetBusiness} · {locality(snapshot.points[0])} · {snapshot.points.length} search locations</p>
      <p>{snapshot.keyword}</p>
    </header>
    <dl>
      <div><dt>T1 visibility</dt><dd>{counts(metrics.firstVisible,metrics.firstKnown)}</dd></div>
      <div><dt>T4 retention</dt><dd>{counts(metrics.retained,metrics.retentionEligible)}</dd></div>
      <div><dt>Avg ranked position</dt><dd>{metrics.averageRank === null ? '—' : '#'+metrics.averageRank.toFixed(1)}</dd></div>
      <div><dt>Unranked mentions</dt><dd>{metrics.knownTurns ? metrics.mentions : '—'}</dd></div>
    </dl>
    <h2>Grid capture matrix</h2><table><thead><tr><th>Location</th>{snapshot.points[0].turns.map(step=><th key={step.turn}>T{step.turn}</th>)}</tr></thead>
      <tbody>{snapshot.points.map(point=><tr key={point.id}><th>Point {String(point.number).padStart(2,'0')}</th>
        {point.turns.map(step=><td key={step.turn}>{resultLabel(step)}</td>)}</tr>)}</tbody>
    </table>
    <p>R · Lead recommendation　 M · Mention without a list rank　 20+ · Not found　 — · Rank unknown</p>
    <h2>Conversation prompts</h2><ol>{snapshot.points[0].turns.map(step=><li key={step.turn}>{step.prompt || 'Prompt unavailable'}</li>)}</ol>
  </section>;
}

function TurnEvidence({point, turn, choose, onInspect}:{
  point:SharedConversationPoint; turn:number; choose:(turn:number)=>void; onInspect:Inspect;
}) {
  return <section className="report-standalone-panel">
    <div className="report-view-heading"><div><h2>Turn evidence</h2><p>The prompt, observed outcome, and reply excerpt at Point {point.number}.</p></div></div>
    <div className={styles.turns+' '+ui.turnPath} role="group" aria-label="Select evidence turn">
      {point.turns.map(step=><button type="button" key={step.turn} aria-pressed={turn===step.turn} onClick={()=>choose(step.turn)}>
        <b>T{step.turn} · {step.turn===1?'INITIAL SEARCH':'FOLLOW-UP'}</b><strong>{step.prompt || 'Prompt unavailable'}</strong>
        <small>{step.submitted ? 'Submitted prompt' : 'Planned prompt'}</small>
      </button>)}
    </div>
    <div className={styles.panel}>{point.turns.filter(step=>step.turn===turn).map(step=><div key={step.turn}>
      <div className={styles.panelHeading}><h3>Turn {step.turn}</h3><span className={styles.badge}>{resultLabel(step)}</span></div>
      <p>{outcomeLabel(step.rank,step.rankSource)}</p>
      {step.recommendationExcerpt && <div className={ui.quote}><blockquote>{step.recommendationExcerpt}</blockquote></div>}
      {step.excerpt && step.excerpt !== step.recommendationExcerpt && <div className={ui.quote}><blockquote>{step.excerpt}</blockquote></div>}
      {!step.recommendationExcerpt && !step.excerpt && <p className={styles.note}>No verified reply excerpt for this turn.</p>}
      <button type="button" className="report-button" onClick={()=>onInspect(point.id,step.turn)}>Show on map <ChevronRight size={14}/></button>
    </div>)}</div>
  </section>;
}

export default function SharedConversationReport({snapshot,initialCompetitors}:{
  snapshot: ConversationShareSnapshot; initialCompetitors: boolean;
}) {
  const [section,setSection] = useState<Section>(initialCompetitors ? 'competitors' : 'overview');
  const [pointIndex,setPointIndex] = useState(0);
  const [turn,setTurn] = useState(1);
  const [spotlight,setSpotlight] = useState(false);
  const [legendHost,setLegendHost] = useState<HTMLDivElement|null>(null);
  const inspector = useRef<HTMLElement>(null);
  const point = snapshot.points[pointIndex];
  const ranks = useMemo(() => new Map(snapshot.points.map(p => [p.id,p.turns.map(t=>t.rank)])), [snapshot]);
  const geometry = useMemo(() => ({id:snapshot.createdAt,pins:snapshot.points.map(({id,lat,lng})=>({id,lat,lng}))}), [snapshot]);
  const chooseTurn = (value:number) => {setTurn(value);setSpotlight(true);};
  function inspect(id:string,value?:number) {
    const index=snapshot.points.findIndex(p=>p.id===id);
    if(index<0) return;
    setPointIndex(index);
    if(value) chooseTurn(value);
    setSection('overview');
    requestAnimationFrame(() => inspector.current?.focus({preventScroll:window.innerWidth>760}));
  }
  function choosePoint(id:string) {
    const index=snapshot.points.findIndex(p=>p.id===id);
    if(index>=0) setPointIndex(index);
  }
  return <main className={'report-workspace '+styles.work+' '+ui.workspace}>
    <div className={ui.shell}>
      <header className={ui.masthead}>
        <div className={ui.identity}><img src="/favicon.ico" width="32" height="32" alt=""/><div><span>Stakeout Search</span><h1>AI Conversation Loop Report</h1></div></div>
        <div className={ui.scanIdentity}><strong>{snapshot.targetBusiness}</strong><span>{locality(snapshot.points[0]) && locality(snapshot.points[0])+' · '}{snapshot.points.length} search {snapshot.points.length===1?'location':'locations'}</span></div>
        <div className={ui.query}><Search size={14} aria-hidden="true"/><span>Query</span><strong>{snapshot.keyword}</strong></div>
      </header>
      <div className={ui.commandBar}>
        {section==='overview'&&<div className={ui.turnSwitch} role="group" aria-label="Select conversation turn">
          <button type="button" aria-pressed={!spotlight} onClick={()=>setSpotlight(false)}>All turns</button>
          {point.turns.map(step=><button type="button" key={step.turn} aria-pressed={spotlight&&turn===step.turn} aria-label={'Turn '+step.turn}
            title={step.prompt || undefined} onClick={()=>chooseTurn(step.turn)}>T{step.turn}</button>)}
        </div>}
        <div className={ui.commands}><button type="button" className="report-button" onClick={()=>window.print()}><Download size={15}/>Export PDF</button></div>
      </div>
      <PrintReport snapshot={snapshot}/>
      <div className={'report-layout '+ui.analyst}>
        <div className={ui.explorer}><nav className="report-navigation" aria-label="Report sections">
          {sections.map(({id,label,Icon})=><button key={id} type="button" aria-current={section===id?'page':undefined} onClick={()=>setSection(id)}><Icon size={17} aria-hidden="true"/><span>{label}</span></button>)}
        </nav></div>
        <section aria-label="Scan analysis" className="report-content">
          {section!=='overview'&&<div className={styles.pointControls}><div><label htmlFor="shared-point-picker">Inspect point</label>
            <select id="shared-point-picker" className={styles.select} value={point.id} onChange={e=>choosePoint(e.target.value)}>
              {snapshot.points.map(p=><option key={p.id} value={p.id}>Point {String(p.number).padStart(2,'0')} · {p.status}</option>)}</select></div></div>}
          {section==='overview'&&<>
            <div ref={setLegendHost} className={ui.legendHost}/>
            <ConversationMapMetrics turnRanks={ranks}/>
            <div className="report-map-workspace">
              <section className="report-map-column" aria-label="Conversation map">
                <ReportMap legendHost={legendHost} report={geometry} pinId={point.id} activeTurn={spotlight?turn:null} metric="off" turnRanks={ranks} onPoint={inspect}/>
                <div className={'report-map-context '+ui.locationNote}><span>{coordinates(point)}</span><span>Requested location · Google location not verified</span></div>
              </section>
              <aside ref={inspector} tabIndex={-1} aria-label="Point receipt" className={'report-map-inspector '+receiptStyles.inspector+' '+ui.receipt}>
                <div className={receiptStyles.header}><h2>Point receipt</h2><div className={receiptStyles.navigation}>
                  <button type="button" aria-label="Previous point" disabled={pointIndex===0} onClick={()=>setPointIndex(pointIndex-1)}><ChevronLeft size={14}/>Prev</button>
                  <button type="button" aria-label="Next point" disabled={pointIndex>=snapshot.points.length-1} onClick={()=>setPointIndex(pointIndex+1)}>Next<ChevronRight size={14}/></button>
                </div></div>
                <div className={ui.pointIdentity}><div className={ui.pointChooser}>
                  <select value={point.id} aria-label="Inspect point" onChange={e=>choosePoint(e.target.value)}>
                    {snapshot.points.map(p=><option value={p.id} key={p.id}>Point {p.number} of {snapshot.points.length}</option>)}
                  </select><ChevronRight size={12} aria-hidden="true"/></div>
                  <h3>{locality(point) || 'Search location'}{point.rowIdx!=null&&point.colIdx!=null&&<small>R{point.rowIdx+1} · C{point.colIdx+1}</small>}</h3>
                  <p>Requested location · {coordinates(point,4)}</p>
                </div>
                <div className={timelineStyles.receipt}><PointTurnTimeline steps={point.turns} turn={turn} onTurn={chooseTurn}/></div>
                <button type="button" className={receiptStyles.receiptButton} onClick={()=>setSection('branches')}><GitBranch size={14}/>Explore conversation branches <ChevronRight size={14}/></button>
              </aside>
              <div className={'report-map-tracker '+styles.stack}><PointMatrix points={snapshot.points} active={point.id} turn={turn} onInspect={inspect}/></div>
            </div>
          </>}
          {section==='branches'&&<SharedBranches snapshot={snapshot} point={point} onInspect={inspect}/>}
          {section==='turns'&&<TurnEvidence point={point} turn={turn} choose={chooseTurn} onInspect={inspect}/>}
          {section==='competitors'&&<SharedCompetitors snapshot={snapshot} point={point} onInspect={inspect}/>}
        </section>
      </div>
    </div>
  </main>;
}
