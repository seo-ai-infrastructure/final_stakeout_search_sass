'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import type { ContactedEngagementKind, ProspectOverview } from '@/lib/prospectAnalytics';
import { compactCreationSeries, countLabel, pluralLabel, windowLabel } from './prospectDashboardView';
import styles from './ProspectDashboard.module.css';

const ACTIONS: { kind: ContactedEngagementKind; label: string; unit: string }[] = [
  { kind: 'open', label: 'Opened a brief', unit: 'opens' },
  { kind: 'read', label: 'Near end / bottom', unit: 'signals' },
  { kind: 'worst', label: 'Lowest-ranking video', unit: 'plays' },
  { kind: 'best', label: 'Highest-ranking video', unit: 'plays' },
];

export default function ProspectDashboardCharts({ overview, onContacted }: { overview: ProspectOverview; onContacted: () => void }) {
  return <>
    <section className={styles.analyticsGrid} aria-label="Brief and outreach analytics">
      <CreationChart overview={overview} />
      <BehaviorChart overview={overview} onContacted={onContacted} />
    </section>
    <details className={styles.metricsExplainer}>
      <summary>About these metrics</summary>
      <div>
        <p><strong>Creation and contact.</strong> Briefs created are saved or unlocked prospect briefs. The chart groups their creation dates; contacted is their current manual stage, including replied and won. It does not show when outreach occurred. Date windows are rolling, and edge buckets can be partial.</p>
        <p><strong>Prospects and events.</strong> A prospect is a saved record, not a verified unique business or person. Each activity row counts records with that action, alongside separate event totals. Actions overlap. Pipeline search and page selection do not change these cohort totals.</p>
        <p><strong>Near end / bottom.</strong> Historical bottom signals are approximate because the marker could load before the end was reached. They do not establish reading, a scroll percentage, or attention.</p>
        <p><strong>Recording evidence.</strong> Plays are recorded events with repeat clicks deduplicated, not raw replay clicks. Furthest position belongs to one recording and event; it is not watched time or completion. Shared-link activity does not verify the visitor’s identity.</p>
      </div>
    </details>
  </>;
}

