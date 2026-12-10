import { Info } from 'lucide-react';
import { conversationMapMetrics } from '@/lib/conversationMapMetrics';
import type { TurnRankValue } from '@/lib/conversationTurnRank';
import styles from './ConversationMapMetrics.module.css';

type Share = { part: number; total: number };
const percent = ({part, total}: Share) => Math.round(100 * part / total) + '%';
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');

function PointShare({part, total}: Share) {
  return total ? <>{part} / {total} pts <span className={styles.dot}>·</span> {percent({part, total})}</> : <>—</>;
}

function TurnSparkline({series, metric}: {series: Share[]; metric: 'Visibility' | 'Retention'}) {
  const measured = series.filter(turn => turn.total > 0);
  if (measured.length < 2) return <span className={styles.note}>{count(measured.length, 'known turn')}</span>;
  const coordinates = series.map(({part, total}, index) => total
    ? { x: 5 + 23 * index, y: 20 - 16 * part / total }
    : null);
  const line = coordinates.map((point, index) => point
    ? (coordinates[index - 1] ? 'L' : 'M') + point.x + ',' + point.y
    : '').join(' ');
  const description = metric + ' by turn. ' + series.map((turn, index) =>
    'Turn ' + (index + 1) + ', ' + (turn.total ? percent(turn) + ' (' + turn.part + ' of ' + turn.total + ' points)' : 'unknown')
  ).join('. ') + '.';
  return <span className={styles.spark} data-metric={metric}>
    <svg viewBox="0 0 79 24" role="img" aria-label={description}>
      <title>{description}</title>
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"/>
      {coordinates.map((point, i) => point && <circle key={i} cx={point.x} cy={point.y} r={i === 3 ? 3.2 : 1.8} fill="currentColor"/>)}
    </svg>
    <span aria-hidden="true">T1–T4</span>
  </span>;
}

export default function ConversationMapMetrics({turnRanks}: {
  turnRanks: ReadonlyMap<string, readonly TurnRankValue[]>;
}) {
  const m = conversationMapMetrics(turnRanks);
  return <section className={styles.strip} aria-label="Conversation map metrics">
    <dl className={styles.metrics}>
      <div className={styles.card}>
        <dt>T1 visibility</dt>
        <dd className={styles.result}><PointShare part={m.firstVisible} total={m.firstKnown}/></dd>
        <dd className={styles.context}><TurnSparkline metric="Visibility"
          series={m.byTurn.map(t => ({part: t.visible, total: t.known}))}/></dd>
      </div>
      <div className={styles.card}>
        <dt>T4 retention</dt>
        <dd className={styles.result}><PointShare part={m.retained} total={m.retentionEligible}/></dd>
        <dd className={styles.context}><TurnSparkline metric="Retention"
          series={m.byTurn.map(t => ({part: t.retained, total: t.eligible}))}/></dd>
      </div>
      <div className={styles.card}>
        <dt>Avg ranked position</dt>
        <dd className={styles.result}>{m.averageRank === null ? '—' : '#' + m.averageRank.toFixed(1)}</dd>
        <dd className={styles.context}><span className={styles.note}>{count(m.rankedTurns, 'ranked turn')}</span></dd>
      </div>
      <div className={styles.card}>
        <dt>Unranked mentions (M)</dt>
        <dd className={styles.result}>{m.knownTurns ? count(m.mentions, 'turn-mention') : '—'}</dd>
        <dd className={styles.context}>{m.knownTurns
          ? <span className={styles.mentionShare}>{percent({part: m.mentions, total: m.knownTurns})} of known turns</span>
          : <span className={styles.note}>0 known turns</span>}</dd>
      </div>
    </dl>
    <details className={styles.definitions}>
      <summary title="Metric definitions" aria-label="Metric definitions"><Info size={14} aria-hidden="true"/></summary>
      <ul>
        <li><strong>T1 visibility</strong> is the share of known first turns that ranked, recommended, or mentioned the business. The chart shows the same share at each turn.</li>
        <li><strong>T4 retention</strong> is the share of points visible at T1 that were also visible at T4, among points with a known T4 result. The chart follows the T1-visible points with a known result at each turn.</li>
        <li><strong>Average ranked position</strong> uses every recorded numeric list position across all four turns. A recommendation with a list position contributes that rank once.</li>
        <li><strong>Unranked mentions</strong> counts turns marked M. The percentage uses all turns with known results. Lead recommendations are marked R.</li>
      </ul>
    </details>
  </section>;
}
