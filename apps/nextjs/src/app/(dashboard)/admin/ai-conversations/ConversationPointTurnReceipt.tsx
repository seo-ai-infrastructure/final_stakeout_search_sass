import { Fragment } from 'react';
import { ArrowRight } from 'lucide-react';
import type { CandidateObservation } from '@stakeout/core/conversationObservations';
import { sameBusinessName } from '@stakeout/core/locations';
import { reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { conversationRankAppearance } from '@/lib/conversationRankMarker';
import { conversationListRank, isTurnRecommendation, turnRankValue } from '@/lib/conversationTurnRank';
import { receiptObservation, type ObservationSet } from './ConversationCharts';
import styles from './ConversationPointTurnReceipt.module.css';

type Props = {
  report: ConversationReport; point: ConversationReport['pins'][number]; turn: number; data: ObservationSet | null;
  loading: boolean; onTurn: (turn:number)=>void;
};

function CompetitorChange({before,after,turn}:{before?:CandidateObservation;after?:CandidateObservation;turn:number}) {
  const earlier=before?.competitorRoster, current=after?.competitorRoster;
  const observed=after?.competitors?.map(row=>row.name);
  const comparable=earlier && current && earlier.source===current.source;
  const entered=comparable ? current.names.filter(name=>!earlier.names.some(other=>sameBusinessName(name,other))) : [];
  const left=comparable ? earlier.names.filter(name=>!current.names.some(other=>sameBusinessName(name,other))) : [];
  return <section className={styles.competitors} aria-label="Competitor changes">
    <h4>{turn===1?'Captured competitors':'Competitor changes'} <small>{turn===1?'T1':'T'+(turn-1)+' → T'+turn}</small></h4>
    {comparable ? (entered.length || left.length ? <dl>
      {entered.length>0&&<div><dt>Entered the captured list</dt><dd>{entered.join(' · ')}</dd></div>}
      {left.length>0&&<div><dt>Left the captured list</dt><dd>{left.join(' · ')}</dd></div>}
    </dl> : <p>Same competitors in both captured lists.</p>) : <>
      {turn>1&&<p>Comparison incomplete. Two comparable captured lists are needed to verify changes.</p>}
      {observed?.length ? <p>{turn>1&&<strong>Seen this turn · </strong>}{observed.join(' · ')}</p> :
        <p>{observed?'No competitor identified in the captured reply.':'Competitor evidence unavailable.'}</p>}
    </>}
  </section>;
}

export default function ConversationPointTurnReceipt({report,point,turn,data,loading,onTurn}:Props) {
  const turns=reportTurns(report,point.id);
  const current=turns[turn-1];
  const observations=turns.map(t=>receiptObservation(data,point,t.turn));
  const selected=observations[turn-1];
  const reading=turnRankValue(selected);
  const listRank=conversationListRank(reading);
  const lead=isTurnRecommendation(reading) ? selected?.recommendation?.excerpt : undefined;
  const excerpt=selected?.state==='XML_REPLY' ? selected.finalXml?.excerpt : null;
  const promptVerified=Boolean(current.submittedAt && current.exactPromptMatch===true);
  return <div className={styles.receipt}>
    <div className={styles.progression} role="group" aria-label="Ranks at this point">
      {turns.map((t,i)=>{
        const {label,description,fill}=conversationRankAppearance(turnRankValue(observations[i]));
        return <Fragment key={t.turn}>
          {i>0&&<ArrowRight size={11} aria-hidden="true"/>}
          <button type="button" aria-pressed={turn===t.turn} aria-label={'Turn '+t.turn+', '+description} title={description} onClick={()=>onTurn(t.turn)}>
            <small>T{t.turn}</small><strong style={{borderColor:fill}} data-recommended={label==='R'||undefined}>{label}</strong>
          </button>
        </Fragment>;
      })}
    </div>
    <section className={styles.turn} aria-label={'Turn '+turn+' receipt'}>
      <h4>{promptVerified?'Exact submitted prompt':'Planned prompt'}</h4>
      <p className={styles.prompt}>{current.prompt??'Prompt unavailable.'}</p>
      {listRank!==null&&<p className={styles.position}>{selected?.rankSource==='place_cards'?'Business card position':'Numbered reply position'} · #{listRank}</p>}
      {lead&&<><h4>Lead recommendation</h4><blockquote>{lead}</blockquote></>}
      {excerpt && excerpt!==lead && <><h4>AI reply excerpt</h4><blockquote>{excerpt}</blockquote></>}
      {!excerpt&&<p>{loading?'Reading the captured reply…':'No verified reply excerpt for this turn.'}</p>}
    </section>
    <CompetitorChange turn={turn} before={observations[turn-2]} after={selected}/>
  </div>;
}