function CreationChart({ overview }: { overview: ProspectOverview }) {
  const groups = useMemo(() => compactCreationSeries(overview.creation, overview.scope), [overview.creation, overview.scope]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = groups.find((group) => group.key === selectedKey) ?? groups[groups.length - 1];
  const scale = Math.max(2, Math.ceil(Math.max(0, ...groups.map((group) => group.unlocked)) / 2) * 2);
  return <article className={`${styles.panel} ${styles.analyticsPanel}`} aria-labelledby="prospect-creation-chart-title">
    <div className={styles.analyticsHeading}>
      <div><p className={styles.eyebrow}>Build your pipeline</p><h2 id="prospect-creation-chart-title">Briefs created &amp; contacted</h2></div>
      <span className={styles.chartPeriod}>{windowLabel(overview.scope.window)}</span>
    </div>
    <div className={styles.chartLegend}><span><i className={styles.createdKey} aria-hidden="true" />Briefs created</span><span><i className={styles.contactedKey} aria-hidden="true" />Currently contacted</span></div>
    {groups.length ? <>
      <div className={styles.creationChart} role="group" aria-label="Brief creation dates. Select a group for exact totals.">
        <div className={styles.creationAxis} aria-hidden="true"><span>{countLabel(scale)}</span><span>{countLabel(scale / 2)}</span><span>0</span></div>
        <div className={styles.creationBuckets} style={{ '--bucket-count': groups.length } as CSSProperties}>
          {groups.map((group) => <button key={group.key} type="button" className={`${styles.chartBucket} ${selected?.key === group.key ? styles.selectedBucket : ''}`} aria-pressed={selected?.key === group.key} onFocus={() => setSelectedKey(group.key)} onClick={() => setSelectedKey(group.key)} aria-label={`${group.label}: ${pluralLabel(group.unlocked, 'brief')} created; ${countLabel(group.contacted)} currently contacted.`}>
            <span className={styles.bucketBars} aria-hidden="true"><span className={styles.createdBar} style={{ height: `${group.unlocked / scale * 100}%` }}><b>{countLabel(group.unlocked)}</b></span><span className={styles.contactedBar} style={{ height: `${group.contacted / scale * 100}%` }}><b>{countLabel(group.contacted)}</b></span></span>
            <span className={styles.bucketDate}>{group.label}</span>
          </button>)}
        </div>
      </div>
      <div className={styles.chartSelection} aria-live="polite"><strong>{selected.label}</strong><span><b>{countLabel(selected.unlocked)}</b> created · <b>{countLabel(selected.contacted)}</b> currently contacted</span></div>
    </> : <div className={styles.chartEmpty}><p>No briefs created in this cohort.</p><span>Your saved prospect briefs will appear here.</span></div>}
    <p className={styles.chartCaption}>Grouped by brief creation date; contacted reflects current stage.</p>
    <details className={styles.chartData}><summary>View exact values</summary><table><caption className={styles.srOnly}>Counts by brief creation date</caption><thead><tr><th scope="col">Created in</th><th scope="col">Briefs</th><th scope="col">Contacted now</th></tr></thead><tbody>{groups.map((group) => <tr key={group.key}><th scope="row">{group.label}</th><td>{countLabel(group.unlocked)}</td><td>{countLabel(group.contacted)}</td></tr>)}</tbody><tfoot><tr><th scope="row">Total</th><td>{countLabel(overview.totals.unlocked)}</td><td>{countLabel(overview.totals.contacted)}</td></tr></tfoot></table></details>
  </article>;
}

function BehaviorChart({ overview, onContacted }: { overview: ProspectOverview; onContacted: () => void }) {
  const [selectedKind, setSelectedKind] = useState<ContactedEngagementKind>('open');
  const data = overview.contactedEngagement;
  const selected = data.rows.find((row) => row.kind === selectedKind);
  const definition = ACTIONS.find((action) => action.kind === selectedKind)!;
  return <article className={`${styles.panel} ${styles.analyticsPanel}`} aria-labelledby="prospect-behavior-chart-title">
    <div className={styles.analyticsHeading}><div><p className={styles.eyebrow}>Shared brief activity</p><h2 id="prospect-behavior-chart-title">Contacted prospect activity</h2></div><span className={styles.chartPeriod}>{countLabel(data.contacted)} contacted</span></div>
    <p className={styles.behaviorOverview}>Lifetime activity for the currently contacted records in this cohort.</p>
    <div className={styles.behaviorColumnLabels} aria-hidden="true"><span>Action</span><span>Prospects</span><span>Events</span></div>
    <div className={styles.behaviorChart} role="group" aria-label="Independent activity measures among contacted prospects">
      {ACTIONS.map((action) => {
        const row = data.rows.find((value) => value.kind === action.kind);
        return <button type="button" key={action.kind} disabled={!row} className={`${styles.behaviorRow} ${selectedKind === action.kind ? styles.selectedBehavior : ''}`} aria-pressed={selectedKind === action.kind} onFocus={() => setSelectedKind(action.kind)} onClick={() => setSelectedKind(action.kind)} aria-label={row ? `${action.label}${action.kind === 'read' ? ', approximate historical signal' : ''}: ${row.prospects} of ${data.contacted} contacted prospects; ${row.events} recorded ${action.unit}.` : `${action.label}: not reported`}>
          <span className={styles.behaviorAction}>{action.label}{action.kind === 'read' ? <small>approximate</small> : null}<span className={styles.behaviorTrack} aria-hidden="true"><i style={{ width: `${row && data.contacted ? row.prospects / data.contacted * 100 : 0}%` }} /></span></span>
          <span className={styles.behaviorBusinessCount}>{row ? countLabel(row.prospects) : '—'}<small>of {countLabel(data.contacted)}</small></span>
          <span className={styles.behaviorEventCount}>{row ? countLabel(row.events) : '—'}<small>{action.unit}</small></span>
        </button>;
      })}
    </div>
    <div className={styles.behaviorSelection} aria-live="polite"><span>{selected ? `${definition.label} · ${pluralLabel(selected.prospects, 'prospect')} · ${countLabel(selected.events)} recorded ${definition.unit}` : 'This action was not reported.'}</span>{data.contacted > 0 ? <button type="button" className={styles.activityLink} onClick={onContacted}>View contacted prospects</button> : <p>No contacted prospects in this cohort yet.</p>}</div>
    <p className={styles.chartCaption}>Actions overlap. These rows are not a sequential funnel, and activity can precede a manual status change.</p>
  </article>;
}
