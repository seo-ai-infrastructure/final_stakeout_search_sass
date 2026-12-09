'use client';
import { aggregateObservations, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { FINAL_XML_NAME, FINAL_XML_VERSION } from '@stakeout/core/conversationCapture';
import { reportTurns, turnCoverage, TURN_STATES, type ConversationReport } from '@/lib/conversationReport';
import styles from './ConversationReport.module.css';

export type ObservationSet = { names:string[]; observations:CandidateObservation[]; generatedAt:string };
export const percent=(rate:number|null|undefined)=>rate==null?'—':Math.round(rate*100)+'%';
const colors=['#f46b6e','#e8c665','#82b0c7','#b49ad5','#9ac5b0','#dcad8a','#a9b4c0','#b7c477'];

type Point = ConversationReport['pins'][number];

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
  return data?.observations.find(o=>o.pinId===point?.id&&o.turn===turn&&(o.finalXml?.sha256===sha||(o.state==='UNAVAILABLE'&&o.sha256===sha)));
}

export function CoverageChart({report,onTurn}:{report:ConversationReport|null;onTurn:(turn:number)=>void}){
  const rows=turnCoverage(report);
  const modern=report?.pins.some(usesFinalXml);
  const label=modern?'Reply observed':'Candidate saved';
  return <section className={styles.panel}>
    <div className={styles.panelHeading}><div><span className={styles.kicker}>CAPTURE PIPELINE</span><h3>Four turns. Every requested point.</h3></div><span className={styles.badge}>{report?.totalPins??report?.pins.length??0} points</span></div>
    <div className={styles.captureBars}>{rows.map(r=>{
      const live=modern?r.repliesObserved:r.candidates;
      const captured=live+(modern?r.repliesArchived:0);
      const description=modern?`${live} live reply checkpoints and ${r.repliesArchived} replies established from final XML`:`${live} saved candidates`;
      return <button key={r.turn} type="button" onClick={()=>onTurn(r.turn)} aria-label={`Select turn ${r.turn}, ${description}, submitted at ${r.submitted} of ${r.total} ${r.total===1?'point':'points'}`}>
        <b>T{r.turn}</b><span className={styles.barTrack}><span className={styles.barSubmitted} style={{width:(r.total?r.submitted/r.total*100:0)+'%'}}/>{modern&&r.repliesArchived>0&&<span className={styles.barCandidate} style={{width:(r.total?captured/r.total*100:0)+'%',background:'#82b0c7'}}/>}<span className={styles.barCandidate} style={{width:(r.total?live/r.total*100:0)+'%'}}/></span><strong>{captured}<small> / {r.total}</small></strong>
      </button>;
    })}</div>
    <div className={styles.legend}><span><i style={{background:'#DE2529'}}/>{label}</span>{modern&&<span><i style={{background:'#82b0c7'}}/>Reply established from XML</span>}<span><i style={{background:'#b89b52'}}/>Submitted</span><span><i style={{background:'#2d363c'}}/>Not submitted</span></div>
    <p className={styles.note}>{modern?'The total includes live reply checkpoints and additional replies identified later in the final XML. Only live checkpoints record the time of a reply.':'Bars show captured candidates against requested points. A saved candidate remains unverified text.'}</p>
  </section>;
}

