'use client';
import { useId, useMemo } from 'react';
import { buildConversationBranchReport, type BranchTurnRow } from '@/lib/conversationBranchReport';
import { ArrowUpRight } from 'lucide-react';
import { phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { reportOpen, reportTurns, type ConversationReport, type ConversationReportReceipt } from '@/lib/conversationReport';
import { finalXmlReceipt, receiptObservation, usesFinalXml, xmlReadState, type ObservationSet } from './ConversationCharts';
import type { BranchReceiptStatus } from './ConversationBranches';
import styles from './ConversationBrief.module.css';

type Point=ConversationReport['pins'][number];
type BriefTurn={
  number:number; prompt:string|null; readable:boolean; targetMention:boolean|null; names:string[];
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
      const targetMention = readable && targetIndex >= 0 ? observation?.mentions?.[targetIndex] ?? null : null;
      return {number:turn.turn,prompt:turn.prompt,readable,targetMention,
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
  const briefId=useId();
  const turnAnchor=(point:number,turn:number)=>briefId+'-p'+point+'-t'+turn;
  const shown=branches.groups.filter(group=>group.replyTurns||group.promptTurns)
    .sort((a,b)=>b.replyPoints-a.replyPoints||b.offerTurns-a.offerTurns||b.replyTurns-a.replyTurns||b.promptTurns-a.promptTurns);
  const familyExamples=shown.map(group=>{
    const row=branches.rows.find(row=>row.offers.some(offer=>offer.branches.includes(group.id)))
      ??branches.rows.find(row=>row.signals.some(signal=>signal.branches.includes(group.id)));
    const quote=row && [...row.offers,...row.signals].find(quote=>quote.branches.includes(group.id));
    return {group,row,quote};
  });
  const example=branchStatus==='ready' ? familyExamples.find(item=>item.quote && item.row?.xmlHref) : undefined;
  const shownFamilies=shown.filter(group=>group.replyTurns>0);
  const planned=report.totalPins??points.length;
  const turns=points.flatMap(point=>point.turns);
  const readable=turns.filter(turn=>turn.readable);
  const seen=readable.filter(turn=>turn.targetMention===true);
  const namedPoints=points.filter(point=>point.turns.some(turn=>turn.targetMention===true)).length;
  const knownNames=readable.filter(turn=>turn.targetMention!==null);
  const byTurn=[1,2,3,4].map(turn=>({turn,count:seen.filter(row=>row.number===turn).length}));
  const xmlCount=points.filter(point=>point.archive).length;
  const xmlPoints=points.filter(point=>point.modern).length;
  const unreadReceipts=!data&&turns.some(turn=>turn.receipt);
  const date=new Date(report.createdAt);
  const unit=points.some(point=>!point.modern)?'text records':'reply excerpts';
  const reading=branchStatus==='loading';
  const unavailable=branchStatus==='failed';
  let summary:string;
  if (reading) summary=`Reading the saved replies for ${report.targetBusiness}…`;
  else if (unavailable) summary=`Receipt analysis for ${report.targetBusiness} is unavailable.`;
  else if (seen.length && planned===1) {
    const which=seen.length===4?'all four turns':
      `${seen.length===1?'turn':'turns'} ${listFormat.format(seen.map(turn=>String(turn.number)))}`;
    summary=xmlPoints ? `${report.targetBusiness} was named in ${which}.`:
      `The saved candidates name ${report.targetBusiness} in ${which}.`;
  } else if (seen.length) {
    summary=`${report.targetBusiness} appears in the retained text at ${namedPoints} of ${planned} requested points.`;
  } else if (unreadReceipts) summary=`The saved evidence for ${report.targetBusiness} awaits review.`;
  else if (readable.length) summary=`The readable ${unit} contain no confirmed mention of ${report.targetBusiness}.`;
  else summary=reportOpen(report.status)?`Waiting for the first readable reply for ${report.targetBusiness}.`:
    `No readable turn evidence was recovered for ${report.targetBusiness}.`;
  return <article className={styles.brief} aria-label="Conversation executive brief">
    <header className={styles.header}>
      <span className={styles.kicker}>Conversation Loop · Executive brief</span>
      <h2>{summary}</h2>
      {report.keyword&&<p className={styles.initialSearch}><span>Initial search</span> {report.keyword}</p>}
      <p className={styles.meta}>{!Number.isNaN(date.valueOf())&&<time dateTime={report.createdAt}>{dateFormat.format(date)} UTC</time>}
        <span>{planned} requested {planned===1?'point':'points'}</span><span>{planned*4} planned turns</span></p>
    </header>
    <section className={styles.coverage} aria-label="Evidence coverage">
      <dl><div><dt>Readable turns</dt><dd>{reading||unavailable?'—':readable.length} <small>/ {planned*4}</small></dd></div>
        <div><dt>Confirmed name mentions</dt><dd>{knownNames.length?seen.length:'—'}</dd></div>
        {xmlPoints>0&&<div><dt>Point XML receipts</dt><dd>{xmlCount} <small>/ {xmlPoints===points.length?planned:xmlPoints}</small></dd></div>}
      </dl>
      {planned>1&&seen.length>0&&<p>{byTurn.filter(t=>t.count).map(({turn,count})=>'T'+turn+' at '+count+' '+(count===1?'point':'points')).join(' · ')}</p>}
      {xmlPoints>0&&<p>Mentions count turns where the captured reply names the business. An XML receipt may omit earlier passages.</p>}
    </section>
    {xmlPoints>0&&<section className={styles.branchSummary} aria-busy={reading} aria-label="Conversation branch summary">
      <h3>Conversation branches</h3>
      <p>{reading?'Reading the saved replies…':unavailable?'Reply analysis unavailable.':
        branches.totals.analyzedReplyTurns>0
          ? `${shownFamilies.length} ${shownFamilies.length===1?'family was':'families were'} identified in ${branches.totals.analyzedReplyTurns} analyzed ${branches.totals.analyzedReplyTurns===1?'reply':'replies'}.`
          : 'No replies have been analyzed for branches.'} {branches.totals.submittedTurns} {branches.totals.submittedTurns===1?'prompt':'prompts'} verified.</p>
      {branchStatus==='ready'&&shown.length>0&&<table><thead><tr><th scope="col">Branch family</th><th scope="col">Tested prompts</th><th scope="col">Reply signals</th><th scope="col">Follow-ups</th></tr></thead>
        <tbody>{familyExamples.map(({group,row})=><tr key={group.id}><th scope="row">
          {row?<a href={'#'+turnAnchor(row.pointNumber,row.turn)} aria-label={group.label+', see point '+row.pointNumber+', turn '+row.turn}>{group.label}</a>:group.label}
        </th><td>{group.promptTurns}</td><td>{branches.totals.analyzedReplyTurns?group.signalTurns:'—'}</td><td>{branches.totals.analyzedReplyTurns?group.offerTurns:'—'}</td></tr>)}</tbody>
      </table>}
      {branchStatus==='ready'&&shown.length>0&&<small>Columns count turns. A single turn can cover several families.</small>}
      {example?.quote&&example.row?.xmlHref&&<figure className={styles.example}>
        <figcaption>{example.group.label} · Captured reply</figcaption>
        <blockquote cite={example.row.xmlHref}>{example.quote.text}</blockquote>
        <a href={'#'+turnAnchor(example.row.pointNumber,example.row.turn)} className={styles.link}>Read point {example.row.pointNumber}, turn {example.row.turn}</a>
        <a href={example.row.xmlHref} target="_blank" rel="noreferrer" className={styles.link}>Open original XML <ArrowUpRight aria-hidden="true" size={13}/></a>
      </figure>}
    </section>}
    {points.map(({point,archive,turns:pointTurns,modern},index)=><section className={styles.point} key={point.id}>
      <header className={styles.pointHeader}>
        <div><h3>Point {index+1}{location(point)&&' · '+location(point)}</h3>
          <p>{point.lat.toFixed(4)}, {point.lng.toFixed(4)}</p></div>
        {archive&&<a className={styles.link} href={receiptHref(report.id,point.id,archive)} target="_blank" rel="noreferrer">
          Point {index+1} XML <ArrowUpRight aria-hidden="true" size={13}/></a>}
      </header>
      <ol className={styles.list}>{pointTurns.map(turn=>{
        const row=branches.rows.find(item=>item.pinId===point.id&&item.turn===turn.number);
        const branchQuotes=familyExamples.flatMap(example=>example.row===row&&example.quote?[example.quote.text]:[]);
        const additionalQuotes=[...new Set(branchQuotes)].filter(text=>text!==turn.excerpt&&text!==row?.offers[0]?.text);
        return <li key={turn.number} id={turnAnchor(index+1,turn.number)} tabIndex={-1}>
        <div className={styles.turnHead}><span>Turn {turn.number}</span><h4>{turn.prompt??'Prompt unavailable'}</h4></div>
        {turn.excerpt&&<blockquote cite={turn.receipt?receiptHref(report.id,point.id,turn.receipt):undefined}>{turn.excerpt}</blockquote>}
        {modern&&<BriefFollowUp row={row} excerpt={turn.excerpt}/>}
        {modern&&additionalQuotes.length>0&&<div className={styles.followUp}><strong>Branch evidence in the reply</strong>
          {additionalQuotes.map(text=><blockquote key={text} cite={row?.xmlHref??undefined}>{text}</blockquote>)}
        </div>}
        {turn.description&&<p className={styles.note}>{modern&&archive&&reading?'Reading retained reply…':modern&&archive&&unavailable?'Reply analysis unavailable.':turn.description}</p>}
        {turn.readable&&<p className={styles.names}>{turn.names.length?
          <><strong>Named in {modern?'reply':'candidate'}</strong> {turn.names.join(' · ')}</>:
          modern?'Tracked-name mentions remain unknown.':'No tracked name appears in this candidate.'}</p>}
        {turn.receipt&&!modern&&<a className={styles.link} href={receiptHref(report.id,point.id,turn.receipt)} target="_blank" rel="noreferrer">Turn {turn.number} candidate text <ArrowUpRight aria-hidden="true" size={13}/></a>}
      </li>;})}</ol>
    </section>)}
  </article>;
}
