'use client';

import { useMemo } from 'react';
import { pinAi } from '@stakeout/core/aiFlags';
import { aiPosition } from '@/lib/marketInsights';
import { reportSummary } from '@/lib/reportSummary';
import type { GridPinData, GridScanData } from './GeoGridDashboard';
import styles from './ReportMetricsStrip.module.css';

type Metric = { label: string; value: string; unit?: string; context: string; detail?: string };
const count = (value: number) => value.toLocaleString('en-US');
const ratio = (value: number, total: number) => total > 0
  ? { value: count(value), unit: `/ ${count(total)}` }
  : { value: '—' };

/** Numbered placements only: a local rank or a not-found marker is never an AI position. */
function observedAiPosition(pin: GridPinData, business: string): number | null {
  const reading = pinAi(pin);
  const position = reading.state === 'parsed'
    ? reading.featured?.kind === 'card' ? reading.featured.card_position : null
    : reading.state === 'legacy'
      ? (pin.insights?.v === 1 ? aiPosition(pin.insights.ai.named, business)?.pos : null) ?? pin.proxyMeta?.aiPosition ?? null
      : null;
  return typeof position === 'number' && Number.isInteger(position) && position > 0 ? position : null;
}

/** A compact view of this scan's stored observations; no new requests or inferred trends. */
export default function ReportMetricsStrip({ scan, mode = 'overview' }: { scan: GridScanData; mode?: 'overview' | 'aio' }) {
  const metrics = useMemo<Metric[]>(() => {
    const completed = scan.pins.filter((pin) => pin.status === 'COMPLETED');
    const triggered = completed.filter((pin) => pin.hasAiOverview === true);
    const triggerMetric: Metric = {
      label: 'AI Overviews shown',
      ...ratio(triggered.length, completed.length),
      context: 'Completed search points',
      detail: completed.length ? 'Recorded in this scan' : 'No completed points yet',
    };

    if (mode === 'aio') {
      const readable = triggered.filter((pin) => {
        const state = pinAi(pin).state;
        return state === 'parsed' || state === 'legacy';
      });
      const appeared = readable.filter((pin) => pinAi(pin).visible === true).length;
      const earlier = readable.filter((pin) => pinAi(pin).state === 'legacy').length;
      const positions = readable.flatMap((pin) => {
        const position = observedAiPosition(pin, scan.targetBusiness);
        return position === null ? [] : [position];
      });
      const average = positions.length ? positions.reduce((sum, position) => sum + position, 0) / positions.length : null;
      return [
        triggerMetric,
        {
          label: 'Business appeared',
          ...ratio(appeared, readable.length),
          context: 'Readable AI answers',
          detail: 'Named, featured, or cited',
        },
        {
          label: 'Average AI position',
          value: average === null ? '—' : `#${average.toFixed(1)}`,
          context: positions.length ? `Across ${count(positions.length)} numbered placements` : 'No numbered placements recorded',
          detail: 'Mentions without a position excluded',
        },
        {
          label: 'Answers read',
          ...ratio(readable.length, triggered.length),
          context: 'Recorded AI Overviews',
          detail: earlier ? `${count(earlier)} use an earlier reading` : 'Unread answers excluded from appearance',
        },
      ];
    }

    const summary = reportSummary(scan);
    const local = summary.share.local;
    const recordings = scan.pins.filter((pin) => Boolean(pin.videoUrl)).length;
    return [
      {
        label: 'Local top 3',
        value: local.solv === null ? '—' : `${Math.round(local.solv)}%`,
        context: `${count(local.top3)} of ${count(local.points)} points with local results`,
        detail: local.points ? 'This scan’s local visibility' : 'No local-result points recorded',
      },
      triggerMetric,
      {
        label: 'Average local rank',
        value: summary.avgRank === null ? '—' : `#${summary.avgRank.toFixed(1)}`,
        context: `Across ${count(summary.found)} found local results`,
        detail: 'Not-found points excluded',
      },
      {
        label: 'Recordings available',
        ...ratio(recordings, scan.pins.length),
        context: 'Scan points with a recording',
        detail: 'Open any point to inspect its receipt',
      },
    ];
  }, [scan, mode]);

  return (
    <section className={styles.strip} aria-label={mode === 'aio' ? 'AI Overview summary' : 'Scan summary'}>
      <dl className={styles.metrics}>
        {metrics.map((metric) => (
          <div className={styles.metric} key={metric.label}>
            <dt className={styles.label}>{metric.label}</dt>
            <dd className={styles.value}>
              {metric.value}
              {metric.unit && <span className={styles.unit}>{metric.unit}</span>}
            </dd>
            <dd className={styles.context}>{metric.context}</dd>
            {metric.detail && <dd className={styles.detail}>{metric.detail}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}
