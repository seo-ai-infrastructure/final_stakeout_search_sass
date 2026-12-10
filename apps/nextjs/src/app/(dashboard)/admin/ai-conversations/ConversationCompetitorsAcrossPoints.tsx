'use client';

import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { competitorCoverage, type CompetitorCoverageRow } from '@/lib/conversationCompetitorCoverage';
import { reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { conversationRankAppearance, conversationRankTextColor } from '@/lib/conversationRankMarker';
import { receiptObservation, type ObservationSet } from './ConversationCharts';
import styles from './ConversationCompetitorsAcrossPoints.module.css';

type Props = {
  report: ConversationReport;
  data: ObservationSet | null;
  loading: boolean;
  failed: boolean;
  onInspect: (pointId: string, turn: number) => void;
};

function BusinessRow({ row, readable, turn, onInspect }: {
  row: CompetitorCoverageRow;
  readable: number;
  turn: number;
  onInspect: Props['onInspect'];
}) {
  const rank = row.best === null ? '—' :
    row.best === row.worst ? '#' + row.best : '#' + row.best + '–#' + row.worst;
  return <li>
    <details className={styles.business}>
      <summary>
        <span className={styles.name}>{row.name}</span>
        <span className={styles.metric} aria-label={`Appeared at ${row.locations.length} of ${readable} readable points`}>
          {row.locations.length}/{readable}
        </span>
        <span className={styles.metric} aria-label={row.best === null ? 'No observed rank' : 'Observed rank '+rank}>{rank}</span>
        <span className={styles.metric} aria-label={`Mention only at ${row.mentionOnly} ${row.mentionOnly === 1 ? 'point' : 'points'}`}>{row.mentionOnly}</span>
        <ChevronDown size={14} aria-hidden="true" className={styles.chevron}/>
      </summary>
      <ul className={styles.locations}>
        {row.locations.map(({id, number, location, evidence}) => {
          const color = evidence.rank === null ? undefined : conversationRankAppearance(evidence.rank).fill;
          const source = evidence.source === 'place_cards' ? 'Business card' :
            evidence.source === 'ordered_list' ? 'Numbered reply' : 'Mention in reply';
          return <li key={id}>
            <div className={styles.locationHead}>
              <button type="button" className={styles.inspect} aria-label={`Inspect point ${number}, turn ${turn}`}
                onClick={() => onInspect(id, turn)}>Point {number} <ArrowUpRight size={13} aria-hidden="true"/></button>
              {color ? <span className={styles.rank} style={{backgroundColor:color, color:conversationRankTextColor(color)}}>#{evidence.rank}</span> :
                <span className={styles.mention}>Mention only</span>}
              <span className={styles.source}>{source}</span>
            </div>
            {location && <p className={styles.location}>{location}</p>}
            <blockquote>{evidence.excerpt}</blockquote>
          </li>;
        })}
      </ul>
    </details>
  </li>;
}

export default function ConversationCompetitorsAcrossPoints({ report, data, loading, failed, onInspect }: Props) {
  const total = Math.max(report.totalPins ?? 0, report.pins.length);
  const points = report.pins.map((point, index) => {
    const city = [point.city, point.stateCode].filter(Boolean).join(', ');
    const coordinates = Number.isFinite(point.lat) && Number.isFinite(point.lng)
      ? point.lat.toFixed(4)+', '+point.lng.toFixed(4) : '';
    const location = [city, coordinates].filter(Boolean).join(' · ');
    return { point, number: index + 1, location, turns: reportTurns(report, point.id) };
  });
  return <section className={styles.panel} aria-label="Competitors across all points">
    <h3>Competitors by turn</h3>
    <div className={styles.turns}>
      {[1, 2, 3, 4].map(turn => {
        const prompts = new Set(points.map(p => p.turns[turn - 1].prompt).filter(Boolean));
        const prompt = prompts.size > 1 ? 'Prompts vary by point' : [...prompts][0] || 'Prompt unavailable';
        const { rows, readable } = competitorCoverage(points.map(({point, number, location}) => {
          const observation = receiptObservation(data, point, turn);
          return { id: point.id, number, location, competitors: observation?.state === 'XML_REPLY' ? observation.competitors : undefined };
        }), report.targetBusiness);

        return <section className={styles.turn} key={turn} aria-label={'Turn '+turn+' competitors across points'}>
          <header className={styles.turnHead}>
            <div className={styles.caption}><span>Turn {turn}</span><small>{readable} of {total} points with readable competitor evidence</small></div>
            <h4>{prompt}</h4>
          </header>
          {rows.length ? <>
            <div className={styles.columns} aria-hidden="true"><span>Competitor</span><span>Points</span><span>Rank</span><span>Mention only</span></div>
            <ul className={styles.businesses}>{rows.map(row =>
              <BusinessRow key={row.key} row={row} readable={readable} turn={turn} onInspect={onInspect}/>)}</ul>
          </> : <p className={styles.empty}>
            {readable ? 'No competitors identified at the readable points for this turn.' :
              failed ? 'Competitor evidence could not be loaded for this turn.' :
                loading ? 'Reading the captured replies…' : 'Competitor evidence is unavailable for this turn.'}
          </p>}
        </section>;
      })}
    </div>
  </section>;
}
