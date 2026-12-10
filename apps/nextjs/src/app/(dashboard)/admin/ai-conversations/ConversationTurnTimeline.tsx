import { Fragment, type CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import type { CandidateObservation } from '@stakeout/core/conversationObservations';
import { sameBusinessName } from '@stakeout/core/locations';
import { conversationRankAppearance, conversationRankTextColor } from '@/lib/conversationRankMarker';
import { conversationListRank, isTurnRecommendation, type TurnRankValue } from '@/lib/conversationTurnRank';
import styles from './ConversationPointTurnReceipt.module.css';

type TimelineTurn = {
  turn: number;
  prompt: string | null;
  submitted: boolean;
  rank: TurnRankValue;
  rankSource?: CandidateObservation['rankSource'] | null;
  competitors?: CandidateObservation['competitors'] | null;
  competitorRoster?: CandidateObservation['competitorRoster'] | null;
  recommendationExcerpt?: string | null;
  excerpt?: string | null;
};
function CompetitorChange({before,after,turn}:{before?:TimelineTurn;after?:TimelineTurn;turn:number}) {
  const earlier=before?.competitorRoster, current=after?.competitorRoster;
  const observed=after?.competitors?.map(row=>row.name) ?? current?.names;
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
        (turn===1 || observed) && <p>{observed?'No competitor identified in the captured reply.':'Competitor evidence unavailable.'}</p>}
    </>}
  </section>;
}

export function outcomeLabel(reading: TurnRankValue, rankSource?: CandidateObservation['rankSource'] | null) {
  const listRank = conversationListRank(reading);
  const position = listRank === null ? null :
    (rankSource === 'place_cards' ? 'Business card position' : 'Numbered reply position') + ' · #' + listRank;
  if (isTurnRecommendation(reading)) return position ? 'Lead recommendation · ' + position : 'Lead recommendation';
  if (position) return position;
  if (reading === 'M') return 'Mentioned without a list rank';
  if (reading === 'absent') return '20+ · Not found in the reviewed turn';
  return 'Rank unknown';
}

function excerptPreview(quote: string) {
  const characters = Array.from(quote);
  if (characters.length <= 112) return quote;
  const prefix = characters.slice(0, 112).join('');
  const lastSpace = prefix.lastIndexOf(' ');
  return (lastSpace > 64 ? prefix.slice(0, lastSpace) : prefix).trimEnd() + '…';
}

export default function ConversationTurnTimeline({steps,turn,onTurn,loading=false}:{
  steps: readonly TimelineTurn[];
  turn: number;
  onTurn: (turn:number) => void;
  loading?: boolean;
}) {
  return <>
    <div className={styles.progression} role="group" aria-label="Ranks at this point">
      {steps.map((step, index) => {
        const appearance = conversationRankAppearance(step.rank);
        return <Fragment key={step.turn}>
        {index > 0 && <ArrowRight size={12} aria-hidden="true"/>}
        <button type="button" aria-pressed={turn === step.turn} aria-label={'Turn ' + step.turn + ', ' + appearance.description}
          title={'Inspect turn ' + step.turn + ' · ' + appearance.description} onClick={() => onTurn(step.turn)}
          style={{'--turn-color': appearance.fill, color: conversationRankTextColor(appearance.fill)} as CSSProperties}>
          <span>T{step.turn}</span><strong>{appearance.label}</strong>
        </button>
      </Fragment>;})}
    </div>
    <ol className={styles.timeline} aria-label="Four-turn conversation timeline" role="list">
      {steps.map(step => {
        const appearance = conversationRankAppearance(step.rank);
        const lead = step.recommendationExcerpt, excerpt = step.excerpt;
        const active = step.turn === turn;
        const verified = step.submitted;
        const proof = lead || excerpt;
        const preview = proof && excerptPreview(proof);
        const additionalQuote = excerpt && excerpt !== proof ? excerpt : null;
        const kind = step.turn === 1 ? 'Initial query' : step.turn === 4 ? 'Final turn' : 'Follow-up';
        return <li key={step.turn} data-turn={step.turn} aria-current={active ? 'step' : undefined}
          style={{'--turn-color': appearance.fill} as CSSProperties}>
          <h4>Turn {step.turn} <span aria-hidden="true">·</span> {kind}</h4>
          <p className={styles.prompt}><span className={verified ? styles.srOnly : styles.planned}>
            {verified ? 'Exact submitted prompt' : 'Planned prompt'} </span>{step.prompt || 'Prompt unavailable.'}</p>
          <p className={styles.outcome}>{outcomeLabel(step.rank, step.rankSource)}</p>
          {preview ? <blockquote className={styles.proof}>{preview}</blockquote> :
            <p className={styles.missing}>{loading ? 'Reading the captured reply…' : 'No verified reply excerpt for this turn.'}</p>}
          {active && proof && (preview !== proof || additionalQuote) && <details className={styles.evidence}>
            <summary>Turn {step.turn} evidence</summary>
            {preview !== proof && <><h5>{lead ? 'Lead recommendation' : 'AI reply excerpt'}</h5><blockquote>{proof}</blockquote></>}
            {additionalQuote && <><h5>AI reply excerpt</h5><blockquote>{additionalQuote}</blockquote></>}
          </details>}
        </li>;
      })}
    </ol>
    <CompetitorChange turn={turn} before={steps[turn-2]} after={steps[turn-1]}/>
  </>;
}
