'use client';

import { useId, useMemo, type ReactNode } from 'react';
import type { GridScanData } from './GeoGridDashboard';
import { reportAioTracker, type ReportAioPoint } from '../lib/reportAioTracker';
import styles from './ReportAioTracker.module.css';

type Props = {
  scan: GridScanData;
  onSelectPoint: (id: string) => void;
  onFocusPoints?: (ids: string[]) => void;
};

function PointCount({ points, label, onFocus, children, className }: {
  points: ReportAioPoint[];
  label: string;
  onFocus?: (ids: string[]) => void;
  children: ReactNode;
  className?: string;
}) {
  return onFocus && points.length ? (
    <button type="button" className={`${styles['report-aio-focus']} ${className ?? ''}`} onClick={() => onFocus(points.map((p) => p.id))} aria-label={`Show ${points.length} ${label} on the map`} title="Show these points on the map">
      {children}
    </button>
  ) : <span className={className}>{children}</span>;
}

function EvidenceTags({ point }: { point: ReportAioPoint }) {
  if (!point.triggered) return <span className={styles['report-aio-muted']}>No AIO</span>;
  if (point.reading === 'unread') return <span className={styles['report-aio-muted']}>Unknown</span>;
  if (point.reading === 'summary') return <span className={styles['report-aio-muted']}>Detailed flags unavailable</span>;
  const tags = [
    point.featured && (point.featured === 'card' ? 'Featured card' : 'Featured inline'),
    point.named && 'Named',
    point.listing && 'Listing cited',
    point.website && 'Website cited',
  ].filter(Boolean);
  return <div className={styles['report-aio-tags']}>
    {tags.map((tag) => <span key={String(tag)}>{tag}</span>)}
    {point.possibleWebsite && <span className={styles['report-aio-possible']}>Possible website</span>}
    {!tags.length && !point.possibleWebsite && <span className={styles['report-aio-muted']}>Business not found</span>}
  </div>;
}

