'use client';
import { aggregateObservations, phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { FINAL_XML_NAME, FINAL_XML_VERSION } from '@stakeout/core/conversationCapture';
import { reportTurns, turnCoverage, TURN_STATES, type ConversationReport } from '@/lib/conversationReport';
import { CONVERSATION_RANK_SCALE, RECOMMENDED_GOLD, conversationRankAppearance, conversationRankTextColor } from '@/lib/conversationRankMarker';
import { turnRankValue } from '@/lib/conversationTurnRank';
import { ArrowUpRight, FileText } from 'lucide-react';
import styles from './ConversationReport.module.css';
import xmlStyles from './ConversationXmlEvidence.module.css';

export type ObservationSet = { names:string[]; observations:CandidateObservation[]; readFailureCount?:number; generatedAt:string };
export const percent=(rate:number|null|undefined)=>rate==null?'—':Math.round(rate*100)+'%';
const colors=['#f46b6e','#e8c665','#82b0c7','#b49ad5','#9ac5b0','#dcad8a','#a9b4c0','#b7c477'];

type Point = ConversationReport['pins'][number];

function reviewedTargetAbsent(observation:CandidateObservation|undefined,firstName:string|undefined,target:string) {
  return !!firstName&&phraseKey(firstName)===phraseKey(target)&&turnRankValue(observation)==='absent';
}

export function finalXmlReceipt(point?:Point) {
  return point?.insights?.conversation?.progress?.artifacts.find(file=>file.name===FINAL_XML_NAME);
}

export function usesFinalXml(point?:Point) {
  const conversation=point?.insights?.conversation;
  return (conversation?.progress?.templateVersion??conversation?.templateVersion)===FINAL_XML_VERSION||!!finalXmlReceipt(point);
}

export function receiptObservation(data:ObservationSet|null, point:Point|undefined, turn:number) {
  const sha=finalXmlReceipt(point)?.sha256;
  if(!sha)return undefined;
  return data?.observations.find(o=>o.pinId===point?.id&&o.turn===turn&&o.sha256===sha&&
    (o.finalXml ? o.finalXml.name===FINAL_XML_NAME&&o.finalXml.sha256===sha : o.state==='UNAVAILABLE'));
}

export type XmlReadState = 'readable' | 'noExcerpt' | 'unread' | 'failed' | 'noArchive';

export function xmlReadState(point:Point, observation:CandidateObservation|undefined):XmlReadState {
  if (!finalXmlReceipt(point)) return 'noArchive';
  if (!observation) return 'unread';
  if (observation.readError==='RECEIPT_READ_FAILED') return 'failed';
  if (observation.state==='XML_REPLY'&&observation.finalXml?.excerpt) return 'readable';
  return observation.finalXml ? 'noExcerpt' : 'failed';
}

const readLabels:Record<XmlReadState,string> = {
  readable:'Readable reply', noExcerpt:'No attributable excerpt', unread:'XML unread',
  failed:'XML read failed', noArchive:'No XML receipt',
};

export function CoverageChart({report,onTurn}:{report:ConversationReport|null;onTurn:(turn:number)=>void}){
  const rows=turnCoverage(report);
  const modern=report?.pins.some(usesFinalXml);
  const mixed=modern&&report?.pins.some(point=>!usesFinalXml(point));
  const total=report?.totalPins??report?.pins.length??0;
  return <section className={styles.panel}>
    <div className={styles.panelHeading}><h3>{modern?'Reply coverage by turn':'Candidate coverage by turn'}</h3>
      <span className={styles.note}>{total} requested {total===1?'point':'points'}</span></div>
    <div className={styles.captureBars}>{rows.map(r=>{
      const captured=modern?r.repliesObserved+r.repliesArchived+r.candidates:r.candidates;
      const segments=[
        {count:r.repliesObserved,color:'#de5559',label:'live checkpoints'},
        {count:r.repliesArchived,color:'#82b0c7',label:'replies recovered from XML'},
        {count:r.candidates,color:modern?'#b49ad5':'#de5559',label:'saved candidates'},
        {count:Math.max(0,r.submitted-captured),color:'#b89b52',label:'submissions only'},
        {count:Math.max(0,r.total-r.submitted),color:'#2d363c',label:'without submission'},
      ];
      const description=segments.filter(part=>part.count).map(part=>part.count+' '+part.label).join(', ');
      return <button key={r.turn} type="button" onClick={()=>onTurn(r.turn)} aria-label={`Select turn ${r.turn}. ${description || 'No points'}`} title={description}>
        <b>T{r.turn}</b><span aria-hidden="true" className={styles.barTrack+' '+xmlStyles.segmentTrack}>{segments.filter(part=>part.count).map(part=>
          <i key={part.label} style={{width:part.count/r.total*100+'%',background:part.color}}/>)}</span>
        <strong>{captured}<small> / {r.total}</small></strong>
      </button>;
    })}</div>
    <div className={styles.legend}>{modern&&<><span><i style={{background:'#de5559'}}/>Live checkpoint</span><span><i style={{background:'#82b0c7'}}/>Recovered from XML</span></>}
      {(!modern||mixed)&&<span><i style={{background:modern?'#b49ad5':'#de5559'}}/>Candidate saved</span>}
      <span><i style={{background:'#b89b52'}}/>Submitted only</span><span><i style={{background:'#2d363c'}}/>No submission recorded</span></div>
    <p className={styles.note}>{modern?'A checkpoint records that a reply appeared. The final XML supplies any retained reply text.':'Counts show saved, unverified candidates across the requested points.'}</p>
  </section>;
}

export function FinalXmlPointTable({report,point,data,receiptHref,onTurn}:{
  report:ConversationReport; point:Point; data:ObservationSet|null; receiptHref:string|null; onTurn:(turn:number)=>void;
}){
  const pointNumber=report.pins.findIndex(p=>p.id===point.id)+1;
  return <section className={styles.panel+' '+xmlStyles.evidencePanel}>
    <div className={styles.panelHeading}><h3>Turn evidence · Point {pointNumber}</h3>
      {receiptHref&&<a className={xmlStyles.action} href={receiptHref} target="_blank" rel="noreferrer"><FileText aria-hidden="true" size={14}/>Open final XML<ArrowUpRight aria-hidden="true" size={14}/></a>}
    </div>
    <ol className={xmlStyles.turnList}>{reportTurns(report,point.id).map(t=>{
      const observation=receiptObservation(data,point,t.turn);
      const state=xmlReadState(point,observation);
      const names=state==='readable'?data?.names.filter((_,i)=>observation?.mentions?.[i]===true)??[]:[];
      const absent=reviewedTargetAbsent(observation,data?.names[0],report.targetBusiness);
      return <li className={xmlStyles.turnRow} key={t.turn}>
        <div className={xmlStyles.prompt}><span className={xmlStyles.overline}>Turn {t.turn}</span><h4>{t.prompt??'Prompt unavailable'}</h4>
          <details className={xmlStyles.checkpoint}><summary>{TURN_STATES[t.state]??'Capture status unknown'}</summary>
            <dl><dt>Submitted</dt><dd>{t.submittedAt?<time dateTime={t.submittedAt}>{t.submittedAt}</time>:'No checkpoint'}</dd>
              {t.state==='REPLY_OBSERVED'&&t.terminalAt&&<><dt>Reply observed</dt><dd><time dateTime={t.terminalAt}>{t.terminalAt}</time></dd></>}
              <dt>Prompt match</dt><dd>{t.exactPromptMatch===true?'Exact':t.exactPromptMatch===false?'Mismatch':'Unknown'}</dd></dl>
          </details>
        </div>
        <div className={xmlStyles.reply}>
          {state==='readable'?<>
            {observation?.finalXml?.excerpt&&<blockquote>{observation.finalXml.excerpt}</blockquote>}
            {names.length>0&&<p className={xmlStyles.names}><span>Named in reply</span> {names.join(' · ')}</p>}
            {absent?<p className={styles.note}>{report.targetBusiness} was not mentioned in the reviewed turn.</p>:
              !names.length&&<p className={styles.note}>Tracked-name mentions stay unknown.</p>}
          </>:<p className={xmlStyles.readState}>{readLabels[state]}</p>}
        </div>
        <button type="button" className={xmlStyles.action} onClick={()=>onTurn(t.turn)} aria-label={`Inspect turn ${t.turn} at point ${pointNumber}`}>
          Inspect turn <span className={styles.srOnly}>{t.turn}</span><ArrowUpRight aria-hidden="true" size={14}/>
        </button>
      </li>;
    })}</ol>
  </section>;
}

export function FinalXmlMentions({report,data,watchlist=[],onInspect}:{
  report:ConversationReport|null; data:ObservationSet|null; watchlist?:string[]; onInspect?:(pinId:string,turn:number)=>void;
}){
  const requested=report?[report.targetBusiness,...watchlist]:[];
  const names=data?.names??requested.filter((name,i)=>requested.findIndex(n=>phraseKey(n)===phraseKey(name))===i);
  const points=report?.pins??[], total=report?.totalPins??points.length;
  const turns=[1,2,3,4].map(turn=>{
    const entries=points.map((point,index)=>{
      const observation=receiptObservation(data,point,turn);
      return {point,number:index+1,state:xmlReadState(point,observation),observation};
    });
    const readable=entries.filter(e=>e.state==='readable');
    const unread=entries.filter(e=>e.state==='unread').length;
    return {turn,entries,readable,unread};
  });
  return <section className={styles.panel+' '+xmlStyles.watchPanel}>
    <h3>Names in reply text</h3>
    {names.length?<div className={xmlStyles.watchScroll}><table className={xmlStyles.watchTable}>
      <caption className={styles.srOnly}>Watched names found in retained reply text at the requested points</caption>
      <thead><tr><th scope="col">Tracked name</th>{turns.map(row=><th scope="col" key={row.turn}>T{row.turn}
        {total>1&&<small>{row.readable.length}/{total} readable</small>}</th>)}</tr></thead>
      <tbody>{names.map((name,index)=><tr key={name}><th scope="row">{name}</th>{turns.map(row=>{
        const seen=row.readable.filter(item=>item.observation?.mentions?.[index]===true);
        const absent=index===0&&report?row.readable.filter(item=>reviewedTargetAbsent(item.observation,name,report.targetBusiness)):[];
        if(seen.length||absent.length){
          const unknown=row.readable.length-seen.length-absent.length;
          return <td key={row.turn}>{[{matching:seen,label:'Seen'},{matching:absent,label:'Not mentioned'}].map(({matching,label})=>{
            if(!matching.length)return null;
            const count=total===1?label:matching.length+' '+label.toLowerCase();
            if(!onInspect)return <strong key={label}>{count} </strong>;
            const inspect=(item:typeof matching[number])=><button type="button" key={item.point.id} className={xmlStyles.action} aria-label={`Inspect ${name} at point ${item.number}, turn ${row.turn}`} onClick={()=>onInspect(item.point.id,row.turn)}>{matching.length===1?count:'Point '+item.number}<ArrowUpRight aria-hidden="true" size={12}/></button>;
            return matching.length===1?inspect(matching[0]):
              <details key={label} className={xmlStyles.matches}><summary aria-label={`${name} at turn ${row.turn}, ${count}`}>{count}</summary>{matching.map(inspect)}</details>;
          })}{absent.length>0&&unknown>0&&<small>{unknown} unknown</small>}</td>;
        }
        const soleState=row.entries[0]?.state??'noArchive';
        const unreadLabel=row.entries.length&&row.entries.every(item=>item.state===soleState)
          ? ({unread:'Unread',noArchive:'No XML',failed:'Read failed',noExcerpt:'No excerpt',readable:'Unknown'} as const)[soleState]
          :row.unread?'Unread / unavailable':'Unavailable';
        return <td key={row.turn}>{row.readable.length?'Unknown':unreadLabel}</td>;
      })}</tr>)}</tbody>
    </table></div>:<p className={styles.note}>Select a scan to see tracked names.</p>}
    <p className={styles.note}>Seen means the name appeared in retained reply text. A full-turn recording review can confirm the tracked business was not mentioned.</p>
  </section>;
}

export function MentionChart({data,showAll=false}:{data:ObservationSet|null;showAll?:boolean}){
  const names=data?.names.slice(0,showAll?8:1)??[];
  const series=names.map((name,i)=>{const stats=aggregateObservations(data?.observations??[],i);return {name,index:i,values:stats.byTurn,stats}});
  const any=series.some(s=>s.values.some(v=>v.readable>0));
  const x=(i:number)=>42+i*122,y=(rate:number)=>155-rate*120;
  return <section className={styles.panel}>
    <div className={styles.panelHeading}><div><span className={styles.kicker}>LITERAL NAME OBSERVATIONS</span><h3>{showAll?'Tracked names across the conversation':'Business mention progression'}</h3></div><span className={styles.badge}>Candidate text</span></div>
    {any?<><svg className={styles.lineChart} viewBox="0 0 450 190" role="img" aria-label="Literal name occurrence rate among readable candidate texts, from turn one to turn four. Exact counts are listed below.">
      {[0,.5,1].map(rate=><g key={rate}><line x1="42" y1={y(rate)} x2="408" y2={y(rate)} stroke="#354047" strokeDasharray="3 5"/><text x="30" y={y(rate)+4} textAnchor="end" fill="#a1abad" fontSize="10">{Math.round(rate*100)}%</text></g>)}
      {[1,2,3,4].map((t,i)=><text key={t} x={x(i)} y="179" textAnchor="middle" fill="#cdd6d9" fontSize="11">T{t}</text>)}
      {series.map(s=><g key={s.name}>{s.values.map((v,i)=>v.rate===null?null:<g key={v.turn}>{i>0&&s.values[i-1].rate!==null&&<line x1={x(i-1)} y1={y(s.values[i-1].rate!)} x2={x(i)} y2={y(v.rate)} stroke={colors[s.index]} strokeWidth={s.index===0?3:2}/>}<circle cx={x(i)} cy={y(v.rate)} r={s.index===0?5:3.5} fill={colors[s.index]} stroke="#171c1f" strokeWidth="2"><title>{s.name} · T{v.turn}: {v.seen} of {v.readable} readable candidates ({percent(v.rate)})</title></circle></g>)}</g>)}
    </svg><div className={styles.legend}>{series.map(s=><span key={s.name}><i style={{background:colors[s.index]}}/>{s.name}</span>)}</div>
    <div className={styles.tableScroll}><table className={styles.table}><caption className={styles.srOnly}>Exact literal mention counts and eligible candidate denominators</caption><thead><tr><th>Name</th>{[1,2,3,4].map(t=><th key={t}>T{t}</th>)}{showAll&&<><th>Full-loop retention</th><th>Late discovery</th></>}</tr></thead><tbody>{series.map(s=><tr key={s.name}><th>{s.name}</th>{s.values.map(v=><td key={v.turn}>{v.readable?<><b>{percent(v.rate)}</b><small className={styles.cellNote}>{v.seen} / {v.readable} readable</small></>:'—'}</td>)}{showAll&&<><td>{percent(s.stats.retention)}<small className={styles.cellNote}>{s.stats.retained} / {s.stats.initial} eligible</small></td><td>{percent(s.stats.lateRate)}<small className={styles.cellNote}>{s.stats.late} / {s.stats.initiallyAbsent} eligible</small></td></>}</tr>)}</tbody></table></div>{showAll&&<p className={styles.note}>Retention and late discovery include only complete four-turn chains. Their denominators are points with a T1 name mention and points without a T1 name mention, respectively.</p>}</>:<div className={styles.chartEmpty}><span className={styles.emptyPlot} aria-hidden="true"/><strong>No readable candidate observations yet</strong><p>Counts appear when a matched candidate and its turn-completion XML are available and candidate text passes its checksum check.</p></div>}
    <p className={styles.note}>Name occurrence in unverified text, including negative mentions. Gaps mean unavailable data. These are not recommendation or conversion rates.</p>
  </section>;
}

export function OpeningPassageTable({data,totalPoints}:{data:ObservationSet|null;totalPoints:number}){
  const rows=aggregateObservations(data?.observations??[],0).byTurn;
  return <section className={styles.panel+' '+styles.tableScroll}><div className={styles.panelHeading}><div><span className={styles.kicker}>OPENING PASSAGE</span><h3>Business name in the opening passage</h3></div><span className={styles.badge}>First 240 characters</span></div><table className={styles.table}><thead><tr><th>Turn</th><th>In opening passage</th><th>Anywhere in candidate</th><th>Readable candidates</th></tr></thead><tbody>{rows.map(t=><tr key={t.turn}><th>T{t.turn}</th><td>{t.readable?<><b>{percent(t.opening/t.readable)}</b><small className={styles.cellNote}>{t.opening} / {t.readable} readable</small></>:'—'}</td><td>{t.readable?<><b>{percent(t.rate)}</b><small className={styles.cellNote}>{t.seen} / {t.readable} readable</small></>:'—'}</td><td>{t.readable} / {totalPoints}</td></tr>)}</tbody></table><p className={styles.note}>The opening passage is exactly the first 240 Unicode characters, including any copied interface text. It is not an inferred first sentence or recommendation.</p></section>;
}

export function LoopMetrics({data}:{data:ObservationSet|null}){
  const a=data?aggregateObservations(data.observations,0):null;
  const t4=a?.byTurn[3];
  const metrics=[
    {label:'Name retained through T4',value:percent(a?.retention),detail:a?`${a.retained} of ${a.initial} eligible points mentioning the business at T1`:'Awaiting readable candidates'},
    {label:'Follow-up name discovery',value:percent(a?.lateRate),detail:a?`${a.late} of ${a.initiallyAbsent} eligible points without a T1 mention`:'Awaiting readable candidates'},
    {label:'Opening passage · T4',value:t4?.readable?percent(t4.opening/t4.readable):'—',detail:t4?.readable?`${t4.opening} of ${t4.readable} readable T4 candidates · first 240 characters`:'No readable T4 candidate'},
    {label:'Complete observed chains',value:a?String(a.full):'—',detail:'Points with readable candidates for all four turns'},
  ];
  return <section className={styles.panel}><div className={styles.panelHeading}><div><span className={styles.kicker}>CONVERSATION CONTINUITY</span><h3>What survives the follow-up?</h3></div><span className={styles.badge}>Literal text only</span></div><div className={styles.loopMetrics}>{metrics.map(m=><div key={m.label}><p>{m.label}</p><strong>{m.value}</strong><small>{m.detail}</small></div>)}</div><p className={styles.note}>Retention and discovery use complete four-turn chains only. Missing turns never count as an absent mention. Actual calls, bookings and recommendations are not measured here.</p></section>;
}

export function CaptureMatrix({report,pinId,turn,data,onSelect}:{report:ConversationReport|null;pinId:string;turn:number;data:ObservationSet|null;onSelect:(pinId:string,turn:number)=>void}){
  return <section className={styles.panel}>
    <div className={styles.panelHeading}><div><span className={styles.kicker}>POINT × TURN</span><h3>Grid capture matrix</h3></div><span className={styles.note}>Select a cell to inspect its evidence</span></div>
    {report?.pins.length?<div className={styles.matrixGrid}>{report.pins.map((p,index)=><div className={styles.matrixPoint} key={p.id} data-selected={p.id===pinId}><div className={styles.matrixPointHead}><b>Point {String(index+1).padStart(2,'0')}</b><small>{p.status.toLowerCase()}</small></div><div className={styles.matrixCells}>{reportTurns(report,p.id).map(t=>{
      const modern=usesFinalXml(p);
      const observation=modern?receiptObservation(data,p,t.turn):data?.observations.find(o=>o.pinId===p.id&&o.turn===t.turn);
      const readState=modern?xmlReadState(p,observation):undefined;
      const literal=observation?.state==='READABLE_CANDIDATE'||observation?.state==='XML_REPLY'?observation.mentions?.[0]:undefined;
      const mention=modern&&literal!==true
        ?(readState==='readable'&&reviewedTargetAbsent(observation,data?.names[0],report.targetBusiness)?false:undefined)
        :literal;
      const status=readState==='readable'?['Read','Readable reply, business mention unknown']:
        readState==='unread'?['Unread','XML available, still unread']:
        readState==='failed'?['Error','Could not read the XML receipt']:
        readState==='noExcerpt'?['No text','No attributable reply excerpt']:
        t.state==='REPLY_OBSERVED'?['Live','Live reply checkpoint, no verified receipt']:
        t.state==='REPLY_ARCHIVED'?['Saved','Reply archived, no verified receipt']:t.submittedAt?['S','Submission recorded']:['—','No submission recorded'];
      const rank = modern && readState==='readable' && data?.names[0] && phraseKey(data.names[0])===phraseKey(report.targetBusiness) ? turnRankValue(observation) : null;
      const appearance = rank!==null ? conversationRankAppearance(rank) : null;
      const symbol=modern?(appearance?.label ?? (mention===true?'Seen':status[0]))
        :mention===true?'YES':mention===false?'NO':t.state==='CANDIDATE_UNVERIFIED'?'C':t.submittedAt?'S':'—';
      const label=modern?(mention===false?'Business not mentioned in the reviewed turn · 20+':appearance?.description ?? (mention===true?'Business name seen in retained reply text':status[1]))
        :mention===true?'Business name occurs in candidate':mention===false?'Business name absent from readable candidate':t.state==='CANDIDATE_UNVERIFIED'?'Candidate saved, text observation unavailable':t.submittedAt?'Submission recorded':'No submission recorded';
      return <button key={t.turn} type="button" style={appearance?{backgroundColor:appearance.fill,color:conversationRankTextColor(appearance.fill)}:undefined} data-recommended={appearance?.label==='R'||undefined} data-state={appearance?'rank':mention===true?'mention':mention===false?'absent':t.state} aria-pressed={p.id===pinId&&t.turn===turn} aria-label={'Point '+(index+1)+', turn '+t.turn+': '+label} title={label+(observation?.reason?' · '+observation.reason:'')} onClick={()=>onSelect(p.id,t.turn)}><small>T{t.turn}</small><strong>{symbol}</strong></button>;
    })}</div></div>)}</div>:<p className={styles.note}>Select a run to inspect its requested points.</p>}
    <div className={styles.legend} aria-label="Capture matrix key">
      {report?.pins.some(usesFinalXml)&&<>
        <span><b className={styles.recommendedKey} style={{backgroundColor:RECOMMENDED_GOLD,color:conversationRankTextColor(RECOMMENDED_GOLD)}}>R</b>Lead recommendation</span>
        {CONVERSATION_RANK_SCALE.map(({key,label,fill})=><span key={key}><i aria-hidden="true" style={{backgroundColor:fill}}/>{label}</span>)}
        <span>M · Named without a numbered rank</span><span>20+ · Not found in the reviewed turn</span>
        <span>Read · excerpt available, name unknown</span><span>Live / Saved · reply checkpoint</span>
      </>}
      {!report?.pins.every(usesFinalXml)&&<><span>YES / NO · literal name in readable text</span><span>C · candidate saved</span></>}
      <span>S · submitted</span><span>— · not submitted</span>
    </div>
  </section>;
}

export function SourceLedger({data}:{data:ObservationSet|null}){
  const readable=data?.observations.filter(o=>o.state==='READABLE_CANDIDATE')??[];
  const domains=new Map<string,{occurrences:number;points:Set<string>;turns:Set<number>;urls:Set<string>}>();
  readable.forEach(o=>{
    const seen=new Set<string>();
    for(const link of o.links??[]){
      const d=domains.get(link.domain)??{occurrences:0,points:new Set<string>(),turns:new Set<number>(),urls:new Set<string>()};
      if(!seen.has(link.domain)){d.occurrences++;seen.add(link.domain)}
      d.points.add(o.pinId);d.turns.add(o.turn);d.urls.add(link.url);domains.set(link.domain,d);
    }
  });
  const ranked=[...domains].sort((a,b)=>b[1].occurrences-a[1].occurrences||a[0].localeCompare(b[0]));
  const withLinks=readable.filter(o=>o.links?.length).length;
  return <div className={styles.stack}><section className={styles.panel}><div className={styles.panelHeading}><div><span className={styles.kicker}>EXPLICIT URLS</span><h3>Links present in candidate text</h3></div><span className={styles.badge}>{readable.length?`${withLinks} / ${readable.length} candidates include a link`:'No readable candidates'}</span></div>{ranked.length?<div className={styles.domainBars}>{ranked.slice(0,10).map(([name,d])=><div key={name}><span>{name}</span><div className={styles.barTrack}><span className={styles.barCandidate} style={{width:(d.occurrences/Math.max(1,readable.length)*100)+'%'}}/></div><b>{d.occurrences}</b></div>)}</div>:<p className={styles.note}>{readable.length?'No literal HTTP links were found in the readable candidates.':'No candidate link data is available.'}</p>}<p className={styles.note}>Each count is a readable point-turn candidate containing the domain. Links are not asserted citations or recommendations; queries and fragments are removed.</p></section>
    {ranked.length>0&&<section className={styles.panel+' '+styles.tableScroll}><h3>Domain and page ledger</h3><table className={styles.table}><thead><tr><th>Domain / literal URL</th><th>Candidate occurrences</th><th>Points</th><th>Turns</th></tr></thead><tbody>{ranked.map(([domain,d])=><tr key={domain}><th>{domain}<details><summary className={styles.link}>{d.urls.size} unique page{d.urls.size===1?'':'s'}</summary>{[...d.urls].map(url=><a className={styles.sourceUrl} href={url} key={url} target="_blank" rel="noopener noreferrer">{url}</a>)}</details></th><td>{d.occurrences} / {readable.length}</td><td>{d.points.size}</td><td>{[...d.turns].sort().map(t=>'T'+t).join(', ')}</td></tr>)}</tbody></table></section>}
  </div>;
}
