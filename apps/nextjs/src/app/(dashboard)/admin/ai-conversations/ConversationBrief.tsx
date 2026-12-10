'use client';
import { useMemo } from 'react';
import { buildConversationBranchReport, type BranchTurnRow } from '@/lib/conversationBranchReport';
import { ArrowUpRight } from 'lucide-react';
import { phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { reportTurns, type ConversationReport, type ConversationReportReceipt } from '@/lib/conversationReport';
import { finalXmlReceipt, receiptObservation, usesFinalXml, xmlReadState, type ObservationSet } from './ConversationCharts';
import type { BranchReceiptStatus } from './ConversationBranches';
import styles from './ConversationBrief.module.css';

type Point=ConversationReport['pins'][number];
type BriefTurn={
  number:number; prompt:string|null; readable:boolean; targetSeen:boolean; names:string[];
  excerpt:string|null; description:string; receipt:ConversationReportReceipt|undefined;
};

const listFormat=new Intl.ListFormat('en-US',{style:'long',type:'conjunction'});
const dateFormat=new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});

function receiptHref(scanId:string,pointId:string,file:ConversationReportReceipt){
  const query=new URLSearchParams({pinId:pointId,name:file.name,sha256:file.sha256});
  return '/api/admin/conversations/'+encodeURIComponent(scanId)+'/artifact?'+query.toString();
}

function receiptSummary(report:ConversationReport, data:ObservationSet|null){
  const names=data?.names??[];
  const targetIndex=names.findIndex(n=>phraseKey(n)===phraseKey(report.targetBusiness));
  const rows=data?.observations??[];
  return report.pins.map(point=>{
    const archive=finalXmlReceipt(point);
    const modern=usesFinalXml(point);
    const artifacts=point.insights?.conversation?.progress?.artifacts??[];
    const turns=reportTurns(report,point.id).map((turn):BriefTurn=>{
      const id='t0'+turn.turn;
      const receipt=modern?archive:artifacts.find(a=>a.name===id+'.copy_candidate.txt');
      let observation:CandidateObservation|undefined;
      let readable=false;
      let description='';
      if(modern){
        observation=receiptObservation(data,point,turn.turn);
        const state=xmlReadState(point,observation);
        readable=state==='readable';
        description={readable:'',noExcerpt:'The final XML contains no attributable excerpt for this turn.',
          unread:'The saved XML has yet to be read.',failed:'The saved XML could not be read or verified.',
          noArchive:'No final XML receipt is available.'}[state];
      }else{
        observation=receipt&&rows.find(row=>row.pinId===point.id&&row.turn===turn.turn&&row.sha256===receipt.sha256);
        readable=observation?.state==='READABLE_CANDIDATE'&&!!turn.submittedAt&&turn.exactPromptMatch===true&&
          turn.state==='CANDIDATE_UNVERIFIED'&&turn.candidateReview==='UNVERIFIED_CLIPBOARD_CANDIDATE'&&
          artifacts.some(a=>a.name.startsWith(id+'_')&&a.name.endsWith('_turn_complete.xml'));
        description=readable?'Unverified clipboard candidate.':
          observation?.readError?'The saved candidate could not be read or verified.':
          receipt?'Candidate text has no verified reading for this turn.':'No candidate text receipt is available.';
      }
      const positive=readable?names.filter((_,i)=>observation?.mentions?.[i]===true):[];
      return {number:turn.turn,prompt:turn.prompt,readable,targetSeen:readable&&targetIndex>=0&&observation?.mentions?.[targetIndex]===true,
        names:positive,excerpt:modern&&readable?observation?.finalXml?.excerpt??null:null,description,receipt};
    });
    return {point,archive,turns,modern};
  });
}

function location(point:Point){
  return [point.city,point.stateCode].filter(Boolean).join(', ');
}

function BriefFollowUp({ row, excerpt }: { row:BranchTurnRow | undefined; excerpt:string | null }) {
  const offer = row?.offers[0];
  if (!row || !offer) return null;
  return <div className={styles.followUp}>
    <strong>{row.offers.length>1?'Example follow-up from the reply':'Follow-up in the reply'}</strong>
    {offer.text !== excerpt && <blockquote cite={row.xmlHref ?? undefined}>{offer.text}</blockquote>}
    {offer.text === excerpt && <span>Quoted above.</span>}
    {row.nextPrompt && <p>Next prompt tested · {row.nextPrompt}</p>}
  </div>;
}

