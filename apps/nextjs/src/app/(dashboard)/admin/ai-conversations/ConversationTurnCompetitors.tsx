'use client';

import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { ObservedCompetitor } from '@stakeout/core/conversationObservations';
import { reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { conversationRankAppearance, conversationRankTextColor } from '@/lib/conversationRankMarker';
import { receiptObservation, xmlReadState, type ObservationSet, type XmlReadState } from './ConversationCharts';
import styles from './ConversationTurnCompetitors.module.css';

type Point = ConversationReport['pins'][number];

type Props = {
  report: ConversationReport;
  point?: Point;
  data: ObservationSet | null;
  loading: boolean;
  failed: boolean;
  onInspect: (pointId: string, turn: number) => void;
};

const sourceLabels: Record<ObservedCompetitor['source'], string> = {
  place_cards: 'Business card',
  ordered_list: 'Numbered reply',
  mention: 'Mention in reply',
};

function unavailableText(state: XmlReadState, loading: boolean, failed: boolean) {
  if (failed || state === 'failed') return 'The captured reply could not be read.';
  if (state === 'noArchive') return 'There is no verified reply capture for this point.';
  if (loading) return 'Reading the captured reply…';
  if (state === 'noExcerpt') return 'There is insufficient reply evidence for this turn.';
  return 'Competitor evidence is unavailable for this turn.';
}

function CompetitorRow({ competitor }: { competitor: ObservedCompetitor }) {
  const ranked = competitor.rank !== null;
  const color = ranked ? conversationRankAppearance(competitor.rank).fill : undefined;
  return <li>
    <details className={styles.evidence}>
      <summary>
        <span className={styles.name}>{competitor.name}</span>
        {color
          ? <span className={styles.position} style={{backgroundColor: color, color: conversationRankTextColor(color)}} aria-label={'Observed rank '+competitor.rank}>#{competitor.rank}</span>
          : <span className={styles.mention}>Mention only</span>}
        <ChevronDown className={styles.chevron} size={14} aria-hidden="true"/>
      </summary>
      <div className={styles.excerpt}>
        <span>{sourceLabels[competitor.source]}</span>
        <blockquote>{competitor.excerpt}</blockquote>
      </div>
    </details>
  </li>;
}

export default function ConversationTurnCompetitors({ report, point, data, loading, failed, onInspect }: Props) {
  const number = point ? report.pins.findIndex(pin => pin.id === point.id) + 1 : 0;
  const location = [point?.city, point?.stateCode].filter(Boolean).join(', ');
  return <section className={styles.panel} aria-label="Competitors by turn">
    <header className={styles.panelHead}>
      <h3>Competitors by turn</h3>
      {point && <span>Point {number}{location && ' · '+location}</span>}
    </header>
    {!point ? <p className={styles.empty}>No scan point is available.</p> :
      <div className={styles.turns}>
        {reportTurns(report, point.id).map(turn => {
          const observation = receiptObservation(data, point, turn.turn);
          const competitors = observation?.state === 'XML_REPLY' ? observation.competitors : undefined;
          const readState = xmlReadState(point, observation);
          return <section aria-label={'Turn '+turn.turn+' competitors'} className={styles.turn} key={point.id+'-'+turn.turn}>
            <header className={styles.turnHead}>
              <div className={styles.caption}>
                <span>Turn {turn.turn}</span>
                {competitors && <small>{competitors.length} {competitors.length === 1 ? 'competitor' : 'competitors'}</small>}
              </div>
              <h4>{turn.prompt || 'Prompt unavailable'}</h4>
            </header>
            {competitors?.length
              ? <ul className={styles.businesses}>
                  {[...competitors].sort((a,b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)).map(competitor =>
                    <CompetitorRow key={competitor.name} competitor={competitor}/>)}
                </ul>
              : <p className={styles.empty}>{competitors
                  ? 'No competitors identified in this captured reply.'
                  : unavailableText(readState, loading, failed)}</p>}
            {readState === 'readable' && <button type="button" className={styles.inspect}
              aria-label={`Inspect point ${number}, turn ${turn.turn}`} onClick={()=>onInspect(point.id, turn.turn)}>
              Inspect turn <ArrowUpRight size={14} aria-hidden="true"/>
            </button>}
          </section>;
        })}
      </div>}
  </section>;
}
