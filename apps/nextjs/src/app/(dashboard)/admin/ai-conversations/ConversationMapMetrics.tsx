import { conversationMapMetrics } from '@/lib/conversationMapMetrics';
import type { TurnRankValue } from '@/lib/conversationTurnRank';
import styles from './ConversationMapMetrics.module.css';

const percent = (part: number, total: number) => total ? Math.round(100 * part / total) + '%' : '—';
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');

export default function ConversationMapMetrics({ turnRanks }: {
  turnRanks: ReadonlyMap<string, readonly TurnRankValue[]>;
}) {
  const m = conversationMapMetrics(turnRanks);
  return <section className={styles.strip} aria-label="Conversation map metrics">
    <dl className={styles.metrics}>
      <div><dt>Turn 1 visibility</dt><dd>{percent(m.firstVisible, m.firstKnown)}</dd>
        <dd className={styles.basis}>{m.firstVisible} of {count(m.firstKnown, 'point')}</dd></div>
      <div><dt>Turn 4 retention</dt><dd>{percent(m.retained, m.retentionEligible)}</dd>
        <dd className={styles.basis}>{m.retained} of {count(m.retentionEligible, 'eligible point')}</dd></div>
      <div><dt>Average rank</dt><dd>{m.averageRank?.toFixed(1) ?? '—'}</dd>
        <dd className={styles.basis}>{count(m.rankedTurns, 'ranked turn')}</dd></div>
      <div><dt>Unranked mentions</dt><dd>{m.knownTurns ? m.mentions : '—'}</dd>
        <dd className={styles.basis}>{count(m.knownTurns, 'known turn')}</dd></div>
    </dl>
    <details className={styles.definitions}>
      <summary>Metric definitions</summary>
      <ul>
        <li><strong>Turn 1 visibility</strong> counts points where the business was ranked, recommended, or mentioned, divided by points with a known first turn.</li>
        <li><strong>Turn 4 retention</strong> counts how many points visible in Turn 1 were still visible in Turn 4. Only points with a known fourth turn qualify.</li>
        <li><strong>Average rank</strong> uses recorded numeric list positions across all four turns. A recommendation with a list position contributes that rank once.</li>
        <li><strong>Unranked mentions</strong> counts turns marked M. A lead recommendation is marked R and has its own classification.</li>
      </ul>
    </details>
  </section>;
}
