'use client';

import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, FileText, Globe2, RefreshCw } from 'lucide-react';
import {
  loadOrganicReport,
  organicDomainMatches,
  organicPositionLabel,
  organicReportSummary,
  type OrganicObservationState,
  type OrganicPoint,
  type OrganicReport,
} from '../lib/reportOrganicClient';
import type { GridScanData } from './GeoGridDashboard';

type Props = {
  scan: GridScanData;
  identifier: string;
  shared?: boolean;
  onOpenPoint: (id: string) => void;
};

const stateLabel: Record<OrganicObservationState, string> = {
  captured: 'Captured',
  not_captured: 'Not saved',
  unreadable: 'Unreadable',
  unsupported: 'Not supported',
};
const stateDetail: Record<OrganicObservationState, string> = {
  captured: 'Unpaid website entries were read from the saved search page.',
  not_captured: 'Website results were not retained for this point. Its ranking is unknown.',
  unreadable: 'The saved page could not be read reliably. Its website ranking is unknown.',
  unsupported: 'This search surface does not provide supported website-result evidence.',
};
const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function capturedAt(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : dateFormat.format(date) + ' ET';
}
const pointLabel = (point: OrganicPoint) => `R${point.r + 1} · C${point.c + 1}`;

/** Website results are requested only while this tab is mounted. No scan or paid report is generated. */
export function ReportOrganicTracker({ scan, identifier, shared = false, onOpenPoint }: Props) {
  const titleId = useId();
  const rowsId = useId();
  const [report, setReport] = useState<OrganicReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [reload, setReload] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setReport(null);
    setError('');
    setLoading(true);
    setProgress(null);
    setExpanded(null);
    void loadOrganicReport(identifier, shared, {
      expectedScanId: scan.id,
      signal: controller.signal,
      onProgress: (loaded, total) => { if (!controller.signal.aborted) setProgress({ loaded, total }); },
    }).then((data) => {
      if (!controller.signal.aborted) setReport(data);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Website results could not be loaded. Try again.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [identifier, shared, scan.id, scan.completedPins, scan.targetDomain, reload]);

  const totals = useMemo(() => report ? organicReportSummary(report) : null, [report]);
  const refresh = <button type="button" className="report-button report-organic-reload" onClick={() => setReload((value) => value + 1)} disabled={loading}><RefreshCw size={13} aria-hidden />Reload results</button>;

  return <section className="report-standalone-panel report-organic" aria-labelledby={titleId}>
    <header className="report-view-heading report-organic-heading">
      <span className="report-section-number">03</span>
      <div><h2 id={titleId}>Website results</h2><p>Traditional unpaid website listings captured for “{scan.keyword}”.</p></div>
      {!loading && refresh}
    </header>

    {loading ? <div className="report-organic-state" role="status" aria-live="polite">
      <Globe2 size={24} aria-hidden /><h3>Reading saved website results</h3>
      <p>{progress ? `${progress.loaded} of ${progress.total} completed points loaded.` : 'Preparing the recorded search evidence for this scan.'}</p>
    </div> : error ? <div className="report-organic-state report-organic-error" role="alert">
      <h3>Website results could not be loaded</h3><p>{error}</p>
      <p className="report-organic-muted">No partial rankings or totals are shown.</p>
      <button type="button" className="report-button" onClick={() => setReload((value) => value + 1)}><RefreshCw size={13} aria-hidden />Try again</button>
    </div> : report && totals ? <>
      <div className="report-organic-identity">
        <Globe2 size={21} aria-hidden />
        <div><span>Tracked website</span><strong>{report.domain || 'No domain saved'}</strong>
          <p>{report.domainSource === 'scan' ? 'Website saved on this scan.' : report.domainSource === 'account' ? 'Website from another recorded scan for this business.' : 'Captured websites are listed below. A saved domain is needed to identify your website’s position.'}</p>
        </div>
        <span className="report-organic-scope">This scan · {report.totalPoints} completed points</span>
      </div>

      <div className="report-organic-metrics" aria-label="Captured website visibility">
        <article><h3>Capture coverage</h3><strong>{totals.captured}<small> / {totals.total}</small></strong><p>Points with readable website results</p></article>
        <article><h3>Tracked website found</h3><strong>{totals.assessed ? totals.found : '—'}{totals.assessed > 0 && <small> / {totals.assessed}</small>}</strong><p>{report.domain ? 'Captured points assessed for this domain' : 'A website domain has not been set'}</p></article>
        <article><h3>Best captured position</h3><strong>{totals.best === null ? '—' : `#${totals.best}`}</strong><p>Among captured unpaid website results</p></article>
        <article><h3>Avg. captured position</h3><strong>{totals.average === null ? '—' : `#${totals.average.toFixed(1)}`}</strong><p>{totals.found ? `Across ${totals.found} points where found` : 'Calculated only where the website was found'}</p></article>
      </div>

      <div className="report-organic-definition" role="note">
        <b>What the position means.</b> A captured organic position is the website’s order among unpaid web results present in the saved search page. It does not establish a complete top-N search ranking. Ads, map-pack listings and AI Overview citations are separate observations.
      </div>
      {(totals.notCaptured > 0 || totals.unreadable > 0 || totals.unsupported > 0) && <div className="report-organic-availability">
        <span><b>{totals.notCaptured}</b> not saved</span><span><b>{totals.unreadable}</b> unreadable</span><span><b>{totals.unsupported}</b> not supported</span>
        <p>These points have unknown website positions and are excluded from the found-rate and average. Older captures may not have retained website-result evidence.</p>
      </div>}

      {report.pins.length ? <div className="report-organic-ledger">
        <div className="report-organic-ledger-heading"><h3>Website evidence by point</h3><p>Expand a point to inspect the captured listings, or open its full evidence.</p></div>
        <div className="report-organic-scroll" tabIndex={0} role="region" aria-label="Captured website results by point">
          <table className="report-organic-table">
            <thead><tr><th scope="col">Point / area</th><th scope="col">Captured organic position</th><th scope="col">Capture depth</th><th scope="col">Capture status</th><th scope="col">Evidence</th></tr></thead>
            <tbody>{report.pins.map((point) => {
              const open = expanded === point.id;
              const rowId = `${rowsId}-${point.id}`;
              const when = capturedAt(point.at);
              return <Fragment key={point.id}>
                <tr>
                  <th scope="row"><button type="button" className="report-organic-point" onClick={() => onOpenPoint(point.id)} title="Open this point’s evidence">{pointLabel(point)}</button><small>{point.area || 'Area not recorded'}</small>{when && <small className="report-organic-time">{when}</small>}</th>
                  <td><span className={'report-organic-position' + (point.organic.state === 'captured' && point.target.status === 'found' ? ' is-found' : '')}>{organicPositionLabel(point)}</span></td>
                  <td>{point.organic.state === 'captured' ? <><b>{point.organic.depth}</b><small>website results</small></> : '—'}</td>
                  <td><span className={'report-organic-badge state-' + point.organic.state} title={stateDetail[point.organic.state]}>{stateLabel[point.organic.state]}</span></td>
                  <td><div className="report-organic-actions">
                    {point.organic.state === 'captured' && point.organic.results.length > 0 && <button type="button" onClick={() => setExpanded(open ? null : point.id)} aria-expanded={open} aria-controls={rowId}>{open ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}{open ? 'Hide listings' : 'View listings'}</button>}
                    <button type="button" onClick={() => onOpenPoint(point.id)}><FileText size={13} aria-hidden />Full evidence</button>
                  </div></td>
                </tr>
                {open && <tr className="report-organic-expanded" id={rowId}><td colSpan={5}>
                  <div className="report-organic-results-head"><b>{pointLabel(point)} · captured website listings</b><span>Ordered within this saved capture</span></div>
                  <ol className="report-organic-results">{point.organic.results.map((result, index) => <li key={`${result.position}-${index}`} className={organicDomainMatches(result.domain, report.domain) ? 'is-tracked' : undefined}>
                    <span className="report-organic-result-position" aria-label={`Captured position ${result.position}`}>#{result.position}</span>
                    <div><span className="report-organic-result-domain">{result.domain}{organicDomainMatches(result.domain, report.domain) && <b>Tracked website</b>}</span><p>{result.title || 'Title not recorded'}</p>{result.url && <small>{result.url}</small>}</div>
                  </li>)}</ol>
                  <p className="report-organic-results-note">Shown exactly as recorded. Display URLs may be shortened; they are not inferred landing-page links. Results below this capture are unknown.</p>
                </td></tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div>
      </div> : <div className="report-organic-state"><Globe2 size={24} aria-hidden /><h3>No completed points yet</h3><p>Saved website results can be reviewed as this scan’s points complete.</p></div>}
    </> : null}
  </section>;
}