export function FinalXmlPointTable({report,point,data,receiptHref,onTurn}:{
  report:ConversationReport; point:Point; data:ObservationSet|null; receiptHref:string|null; onTurn:(turn:number)=>void;
}){
  const pointNumber=report.pins.findIndex(p=>p.id===point.id)+1;
  return <section className={styles.panel+' '+styles.tableScroll}>
    <div className={styles.panelHeading}><div><span className={styles.kicker}>POINT {pointNumber}</span><h3>Replies in the final XML</h3></div>
      {receiptHref&&<a className={styles.link} href={receiptHref} target="_blank" rel="noreferrer">Open final conversation XML</a>}
    </div>
    <table className={styles.table}><thead><tr><th>Turn / prompt</th><th>Phone checkpoint</th><th>Captured reply excerpt</th><th>Names seen in reply</th></tr></thead>
      <tbody>{reportTurns(report,point.id).map(t=>{
        const observation=receiptObservation(data,point,t.turn);
        const readable=observation?.state==='XML_REPLY';
        const names=readable?data?.names.filter((_,i)=>observation.mentions?.[i]===true):[];
        return <tr key={t.turn}><th><button type="button" className={styles.link} onClick={()=>onTurn(t.turn)}>T{t.turn}</button><br/>{t.prompt??'Prompt unavailable'}</th>
          <td>{TURN_STATES[t.state]??'Unknown'}
            {t.submittedAt&&<small className={styles.cellNote}>Submitted {t.submittedAt}</small>}
            {t.state==='REPLY_OBSERVED'&&t.terminalAt&&<small className={styles.cellNote}>Reply {t.terminalAt}</small>}
            {t.exactPromptMatch!==null&&<small className={styles.cellNote}>{t.exactPromptMatch?'Exact prompt match':'Prompt mismatch'}</small>}
          </td>
          <td>{readable?(observation.finalXml?.excerpt??'Excerpt unavailable'):observation?.reason??(receiptHref?'Awaiting XML observations':'Final XML unavailable')}</td>
          <td>{names?.length?names.join(', '):'Unknown'}</td>
        </tr>;
      })}</tbody>
    </table><p className={styles.note}>The archive contains the app’s accessibility text after the last turn. A name is shown only when it appears in text attributable to that turn. Other mentions remain unknown.</p>
  </section>;
}

export function FinalXmlMentions({report,data}:{report:ConversationReport|null;data:ObservationSet|null}){
  const names=data?.names??(report?[report.targetBusiness]:[]);
  const points=report?.pins??[];
  return <section className={styles.panel+' '+styles.tableScroll}>
    <h3>Names in captured replies</h3>
    <table className={styles.table}><thead><tr><th>Name</th>{[1,2,3,4].map(t=><th key={t}>T{t}</th>)}</tr></thead>
      <tbody>{names.map((name,index)=><tr key={name}><th>{name}</th>{[1,2,3,4].map(turn=>{
        const seen=points.filter(point=>{
          const observation=receiptObservation(data,point,turn);
          return observation?.state==='XML_REPLY'&&observation.mentions?.[index]===true;
        }).length;
        const unknown=(report?.totalPins??points.length)-seen;
        return <td key={turn}>{seen?`${seen} seen`:'Unknown'}{seen>0&&unknown>0&&<small className={styles.cellNote}>{unknown} unknown</small>}</td>;
      })}</tr>)}</tbody>
    </table><p className={styles.note}>Counts show points where the name appears in reply text attributable to the turn. Mentions remain unknown at every other point.</p>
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
      const mention=observation?.state==='READABLE_CANDIDATE'||observation?.state==='XML_REPLY'?observation.mentions?.[0]:undefined;
      const symbol=modern?(mention===true?'Seen':t.state==='REPLY_OBSERVED'?'R':t.state==='REPLY_ARCHIVED'?'A':t.submittedAt?'S':'—')
        :mention===true?'YES':mention===false?'NO':t.state==='CANDIDATE_UNVERIFIED'?'C':t.submittedAt?'S':'—';
      const label=modern?(mention===true?'Business name seen in captured reply text':t.state==='REPLY_OBSERVED'?'Reply observed, business mention unknown':t.state==='REPLY_ARCHIVED'?'Reply established from final XML, business mention unknown':t.submittedAt?'Submission recorded':'No submission recorded')
        :mention===true?'Business name occurs in candidate':mention===false?'Business name absent from readable candidate':t.state==='CANDIDATE_UNVERIFIED'?'Candidate saved, text observation unavailable':t.submittedAt?'Submission recorded':'No submission recorded';
      return <button key={t.turn} type="button" data-state={mention===true?'mention':mention===false?'absent':t.state} aria-pressed={p.id===pinId&&t.turn===turn} aria-label={'Point '+(index+1)+', turn '+t.turn+': '+label} title={label+(observation?.reason?' · '+observation.reason:'')} onClick={()=>onSelect(p.id,t.turn)}><small>T{t.turn}</small><strong>{symbol}</strong></button>;
    })}</div></div>)}</div>:<p className={styles.note}>Select a run to inspect its requested points.</p>}
    <div className={styles.legend}>{report?.pins.some(usesFinalXml)&&<><span>Seen · business name in captured reply</span><span>R · live reply checkpoint</span><span>A · reply established from final XML</span><span>Business mentions are unknown for R and A</span></>}{!report?.pins.every(usesFinalXml)&&<><span>YES / NO · literal name in readable text</span><span>C · candidate saved</span></>}<span>S · submitted</span><span>— · not submitted</span></div>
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
