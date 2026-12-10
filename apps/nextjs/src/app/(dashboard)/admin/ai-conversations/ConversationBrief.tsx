'use client';
import { useId, useMemo } from 'react';
import { buildConversationBranchReport, type BranchTurnRow } from '@/lib/conversationBranchReport';
import { phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { reportOpen, reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { conversationListRank, isTurnRecommendation, turnRankValue, type TurnRankValue } from '@/lib/conversationTurnRank';
import { finalXmlReceipt, receiptObservation, usesFinalXml, xmlReadState, type ObservationSet } from './ConversationCharts';
import type { BranchReceiptStatus } from './ConversationBranches';
import styles from './ConversationBrief.module.css';

type Point=ConversationReport['pins'][number];
type BriefTurn={
  number:number; prompt:string|null; readable:boolean; targetMention:boolean|null; names:string[];
  excerpt:string|null; recommendation:string|null; description:string; hasSource:boolean; rank:TurnRankValue;
};

const listFormat=new Intl.ListFormat('en-US',{style:'long',type:'conjunction'});
const dateFormat=new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});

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
        description={readable:'',noExcerpt:'No reply passage could be matched to this prompt.',
          unread:'This reply is awaiting review.',failed:'The captured reply could not be verified.',
          noArchive:'No reply text is available for this point.'}[state];
      }else{
        observation=receipt&&rows.find(row=>row.pinId===point.id&&row.turn===turn.turn&&row.sha256===receipt.sha256);
        readable=observation?.state==='READABLE_CANDIDATE'&&!!turn.submittedAt&&turn.exactPromptMatch===true&&
          turn.state==='CANDIDATE_UNVERIFIED'&&turn.candidateReview==='UNVERIFIED_CLIPBOARD_CANDIDATE'&&
          artifacts.some(a=>a.name.startsWith(id+'_')&&a.name.endsWith('_turn_complete.xml'));
        description=readable?'The saved text has not been confirmed as a reply.':
          observation?.readError?'The saved text could not be verified.':'No verified reply is available for this turn.';
      }
      const positive=readable?names.filter((_,i)=>observation?.mentions?.[i]===true):[];
      const rank = modern && readable && targetIndex === 0 ? turnRankValue(observation) : null;
      const targetMention = rank === 'absent' ? false : readable && targetIndex >= 0 ? observation?.mentions?.[targetIndex] ?? null : null;
      return {number:turn.turn,prompt:turn.prompt,readable,targetMention,
        names:positive,excerpt:modern&&readable?observation?.finalXml?.excerpt??null:null,description,hasSource:!!receipt,
        rank,recommendation:isTurnRecommendation(rank)?observation?.recommendation?.excerpt??null:null};
    });
    return {point,hasArchive:!!archive,turns,modern};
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
    {offer.text !== excerpt && <blockquote>{offer.text}</blockquote>}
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
  const example=branchStatus==='ready' ? familyExamples.find(item=>item.quote && item.row) : undefined;
  const shownFamilies=shown.filter(group=>group.replyTurns>0);
  const planned=report.totalPins??points.length;
  const turns=points.flatMap(point=>point.turns);
  const readable=turns.filter(turn=>turn.readable);
  const seen=readable.filter(turn=>turn.targetMention===true);
  const namedPoints=points.filter(point=>point.turns.some(turn=>turn.targetMention===true)).length;
  const knownNames=readable.filter(turn=>turn.targetMention!==null);
  const byTurn=[1,2,3,4].map(turn=>({turn,count:seen.filter(row=>row.number===turn).length}));
  const rankedTurns=turns.filter(turn=>conversationListRank(turn.rank)!==null).length;
  const hasReplyCaptures=points.some(point=>point.modern);
  const unreadReceipts=!data&&turns.some(turn=>turn.hasSource);
  const date=new Date(report.createdAt);
  const unit=points.some(point=>!point.modern)?'text records':'reply excerpts';
  const reading=branchStatus==='loading';
  const unavailable=branchStatus==='failed';
  let summary:string;
  if (reading) summary=`Reading the saved replies for ${report.targetBusiness}…`;
  else if (unavailable) summary=`Reply analysis for ${report.targetBusiness} is unavailable.`;
  else if (seen.length && planned===1) {
    const which=seen.length===4?'all four turns':
      `${seen.length===1?'turn':'turns'} ${listFormat.format(seen.map(turn=>String(turn.number)))}`;
    summary=hasReplyCaptures ? `${report.targetBusiness} was named in ${which}.`:
      `The saved text names ${report.targetBusiness} in ${which}.`;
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
        <div><dt>Turns naming the business</dt><dd>{knownNames.length?seen.length:'—'}</dd></div>
        {hasReplyCaptures&&<div><dt>Turns with an observed rank</dt><dd>{reading||unavailable||!readable.length?'—':rankedTurns}</dd></div>}
      </dl>
      {planned>1&&seen.length>0&&<p>{byTurn.filter(t=>t.count).map(({turn,count})=>'T'+turn+' at '+count+' '+(count===1?'point':'points')).join(' · ')}</p>}
      {hasReplyCaptures&&<p>A rank gives the business’s position in the reply’s ordered list or place cards. “Mention only” means the reply named the business without a confirmed position.</p>}
    </section>
    {hasReplyCaptures&&<section className={styles.branchSummary} aria-busy={reading} aria-label="Conversation branch summary">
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
      {example?.quote&&example.row&&<figure className={styles.example}>
        <figcaption>{example.group.label} · Captured reply</figcaption>
        <blockquote>{example.quote.text}</blockquote>
        <a href={'#'+turnAnchor(example.row.pointNumber,example.row.turn)} className={styles.link}>Read point {example.row.pointNumber}, turn {example.row.turn}</a>
      </figure>}
    </section>}
    {points.map(({point,hasArchive,turns:pointTurns,modern},index)=><section className={styles.point} key={point.id}>
      <header className={styles.pointHeader}>
        <div><h3>Point {index+1}{location(point)&&' · '+location(point)}</h3>
          <p>{point.lat.toFixed(4)}, {point.lng.toFixed(4)}</p></div>
      </header>
      <ol className={styles.list}>{pointTurns.map(turn=>{
        const row=branches.rows.find(item=>item.pinId===point.id&&item.turn===turn.number);
        const branchQuotes=familyExamples.flatMap(example=>example.row===row&&example.quote?[example.quote.text]:[]);
        const additionalQuotes=[...new Set(branchQuotes)].filter(text=>text!==turn.excerpt&&text!==row?.offers[0]?.text);
        const listRank = conversationListRank(turn.rank);
        const rankText = turn.recommendation ? 'R · Recommended' + (listRank ? ' · List rank #'+listRank : '')
          : listRank ? 'Observed rank #'+listRank : turn.rank==='M' ? 'M · Named in reply' : turn.rank==='absent' ? '20+ · Not found' : 'Rank unknown';
        return <li key={turn.number} id={turnAnchor(index+1,turn.number)} tabIndex={-1}>
        <div className={styles.turnHead}><span>Turn {turn.number}</span><h4>{turn.prompt??'Prompt unavailable'}</h4>
          <span className={styles.rank} data-observed={listRank!==null} data-recommended={Boolean(turn.recommendation)||undefined}>{rankText}</span>
        </div>
        {turn.recommendation&&<blockquote>{turn.recommendation}</blockquote>}
        {turn.excerpt&&turn.excerpt!==turn.recommendation&&<blockquote>{turn.excerpt}</blockquote>}
        {modern&&<BriefFollowUp row={row} excerpt={turn.excerpt}/>}
        {modern&&additionalQuotes.length>0&&<div className={styles.followUp}><strong>Branch evidence in the reply</strong>
          {additionalQuotes.map(text=><blockquote key={text}>{text}</blockquote>)}
        </div>}
        {turn.description&&<p className={styles.note}>{modern&&hasArchive&&reading?'Reading retained reply…':modern&&hasArchive&&unavailable?'Reply analysis unavailable.':turn.description}</p>}
        {turn.readable&&<p className={styles.names}>{turn.names.length?
          <><strong>Named in {modern?'reply':'saved text'}</strong> {turn.names.join(' · ')}</>:
          turn.rank==='absent'?'Confirmed by reviewing the full turn recording.':modern?'Tracked-name mentions remain unknown.':'No tracked name appears in the saved text.'}</p>}
      </li>;})}</ol>
    </section>)}
  </article>;
}
