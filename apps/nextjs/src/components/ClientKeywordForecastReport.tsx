'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type {
  ClientKeywordCompetitor, ClientKeywordForecastReport as ForecastReport,
} from '@stakeout/core/clientKeywordForecast';
import type { ForecastSeriesMetric, GridForecastSeriesResponse } from '@stakeout/core/gridForecastSeries';
import { GridForecastRangeNotes } from './GridForecastFan';
import { ClientKeywordTrajectory } from './ClientKeywordTrajectory';
import {monotonePath, splitMeasuredSegments} from './forecastChartGeometry';
import {HistoricalMarketSnapshot} from './HistoricalMarketSnapshot';
import {MarketForecastValidation} from './MarketForecastValidation';
import { ReceiptLineageDrawer, type ReceiptLineageTarget } from './ReceiptLineageDrawer';
import {
  forecastDate, forecastMetricLabel, forecastNetwork, forecastNumber, forecastRangeLabel, forecastSurface,
  useClientKeywordForecast, type ForecastScopeOption,
} from './ClientKeywordForecastSummary';
import './forecast-charts.css';
import './client-keyword-forecast.css';

type EvidencePoint = {
  id: string; rowIdx: number; colIdx: number; lat: number; lng: number;
  rank: number | null; aioTriggered: boolean | null; aiVisible: boolean | null;
  capturedAt: string | null; evidenceSha256: string | null; rawJsonUrl: string | null;
};
type Evidence = { scanId: string; points: EvidencePoint[] };
type CompetitorMetric = 'top3Share' | 'top10Share' | 'aiNamedShare';
const horizons = [7, 14, 21, 30] as const;
const metricColor = (metric: ForecastSeriesMetric) => metric === 'aio_visibility' ? '#a855f7' : '#DE2529';
const signed = (value: number | null | undefined, unit = ' pp') => value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(1)}${unit}`;
const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const scanTime = (value: string) => new Date(value).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }) + ' UTC';
const metricCopy: Record<ForecastSeriesMetric, string> = {
  top3_share: 'Share of measured local search locations where this client appears in the Top 3.',
  aio_visibility: 'Overall business visibility, including measured searches where no AI Overview appeared.',
  avg_rank: 'Average observed position where the client was found. Lower is better.',
};

function ChartValues({ series, children }: { series: GridForecastSeriesResponse; children?: ReactNode }) {
  const unit = series.meta.unit === 'rank' ? '' : '%';
  return <details className="ck-values">
    <summary>Exact values and forecast ranges</summary>
    {children}
    <div className="ck-table-scroll"><table><caption>Observed market snapshots and modeled future outlook</caption><thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Value</th><th scope="col">Outer range</th><th scope="col">Inner range</th></tr></thead><tbody>
      {series.historical.map(point => <tr key={point.date}><th scope="row">{forecastDate(point.date)}</th><td>Observed</td><td>{forecastNumber(point.actual, unit)}</td><td>—</td><td>—</td></tr>)}
      {series.forecast.filter(point => point.horizonDays > 0).map(point => <tr key={point.horizonDays}><th scope="row">{forecastDate(point.date)}</th><td>{point.horizonDays}d {point.rangeKind === 'scenario' ? 'scenario' : 'outlook'}</td><td>{forecastNumber(point.q50, unit)}</td><td>{point.q10 != null && point.q90 != null ? `${forecastNumber(point.q10, unit)}–${forecastNumber(point.q90, unit)}` : point.scenarioLower != null && point.scenarioUpper != null ? `${forecastNumber(point.scenarioLower, unit)}–${forecastNumber(point.scenarioUpper, unit)}` : '—'}</td><td>{point.q25 != null && point.q75 != null ? `${forecastNumber(point.q25, unit)}–${forecastNumber(point.q75, unit)}` : '—'}</td></tr>)}
    </tbody></table></div>
  </details>;
}

function MarketMetric({ report, metric, horizon, onHorizonChange }: { report: ForecastReport; metric: ForecastSeriesMetric; horizon: number; onHorizonChange:(h:number)=>void }) {
  const series = report.series[metric], trend = report.trends[metric], unit = metric === 'avg_rank' ? '' : '%';
  const point = series?.forecast.find(value => value.horizonDays === horizon), anchor = series?.forecast[0];
  const observed = series?.historical.at(-1), color = metricColor(metric);
  const change = point && anchor ? point.q50 - anchor.q50 : null;
  const latestSnapshot = report.snapshots.find(snapshot => snapshot.date === series?.meta.anchorDate) ?? report.snapshots.at(-1);
  return <section className="tf-panel ck-metric" style={{ '--tf-accent': color } as CSSProperties}>
    <div className="ck-section-heading"><div><div className="tf-eyebrow">{metric === 'aio_visibility' ? 'AI Overview outlook' : 'Local search outlook'}</div><h2>{forecastMetricLabel[metric]}</h2></div><span className="ck-status">{series ? forecastRangeLabel(series) : 'Not measured'}</span></div>
    <p className="ck-muted">{metricCopy[metric]}</p>
    {series ? <>
      <div className="ck-forecast-value"><strong>{forecastNumber(point?.q50, unit)}</strong><div><span>{horizon}-day modeled outlook</span><b>{signed(change, metric === 'avg_rank' ? ' positions' : ' pp')} from the market baseline</b></div></div>
      <div className="ck-observed-line"><span>Observed <strong>{forecastNumber(observed?.actual, unit)}</strong></span><span>Market baseline: {forecastDate(series.meta.anchorDate)}</span></div>
      <ClientKeywordTrajectory report={report} metric={metric} color={color} horizon={horizon} onHorizonChange={onHorizonChange} />
      <div className="ck-horizons">{horizons.map(days => <button type="button" key={days} className={days === horizon ? 'ck-current' : ''} aria-pressed={days===horizon} onClick={()=>onHorizonChange(days)}><span>{days} days</span><strong>{forecastNumber(series.forecast.find(value => value.horizonDays === days)?.q50, unit)}</strong></button>)}</div>
      <ChartValues series={series}>
        <div className="ck-metric-footnote"><span>{trend.snapshotCount} measured snapshot dates</span><span>{latestSnapshot?.metrics[metric].eligibleCells ?? 0} measured areas at the origin</span></div>
        <GridForecastRangeNotes series={series} />
        <p className="ck-muted">{trend.reason}</p>
      </ChartValues>
    </> : <div className="ck-empty"><strong>No eligible {metric === 'aio_visibility' ? 'AI visibility' : 'local ranking'} market series yet</strong><p>{trend.reason}</p><p>A market snapshot requires at least 3 measured locations for this metric on one date. Individual observations remain available in the evidence below.</p></div>}
  </section>;
}

const momentumTone=(n:number|null|undefined)=>n==null||n===0?'':n>0?'ck-rise':'ck-fall';
function CompetitorSpark({ competitor, metric, large = false, active = false }: { competitor: ClientKeywordCompetitor; metric: CompetitorMetric; large?: boolean; active?:boolean }) {
  const gradientId=useId();
  const history=competitor.history,width=large?700:130,height=large?200:38,pad=large?38:4;
  if(!history.length)return null;
  const start=Date.parse(history[0].date),end=Date.parse(history.at(-1)!.date);
  const bottom=height-pad,top=large?12:4;
  const x=(date:string)=>pad+(width-2*pad)*(Date.parse(date)-start)/Math.max(1,end-start);
  const y=(value:number)=>bottom-(bottom-top)*value/100;
  const points=history.map(point=>point[metric]===null?null:{x:x(point.date),y:y(point[metric]!)});
  const groups=splitMeasuredSegments(points);
  const change=metric==='top3Share'?competitor.top3Change:metric==='top10Share'?competitor.top10Change:competitor.aiNamedChange;
  const color=change!==null&&change>0?'#34d399':change!==null&&change<0?'#fb7185':metric==='aiNamedShare'?'#a855f7':'#94a3b8';
  const latest=points.at(-1);
  const mid=new Date(start+(end-start)/2).toISOString();
  return <svg viewBox={`0 0 ${width} ${height}`} className={large?'ck-competitor-chart':'ck-spark'} role="img" aria-label={`${competitor.name} observed ${metric==='aiNamedShare'?'named AI':metric==='top3Share'?'Top-3':'Top-10'} footprint history`}>
    <defs><linearGradient id={gradientId} x1="0" y1={top} x2="0" y2={bottom} gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor={color} stopOpacity={large?.22:.24}/><stop offset="100%" stopColor={color} stopOpacity="0"/></linearGradient></defs>
    {(large?[0,25,50,75,100]:[50]).map(value=><g key={value}><line x1={pad} x2={width-pad} y1={y(value)} y2={y(value)} className="tf-gridline"/>{large&&<text x={pad-6} y={y(value)+3} textAnchor="end" className="tf-axis">{value}%</text>}</g>)}
    {groups.map((segment,index)=>{const d=monotonePath(segment);return <g key={index}>{segment.length>1&&<path d={d+' L'+segment.at(-1)!.x+','+bottom+' L'+segment[0].x+','+bottom+' Z'} fill={'url(#'+gradientId+')'}/>}<path d={d} fill="none" stroke={color} strokeWidth={large?2.5:1.8} strokeLinecap="round" strokeLinejoin="round"/></g>})}
    {history.map((point,i)=>{const p=points[i];return p&&<circle key={point.date+':'+i} cx={p.x} cy={p.y} r={large?3.2:1.7} fill={color}><title>{forecastDate(point.date)} · {forecastNumber(point[metric])}</title></circle>})}
    {latest&&(active||large)&&<g><circle cx={latest.x} cy={latest.y} r={large?8:5} fill={color} opacity=".18"/><circle cx={latest.x} cy={latest.y} r={large?4.5:2.8} fill={color} stroke="#0b0f17" strokeWidth={large?1.5:1}/></g>}
    {large&&<><text x={pad} y={height-5} className="tf-axis">{forecastDate(history[0].date)}</text>{end>start&&<><text x={width/2} y={height-5} textAnchor="middle" className="tf-axis">{forecastDate(mid)}</text><text x={width-pad} y={height-5} textAnchor="end" className="tf-axis">{forecastDate(history.at(-1)!.date)}</text></>}</>}
  </svg>;
}

function MarketCompetitors({ report, onEvidence }: { report: ForecastReport; onEvidence: (scanId: string, pinId?: string) => void }) {
  const [metric, setMetric] = useState<CompetitorMetric>('top3Share'), [selectedKey, setSelectedKey] = useState(''), [showAll, setShowAll] = useState(false);
  const changeKey = metric === 'top3Share' ? 'top3Change' : metric === 'top10Share' ? 'top10Change' : 'aiNamedChange';
  const sharedKey = metric === 'top3Share' ? 'top3' : metric === 'top10Share' ? 'top10' : 'aiNamed';
  const rows = useMemo(() => [...report.competitors].sort((a, b) => (b[changeKey] ?? -Infinity) - (a[changeKey] ?? -Infinity) || (b[metric] ?? -Infinity) - (a[metric] ?? -Infinity) || a.name.localeCompare(b.name)), [report.competitors, changeKey, metric]);
  const selected = rows.find(row => row.key === selectedKey) ?? rows[0];
  const shown = showAll ? rows : rows.slice(0, 8);
  return <section className="tf-panel ck-competitors" data-metric={metric}>
    <div className="ck-section-heading"><div><div className="tf-eyebrow">Market movement</div><h2>Competitor momentum</h2></div><div className="ck-switch" aria-label="Competitor metric">{([['top3Share', 'Top 3'], ['top10Share', 'Top 10'], ['aiNamedShare', 'Named in AIO']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>{label}</button>)}</div></div>
    <p className="ck-muted">Footprints pool eligible market snapshots. Change compares shared areas at both endpoints. Different locations sampled within an area can still affect its observed share.</p>
    {!rows.length ? <div className="ck-empty"><strong>No comparable competitor evidence yet</strong><p>Captured local result lists and readable AI names will populate this view as they become available.</p></div> : <div className="ck-competitor-layout"><div>
      <div className="ck-competitor-labels"><span>#</span><span>Competitor / trend</span><span>Latest</span><span>Change</span></div>
      {shown.map((row,index) => <button type="button" key={row.key} className="ck-competitor-row" aria-pressed={selected?.key === row.key} onClick={() => setSelectedKey(row.key)}><span className="ck-leader-index" title="Position in momentum-sorted list">{String(index+1).padStart(2,'0')}</span><span className="ck-competitor-name"><strong>{row.name}</strong><CompetitorSpark competitor={row} metric={metric} active={selected?.key===row.key} /></span><span>{forecastNumber(row[metric])}</span><span><strong className={momentumTone(row[changeKey])}>{signed(row[changeKey])}</strong><small>{row.sharedCells[sharedKey]} shared areas</small></span></button>)}
      {rows.length > 8 && <button type="button" className="ck-competitor-more" onClick={() => {if(showAll&&!rows.slice(0,8).some(r=>r.key===selected?.key))setSelectedKey(rows[0]?.key??'');setShowAll(!showAll);}}>{showAll ? 'Show fewer competitors' : `Show all ${rows.length} competitors`}</button>}
    </div>{selected && <div className="ck-competitor-detail"><h3>{selected.name}</h3><div className="ck-competitor-headline"><strong>{forecastNumber(selected[metric])}</strong>{selected[changeKey]!==null&&<b className={'ck-momentum-pill '+momentumTone(selected[changeKey])} title="Change on matched geographic areas">{signed(selected[changeKey])}</b>}<span>market footprint · {forecastDate(selected.asOf)}</span></div><CompetitorSpark competitor={selected} metric={metric} large />
      <p className="ck-muted">{selected[changeKey] == null ? 'No matched-area comparison is available yet.' : `${signed(selected[changeKey])} across ${selected.sharedCells[sharedKey]} shared areas${selected.comparisonStartDate ? ` · ${forecastDate(selected.comparisonStartDate)} to ${forecastDate(selected.asOf)}` : ''}.`}</p>
      <dl className="ck-rank-stats"><div><dt>Average rank when found</dt><dd><strong>{selected.averageRank == null ? '—' : `#${selected.averageRank.toFixed(1)}`}</strong><small>Observed positions only · {forecastDate(selected.asOf)}</small></dd></div><div><dt>Matched-area rank movement</dt><dd><strong className={momentumTone(selected.rankMovement)}>{signed(selected.rankMovement, ' positions')}</strong><small>{selected.rankComparedCells} shared {selected.rankComparedCells === 1 ? 'area' : 'areas'} · positive means moving up</small></dd></div></dl>
      <details className="ck-values"><summary>Exact competitor history &amp; methodology</summary><p className="ck-muted">Rank movement compares observed positions on shared areas where this competitor was found at both endpoints. Unobserved ranks are excluded. Footprint changes use matched areas, while the chart shows each date’s measured footprint.</p><div className="ck-table-scroll"><table><thead><tr><th scope="col">Snapshot</th><th scope="col">Top 3</th><th scope="col">Top 10</th><th scope="col">Named AIO</th></tr></thead><tbody>{selected.history.map(point => <tr key={point.date}><th scope="row">{forecastDate(point.date)}</th><td>{forecastNumber(point.top3Share)}</td><td>{forecastNumber(point.top10Share)}</td><td>{forecastNumber(point.aiNamedShare)}</td></tr>)}</tbody></table></div></details>
      {selected.latestEvidence.length > 0 && <div className="ck-receipt-links"><span>Latest observed receipts</span>{selected.latestEvidence.slice(0, 6).map(point => { const source = report.sources.find(value => value.id === point.scanId); return <button key={`${point.scanId}:${point.pinId}`} type="button" aria-label={'Open observed receipt for row '+(point.rowIdx+1)+', column '+(point.colIdx+1)} onClick={() => onEvidence(point.scanId, point.pinId)}>{source && <small>{source.gridSize}×{source.gridSize} · {scanTime(source.completedAt)}</small>}<span className="ck-receipt-pin">R{point.rowIdx + 1} · C{point.colIdx + 1}<span aria-hidden="true">↗</span></span></button>; })}</div>}
    </div>}</div>}
  </section>;
}