export default function ConversationBrief({report,data,branchStatus='ready'}:{report:ConversationReport;data:ObservationSet|null;branchStatus?:BranchReceiptStatus}){
  const points=useMemo(()=>receiptSummary(report,data),[report,data]);
  const branches=useMemo(()=>buildConversationBranchReport(report,data),[report,data]);
  const shown=branches.groups.filter(group=>group.offerTurns||group.promptTurns||group.signalTurns);
  const planned=report.totalPins??points.length;
  const turns=points.flatMap(point=>point.turns);
  const readable=turns.filter(turn=>turn.readable);
  const seen=readable.filter(turn=>turn.targetSeen);
  const namedPoints=points.filter(point=>point.turns.some(turn=>turn.targetSeen)).length;
  const byTurn=[1,2,3,4].map(turn=>({turn,count:seen.filter(row=>row.number===turn).length}));
  const xmlCount=points.filter(point=>point.archive).length;
  const xmlPoints=points.filter(point=>point.modern).length;
  const unreadReceipts=!data&&turns.some(turn=>turn.receipt);
  const date=new Date(report.createdAt);
  const unit=points.some(point=>!point.modern)?'text records':'reply excerpts';
  const reading=branchStatus==='loading';
  const unavailable=branchStatus==='failed';
  const summary=reading?`Reading the saved replies for ${report.targetBusiness}…`:
    unavailable?`Receipt analysis for ${report.targetBusiness} is unavailable.`:seen.length
    ? planned===1
      ? `${report.targetBusiness} appears in ${seen.length===1?'turn':'turns'} ${listFormat.format(seen.map(turn=>String(turn.number)))}.`
      : `${report.targetBusiness} appears in the retained text at ${namedPoints} of ${planned} requested points.`
    : unreadReceipts?`The saved evidence for ${report.targetBusiness} awaits review.`:
      readable.length?`The readable ${unit} contain no confirmed mention of ${report.targetBusiness}.`:
      `There is no readable turn evidence for ${report.targetBusiness} yet.`;
  return <article className={styles.brief} aria-label="Conversation executive brief">
    <header className={styles.header}>
      <span className={styles.kicker}>Conversation brief</span>
      <h2>{summary}</h2>
      <p className={styles.meta}>{!Number.isNaN(date.valueOf())&&<time dateTime={report.createdAt}>{dateFormat.format(date)} UTC</time>}
        <span>{planned} requested {planned===1?'point':'points'}</span><span>{planned*4} planned turns</span></p>
    </header>
    <section className={styles.coverage} aria-label="Evidence coverage">
      <dl><div><dt>Readable turns</dt><dd>{reading||unavailable?'—':readable.length} <small>/ {planned*4}</small></dd></div>
        <div><dt>Turns naming the business</dt><dd>{readable.length?seen.length:'—'}</dd></div>
        {xmlPoints>0&&<div><dt>Point XML receipts</dt><dd>{xmlCount} <small>/ {xmlPoints===points.length?planned:xmlPoints}</small></dd></div>}
      </dl>
      {planned>1&&seen.length>0&&<p>{byTurn.filter(t=>t.count).map(({turn,count})=>'T'+turn+' at '+count+' '+(count===1?'point':'points')).join(' · ')}</p>}
      {points.some(p=>p.modern)&&<p>Only names present in attributable reply text can be confirmed. The final XML may omit earlier passages.</p>}
    </section>
    {xmlPoints>0&&<section className={styles.branchSummary} aria-busy={reading} aria-label="Conversation branch summary">
      <h3>Conversation branches</h3>
      <p>{branches.totals.submittedTurns} verified prompts · {reading?'Reading final XML for follow-up offers…':unavailable?'Reply analysis unavailable.':`${branches.totals.analyzedReplyTurns} replies analyzed for follow-up offers.`}</p>
      {branchStatus==='ready'&&shown.length>0&&<table><thead><tr><th>Branch family</th><th>Tested prompts</th><th>Turns with reply signals</th><th>Turns with follow-ups</th></tr></thead>
        <tbody>{shown.map(group=><tr key={group.id}><th scope="row">{group.label}</th><td>{group.promptTurns}</td><td>{branches.totals.analyzedReplyTurns?group.signalTurns:'—'}</td><td>{branches.totals.analyzedReplyTurns?group.offerTurns:'—'}</td></tr>)}</tbody>
      </table>}
      {branchStatus==='ready'&&shown.length>0&&<small>Counts are per point and turn. One turn can address several families.</small>}
    </section>}
    {points.map(({point,archive,turns:pointTurns,modern},index)=><section className={styles.point} key={point.id}>
      <header className={styles.pointHeader}>
        <div><h3>Point {index+1}{location(point)&&' · '+location(point)}</h3>
          <p>{point.lat.toFixed(4)}, {point.lng.toFixed(4)}</p></div>
        {archive&&<a className={styles.link} href={receiptHref(report.id,point.id,archive)} target="_blank" rel="noreferrer">
          Point {index+1} XML <ArrowUpRight aria-hidden="true" size={13}/></a>}
      </header>
      <ol className={styles.list}>{pointTurns.map(turn=><li key={turn.number}>
        <div className={styles.turnHead}><span>T{turn.number}</span><h4>{turn.prompt??'Prompt unavailable'}</h4></div>
        {turn.excerpt&&<blockquote cite={turn.receipt?receiptHref(report.id,point.id,turn.receipt):undefined}>{turn.excerpt}</blockquote>}
        {modern&&<BriefFollowUp row={branches.rows.find(row=>row.pinId===point.id&&row.turn===turn.number)} excerpt={turn.excerpt}/>}
        {turn.description&&<p className={styles.note}>{modern&&archive&&reading?'Reading retained reply…':modern&&archive&&unavailable?'Reply analysis unavailable.':turn.description}</p>}
        {turn.readable&&<p className={styles.names}>{turn.names.length?
          <><strong>Named in {modern?'reply':'candidate'}</strong> {turn.names.join(' · ')}</>:
          modern?'Tracked-name mentions remain unknown.':'No tracked name appears in this candidate.'}</p>}
        {turn.receipt&&!modern&&<a className={styles.link} href={receiptHref(report.id,point.id,turn.receipt)} target="_blank" rel="noreferrer">Turn {turn.number} candidate text <ArrowUpRight aria-hidden="true" size={13}/></a>}
      </li>)}</ol>
    </section>)}
  </article>;
}