export function ReportAioTracker({ scan, onSelectPoint, onFocusPoints }: Props) {
  const titleId = useId();
  const data = useMemo(() => reportAioTracker(scan.pins, scan.targetBusiness), [scan.pins, scan.targetBusiness]);
  const completed = data.points.length;
  const details = data.detailed.length;
  const flagRows = [
    { key: 'featured', label: 'Featured', points: data.flags.featured, detail: `${data.flags.featuredCard.length} business cards · ${data.flags.featuredInline.length} inline` },
    { key: 'named', label: 'Named in answer prose', points: data.flags.named },
    { key: 'listing', label: 'Google listing cited', points: data.flags.listing },
    { key: 'website', label: 'Website cited', points: data.flags.website },
    { key: 'possible', label: 'Possible website citation', points: data.flags.possibleWebsite, detail: 'Website ownership unconfirmed' },
  ];
  return (
    <section className={styles['report-aio']} aria-labelledby={titleId}>
      <header className={styles['report-aio-heading']}>
        <div><p className={styles['report-aio-eyebrow']}>Google AI Overviews</p><h2 id={titleId}>AI Overview Tracker</h2></div>
        <span className={styles['report-aio-badge']}>{scan.trackAiOverviews ? `${completed} completed points` : 'Not tracked'}</span>
      </header>
      {!scan.trackAiOverviews ? (
        <p className={styles['report-aio-empty']}>AI Overview tracking was not enabled for this scan.</p>
      ) : !completed ? (
        <p className={styles['report-aio-empty']}>AI Overview readings will appear as scan points complete.</p>
      ) : <>
        <div className={styles['report-aio-stats']}>
          <div className={styles['report-aio-stat']}>
            <p>AIO triggered</p>
            <div className={styles['report-aio-trigger-values']}>
              <PointCount points={data.triggered} label="points with an AI Overview" onFocus={onFocusPoints}><strong>{data.triggered.length}</strong><small>Yes</small></PointCount>
              <span className={styles['report-aio-stat-divider']} aria-hidden="true" />
              <PointCount points={data.noOverview} label="points without an AI Overview" onFocus={onFocusPoints}><strong>{data.noOverview.length}</strong><small>No</small></PointCount>
            </div>
            <span>of {completed} completed points</span>
          </div>
          <div className={styles['report-aio-stat']}>
            <p>Business appeared</p>
            <PointCount points={data.appeared} label="points where the business appeared" onFocus={onFocusPoints} className={styles['report-aio-stat-value']}>
              <strong>{data.readable.length ? data.appeared.length : '–'}</strong><small> / {data.readable.length}</small>
            </PointCount>
            <span>readable AI answers</span>
          </div>
          <div className={styles['report-aio-stat']}>
            <p>Avg. observed AI place</p>
            <PointCount points={data.positioned} label="points with a numbered AI position" onFocus={onFocusPoints} className={styles['report-aio-stat-value']}>
              <strong>{data.averagePosition === null ? '–' : `#${data.averagePosition.toFixed(1)}`}</strong>
            </PointCount>
            <span>{data.positioned.length} numbered placements</span>
          </div>
          <div className={styles['report-aio-stat']}>
            <p>Cited websites</p><div className={styles['report-aio-stat-value']}><strong>{data.citedDomains.length}</strong></div>
            <span>unique recorded domains</span>
          </div>
        </div>

        <div className={styles['report-aio-breakdown']}>
          <div className={styles['report-aio-section-heading']}>
            <h3>How the business appeared</h3><span>{details} AI answers with detailed flags</span>
          </div>
          <div className={styles['report-aio-flags']}>
            {flagRows.map((flag) => <div key={flag.key} className={styles['report-aio-flag']}>
              <div className={styles['report-aio-flag-label']}><span>{flag.label}</span>{flag.detail && <small>{flag.detail}</small>}</div>
              <div className={`${styles['report-aio-bar']} ${flag.key === 'possible' ? styles['report-aio-bar-possible'] : ''}`} aria-hidden="true"><span style={{ width: `${details ? flag.points.length / details * 100 : 0}%` }} /></div>
              <PointCount points={flag.points} label={`points with ${flag.label.toLowerCase()}`} onFocus={onFocusPoints} className={styles['report-aio-ratio']}>
                <strong>{details ? flag.points.length : '–'}</strong><span> / {details}</span>
              </PointCount>
            </div>)}
          </div>
          <div className={styles['report-aio-notes']}>
            <p>Flags can overlap. One point can be featured, named and cited.</p>
            <div><span>Unread: <b>{data.unread.length}</b></span><span>Summary only: <b>{data.summary.length}</b></span><span>No AIO: <b>{data.noOverview.length}</b> / {completed}</span></div>
          </div>
        </div>

        <div className={styles['report-aio-ledger']}>
          <div className={styles['report-aio-section-heading']}><h3>Point-by-point evidence</h3><span>Select a point to open its receipt</span></div>
          <div className={styles['report-aio-table-scroll']} tabIndex={0} aria-label="Scrollable AI Overview point readings">
            <table className={styles['report-aio-table']}>
              <caption className={styles['report-aio-sr-only']}>AI Overview trigger, business position and independent evidence flags for every completed point.</caption>
              <thead><tr><th scope="col">Point</th><th scope="col">AIO triggered</th><th scope="col">Your AI place</th><th scope="col">Recorded evidence</th></tr></thead>
              <tbody>{data.points.map((point) => <tr key={point.id}>
                <th scope="row"><button type="button" onClick={() => onSelectPoint(point.id)} className={styles['report-aio-point']} aria-label={`Open receipt for point ${point.label}, ${point.area}`}><span>{point.label}<span aria-hidden="true"> ↗</span></span><small>{point.area}</small></button></th>
                <td><span className={`${styles['report-aio-trigger']} ${point.triggered ? styles['report-aio-yes'] : ''}`}>{point.triggered ? 'Yes' : 'No'}</span></td>
                <td><span title={point.positionDetail} className={`${styles['report-aio-place']} ${point.appeared ? styles['report-aio-present'] : point.triggered && point.appeared === false ? styles['report-aio-absent-business'] : ''}`}>{point.positionLabel}</span></td>
                <td><EvidenceTags point={point} /></td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className={styles['report-aio-legend']}><span><b>–</b> No AIO</span><span><b>?</b> Unread answer</span><span><b>10+</b> Business not found</span><span><b>Present</b> Found without a numbered position</span></p>
          <p className={styles['report-aio-footnote']}>10+ is a not-found marker. Only recorded numeric positions enter the average.</p>
        </div>
      </>}
    </section>
  );
}