export function ClientKeywordForecastReport({ initialScanId = '', initialWindowDays = 0 }: {
  initialScanId?: string; initialWindowDays?: number;
}) {
  const router = useRouter();
  const [scanId, setScanId] = useState(initialScanId), [windowDays, setWindowDays] = useState(initialWindowDays);
  const [horizon, setHorizon] = useState<number>(30), [refreshKey, setRefreshKey] = useState(0);
  const [options, setOptions] = useState<ForecastScopeOption[]>([]);
  const [sourceScanId, setSourceScanId] = useState(''), [requestedPin, setRequestedPin] = useState<string | undefined>();
  const [evidence, setEvidence] = useState<Evidence | null>(null), [evidenceError, setEvidenceError] = useState(''), [evidenceLoading, setEvidenceLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptLineageTarget | null>(null), [evidenceOpen, setEvidenceOpen] = useState(false);
  const evidenceSection = useRef<HTMLDetailsElement>(null);
  const { data, loading, error } = useClientKeywordForecast(scanId, 25, windowDays, refreshKey);
  const report = data?.report;
  useEffect(() => { setScanId(initialScanId); setWindowDays(initialWindowDays); }, [initialScanId, initialWindowDays]);
  useEffect(() => { if (data?.options) setOptions(data.options); }, [data?.options]);
  function changeScope(nextScan = scanId, nextWindow = windowDays) {
    setScanId(nextScan); setWindowDays(nextWindow);
    const query = new URLSearchParams({ scanId: nextScan, windowDays: String(nextWindow) });
    router.replace('/forecasts?' + query, { scroll: false });
  }
  useEffect(() => {
    if (!scanId && options.length) {
      const first = options[0].scanId;
      setScanId(first);
      router.replace('/forecasts?' + new URLSearchParams({ scanId: first, windowDays: String(windowDays) }), { scroll: false });
    }
  }, [scanId, options, windowDays, router]);
  useEffect(() => { setSourceScanId(''); setRequestedPin(undefined); setEvidence(null); setEvidenceError(''); setReceipt(null); }, [scanId, windowDays]);
  const current: ForecastScopeOption | undefined = options.find(option => option.scanId === scanId) ?? (report ? {
    scanId, clientKey: report.scope.clientKey, clientName: report.scope.clientName, keyword: report.scope.keyword,
    city: report.scope.market.city ?? '', stateCode: report.scope.market.stateCode ?? '', targetType: report.scope.targetType,
    network: report.scope.network, gridSize: report.sources.find(source => source.id === scanId)?.gridSize ?? report.pooling.gridSizes[0] ?? 0,
    completedAt: report.sources.find(source => source.id === scanId)?.completedAt ?? report.snapshots.at(-1)?.date ?? '',
  } : undefined);
  const selectableOptions = current && !options.some(option => option.scanId === current.scanId) ? [...options, current] : options;
  const clients = [...new Map(selectableOptions.map(option => [option.clientKey, { key: option.clientKey, name: option.clientName }])).values()];
  const selectedClient = report?.scope.clientKey ?? current?.clientKey ?? '';
  const clientOptions = selectableOptions.filter(option => option.clientKey === selectedClient);
  const keywords = [...new Map(clientOptions.map(option => [normalized(option.keyword), option.keyword])).entries()];
  const selectedKeyword = normalized(report?.scope.keyword ?? current?.keyword ?? '');
  const scopeSignature = `${scanId}:${windowDays}`;
  function openEvidence(source: string, pin?: string) {
    setSourceScanId(source); setRequestedPin(pin); setEvidenceOpen(true);
    const cachedPin = evidence?.scanId === source && pin ? evidence.points.find(point => point.id === pin) : undefined;
    if (cachedPin) openReceipt(cachedPin, source);
    requestAnimationFrame(() => {
      evidenceSection.current?.focus({ preventScroll: true });
      evidenceSection.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
  }
  function openReceipt(point: EvidencePoint, source: string) {
    setReceipt({ lineage: {
      scanId: source, gridPinId: point.id, evidenceSha256: point.evidenceSha256 ?? undefined,
      capturedAt: point.capturedAt ?? undefined, rawJsonUrl: point.rawJsonUrl ?? undefined,
    }, pin: { scanId: source, rowIdx: point.rowIdx, colIdx: point.colIdx, lat: point.lat, lng: point.lng } });
  }
  useEffect(() => {
    setEvidence(null); setEvidenceError(''); setReceipt(null);
    if (!sourceScanId || !report?.sources.some(source => source.id === sourceScanId)) { setEvidenceLoading(false); return; }
    let alive = true;
    const controller = new AbortController();
    setEvidenceLoading(true);
    const query = new URLSearchParams({ scanId, sourceScanId, windowDays: String(windowDays) });
    fetch('/api/forecast/client-keyword/evidence?' + query, { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('Receipt observations could not be loaded.');
      const next = await response.json() as Evidence;
      if (!alive) return;
      setEvidence(next);
      const pin = requestedPin ? next.points.find(point => point.id === requestedPin) : undefined;
      if (pin) openReceipt(pin, sourceScanId);
    }).catch(() => { if (alive) setEvidenceError('Receipt observations could not be loaded. Open the source scan to inspect its evidence.'); }).finally(() => { if (alive) setEvidenceLoading(false); });
    return () => { alive = false; controller.abort(); };
  }, [sourceScanId, requestedPin, scopeSignature, report]);
  const latest = report?.snapshots.at(-1), first = report?.snapshots[0];
  return <div className="ck-report">
    <header className="ck-report-header"><div><div className="ck-breadcrumb"><Link href="/scans">Clients & scans</Link><span>/</span><span>Forecast Intelligence Report</span></div><h1>Stakeout Search Forecast Intelligence Report</h1><p>One market trajectory, informed by every eligible grid.</p></div><button type="button" className="ck-button" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh report'}</button></header>
    <section className="ck-controls" aria-label="Forecast scope">
      <label>Client<select value={selectedClient} onChange={event => { const option = options.find(value => value.clientKey === event.target.value); if (option) changeScope(option.scanId); }}><option value="" disabled>{loading ? 'Loading clients…' : 'Choose a client'}</option>{clients.map(client => <option key={client.key} value={client.key}>{client.name}</option>)}</select></label>
      <label>Keyword<select value={selectedKeyword} onChange={event => { const option = clientOptions.find(value => normalized(value.keyword) === event.target.value); if (option) changeScope(option.scanId); }}><option value="" disabled>Choose a keyword</option>{keywords.map(([key, keyword]) => <option key={key} value={key}>{keyword}</option>)}</select></label>
      <label>History window<select value={windowDays} onChange={event => changeScope(scanId, Number(event.target.value))}>{[0, 90, 180, 365].map(value => <option key={value} value={value}>{value === 0 ? 'All available history' : `${value} days`}</option>)}</select></label>
    </section>
    {error && <div role="alert" className="ck-notice ck-error">{error}</div>}
    {loading && <div className="ck-loading" role="status">Pooling completed scans and their market observations…</div>}
    {!loading && !report && !error && <div className="ck-empty"><strong>{data?.reason || (options.length ? 'Choose a client and keyword to open the forecast.' : 'Your first forecast starts with a completed scan.')}</strong><p>All eligible completed scans contribute to the same client and keyword, regardless of grid, network or location.</p><Link className="ck-link" href="/scans">Open your scans →</Link></div>}
    {report && <>
      <section className="ck-scope-card"><div><div className="tf-eyebrow">Full client + keyword service area</div><h2>{report.scope.clientName}</h2><p className="ck-keyword">“{report.scope.keyword}”</p><div className="ck-scope-tags">{report.pooling.surfaces.map(surface => <span key={surface}>{forecastSurface(surface)}</span>)}<span>Networks pooled</span>{report.pooling.gridSizes.map(size => <span key={size}>{size}×{size} included</span>)}</div></div><div className="ck-scope-date"><span>Capture history</span><strong>{first ? forecastDate(first.date) : '—'}<br />to {latest ? forecastDate(latest.date) : '—'}</strong><span>Daily snapshots · UTC</span></div></section>
      {data?.notices?.map((notice, index) => <p key={index} className="ck-notice">{notice}</p>)}
      {latest?.sparseUpdate && <p className="ck-notice">The latest capture on {forecastDate(latest.date)} covers {latest.distinctLocationCount} {latest.distinctLocationCount === 1 ? 'location' : 'locations'}. This limited follow-up remains in the evidence. {Object.values(report.series).some(Boolean) ? 'Forecasts retain their last eligible market baseline, dated on each chart.' : 'A market forecast needs at least 3 measured locations on one snapshot date.'}</p>}
      <div className="ck-pooling-stats"><div><strong>{report.pooling.scanCount.toLocaleString()}</strong><span>pooled scans</span></div><div><strong>{report.pooling.pinCaptureCount.toLocaleString()}</strong><span>pin observations</span></div><div><strong>{report.pooling.distinctLocationCount.toLocaleString()}</strong><span>distinct locations</span></div><div><strong>{report.pooling.snapshotCount.toLocaleString()}</strong><span>capture dates</span></div></div>
      <div className="ck-outlook-heading"><div><h2>Historical actuals + forward outlook</h2><p>Observed shares are balanced across sampled areas. The forecast estimates movement within repeatedly measured areas.</p></div><div className="ck-switch" aria-label="Report forecast horizon">{horizons.map(days => <button key={days} type="button" aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{days}d</button>)}</div></div>
      <div className="ck-chart-grid"><MarketMetric key={`top3:${scopeSignature}`} report={report} metric="top3_share" horizon={horizon} onHorizonChange={setHorizon} /><MarketMetric key={`aio:${scopeSignature}`} report={report} metric="aio_visibility" horizon={horizon} onHorizonChange={setHorizon} /></div>
      {report.series.avg_rank && <details className="ck-extra-metric"><summary>Average rank outlook · conditional on being found</summary><MarketMetric report={report} metric="avg_rank" horizon={horizon} onHorizonChange={setHorizon} /></details>}
      {report.validation&&<MarketForecastValidation key={`validation:${scopeSignature}`} report={report} horizon={horizon} onHorizonChange={setHorizon}/>}
      {report.historicalMarket&&<HistoricalMarketSnapshot key={`historical:${scopeSignature}`} data={report.historicalMarket} client={report.scope.clientName} keyword={report.scope.keyword}/>}
      <MarketCompetitors key={`competitors:${scopeSignature}`} report={report} onEvidence={openEvidence} />
      <section className="tf-panel ck-coverage"><div className="ck-section-heading"><div><div className="tf-eyebrow">Coverage & comparability</div><h2>What went into each market snapshot</h2></div><span className="ck-status">{report.scope.market.cellSizeKm} km spatial areas</span></div><p className="ck-muted">Multiple grids captured on the same UTC date form one snapshot. Repeated locations and dense coverage are balanced before calculating the market share. Added or missing areas are shown explicitly. Dates with fewer than 3 distinct measured locations remain evidence only.</p>
        <div className="ck-table-scroll"><table><thead><tr><th scope="col">Snapshot</th><th scope="col">Forecast use</th><th scope="col">Scans</th><th scope="col">Captures</th><th scope="col">Locations</th><th scope="col">Areas</th><th scope="col">Coverage vs. previous</th><th scope="col">Top 3</th><th scope="col">AI visibility</th><th scope="col">Evidence</th></tr></thead><tbody>{[...report.snapshots].reverse().map(snapshot => <tr key={snapshot.day}><th scope="row">{forecastDate(snapshot.date)}</th><td>{snapshot.sparseUpdate ? <span className="ck-coverage-change">Limited follow-up</span> : snapshot.marketSnapshotEligible ? 'Market snapshot' : 'Evidence only'}</td><td>{snapshot.scanCount}</td><td>{snapshot.pinCaptureCount}</td><td>{snapshot.distinctLocationCount}</td><td>{snapshot.occupiedCellCount}</td><td>{snapshot === first ? 'First snapshot' : snapshot.coverageChanged ? <span className="ck-coverage-change">+{snapshot.addedCells} added · {snapshot.lostCells} absent</span> : 'Same areas'}</td><td>{forecastNumber(snapshot.metrics.top3_share.value)}</td><td>{forecastNumber(snapshot.metrics.aio_visibility.value)}</td><td><button type="button" className="ck-text-button" onClick={() => openEvidence(snapshot.scanIds.at(-1)!)}>View scans →</button></td></tr>)}</tbody></table></div>
      </section>
      <details ref={evidenceSection} tabIndex={-1} className="tf-panel ck-evidence" open={evidenceOpen} onToggle={event => setEvidenceOpen(event.currentTarget.open)}><summary>Source scans & pin receipts <span>{report.sources.length} scans</span></summary><p className="ck-muted">Inspect the original grid and its captured evidence. Pins explain the market series; the forecast remains at the client and keyword level.</p>
        <div className="ck-evidence-layout"><div className="ck-source-list" aria-label="Source scans">{[...report.sources].reverse().map(source => <button key={source.id} type="button" aria-pressed={sourceScanId === source.id} onClick={() => { setSourceScanId(source.id); setRequestedPin(undefined); }}><strong>{forecastDate(source.completedAt)} <span>{source.gridSize}×{source.gridSize}</span></strong><small>{scanTime(source.completedAt)} · {source.pooledPins}/{source.totalPins} pins · {forecastSurface(source.targetType)} · {forecastNetwork(source.network)}</small><small>Top 3 {forecastNumber(source.metrics.top3_share.value)} · AI {forecastNumber(source.metrics.aio_visibility.value)}</small></button>)}</div>
          <div className="ck-evidence-points">{!sourceScanId ? <p className="ck-muted">Choose a source scan to inspect its observations.</p> : <><div className="ck-section-heading"><h3>Observed pins</h3><Link className="ck-link" href={'/scans/' + sourceScanId + '?tab=evidence'}>Open source report →</Link></div>{evidenceLoading && <p role="status" className="ck-muted">Loading pin observations…</p>}{evidenceError && <p role="alert" className="ck-notice ck-error">{evidenceError}</p>}{evidence?.scanId === sourceScanId && <div className="ck-pin-list">{evidence.points.map(point => <button key={point.id} type="button" onClick={() => openReceipt(point, sourceScanId)}><strong>R{point.rowIdx + 1} · C{point.colIdx + 1}</strong><span>Local {point.rank == null ? '—' : point.rank > 20 ? '20+' : `#${point.rank}`}</span><span>AI {point.aiVisible == null ? 'unmeasured' : point.aiVisible ? 'visible' : point.aioTriggered ? 'not visible' : 'not triggered'}</span><small>Inspect receipt →</small></button>)}</div>}</>}</div>
        </div>
      </details>
      <details className="tf-panel ck-methodology"><summary>How this report pools scans and forecasts movement</summary><ol>{report.methodology.map((line, index) => <li key={index}>{line}</li>)}</ol><p>Different grid sizes add coverage. Market snapshots need at least 3 measured locations for the selected metric on a date. Smaller follow-ups remain in the source evidence. Separate eligible snapshot dates provide evidence of change over time. A sensitivity scenario shows an assumed range of future movement; it is not a calibrated probability interval.</p></details>
    </>}
    <ReceiptLineageDrawer target={receipt} onClose={() => setReceipt(null)} onJumpToEvidence={target => { if (target.lineage.scanId) router.push('/scans/' + target.lineage.scanId + '?' + new URLSearchParams({ tab: 'evidence', ...(target.lineage.gridPinId ? { pin: target.lineage.gridPinId } : {}) })); }} />
  </div>;
}
