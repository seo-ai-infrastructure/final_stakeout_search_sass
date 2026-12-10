import { Fragment, type CSSProperties } from 'react';
import { ArrowRight, ArrowUpRight, Video, VideoOff } from 'lucide-react';
import type { CandidateObservation } from '@stakeout/core/conversationObservations';
import { sameBusinessName } from '@stakeout/core/locations';
import { reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { conversationRankAppearance } from '@/lib/conversationRankMarker';
import { conversationListRank, isTurnRecommendation, turnRankValue, type TurnRankValue } from '@/lib/conversationTurnRank';
import { rankTextColor } from '@/lib/gridColumns';
import { receiptObservation, type ObservationSet } from './ConversationCharts';
import styles from './ConversationPointTurnReceipt.module.css';

type Props = {
  report: ConversationReport;
  point: ConversationReport['pins'][number];
  turn: number;
  data: ObservationSet | null;
  loading: boolean;
  onTurn: (turn: number) => void;
  recordingHref?: string;
};

function CompetitorChange({before,after,turn}:{before?:CandidateObservation;after?:CandidateObservation;turn:number}) {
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

function outcomeLabel(reading: TurnRankValue, observation?: CandidateObservation) {
  const listRank = conversationListRank(reading);
  const position = listRank === null ? null :
    (observation?.rankSource === 'place_cards' ? 'Business card position' : 'Numbered reply position') + ' · #' + listRank;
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

export default function ConversationPointTurnReceipt({report,point,turn,data,loading,onTurn,recordingHref}:Props) {
  const timeline = reportTurns(report, point.id).map(step => {
    const observation = receiptObservation(data, point, step.turn);
    const reading = turnRankValue(observation);
    const appearance = conversationRankAppearance(reading);
    const lead = isTurnRecommendation(reading) ? observation?.recommendation?.excerpt : null;
    const excerpt = observation?.state === 'XML_REPLY' ? observation.finalXml?.excerpt : null;
    return {step, observation, reading, appearance, lead, excerpt};
  });

  return <div className={styles.receipt}>
    <div className={styles.progression} role="group" aria-label="Ranks at this point">
      {timeline.map(({step,appearance}, index) => <Fragment key={step.turn}>
        {index > 0 && <ArrowRight size={12} aria-hidden="true"/>}
        <button type="button" aria-pressed={turn === step.turn} aria-label={'Turn ' + step.turn + ', ' + appearance.description}
          title={'Inspect turn ' + step.turn + ' · ' + appearance.description} onClick={() => onTurn(step.turn)}
          style={{'--turn-color': appearance.fill, color: rankTextColor(appearance.fill)} as CSSProperties}>
          <span>T{step.turn}</span><strong>{appearance.label}</strong>
        </button>
      </Fragment>)}
    </div>
    <ol className={styles.timeline} aria-label="Four-turn conversation timeline" role="list">
      {timeline.map(({step,observation,reading,appearance,lead,excerpt}) => {
        const active = step.turn === turn;
        const verified = Boolean(step.submittedAt && step.exactPromptMatch === true);
        const proof = lead || excerpt;
        const preview = proof && excerptPreview(proof);
        const additionalQuote = excerpt && excerpt !== proof ? excerpt : null;
        const kind = step.turn === 1 ? 'Initial query' : step.turn === 4 ? 'Final turn' : 'Follow-up';
        return <li key={step.turn} data-turn={step.turn} aria-current={active ? 'step' : undefined}
          style={{'--turn-color': appearance.fill} as CSSProperties}>
          <h4>Turn {step.turn} <span aria-hidden="true">·</span> {kind}</h4>
          <p className={styles.prompt}><span className={verified ? styles.srOnly : styles.planned}>
            {verified ? 'Exact submitted prompt' : 'Planned prompt'} </span>{step.prompt || 'Prompt unavailable.'}</p>
          <p className={styles.outcome}>{outcomeLabel(reading, observation)}</p>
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
    <CompetitorChange turn={turn} before={timeline[turn-2]?.observation} after={timeline[turn-1]?.observation}/>
    <div className={styles.video}>
      {recordingHref ? <a href={recordingHref} target="_blank" rel="noopener noreferrer">
        <Video size={15} aria-hidden="true"/> View point recording <ArrowUpRight size={13} aria-hidden="true"/>
        <span className={styles.srOnly}> (opens in a new tab)</span>
      </a> : <span><VideoOff size={15} aria-hidden="true"/> No recording for this attempt</span>}
    </div>
  </div>;
}
