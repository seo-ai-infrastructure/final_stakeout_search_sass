'use client';

import {useId, useState, type CSSProperties} from 'react';
import type {ClientKeywordForecastReport as ForecastReport} from '@stakeout/core/clientKeywordForecast';
import type {ForecastSeriesMetric} from '@stakeout/core/gridForecastSeries';
import type {MarketRegime} from '@stakeout/core/marketRegimes';
import type {MarketValidationFold} from '@stakeout/core/marketValidation';
import {GridForecastFan} from './GridForecastFan';
import {forecastPlotLayout} from './forecastChartGeometry';
import {forecastDate} from './ClientKeywordForecastSummary';

const regimeAppearance = {
  expansion: {label: 'Expansion', color: '#14b8a6'},
  shock: {label: 'Shock', color: '#ef4444'},
  plateau: {label: 'Plateau', color: '#f59e0b'},
} as const;
const value = (n: number | null) => n === null ? '—' : n.toFixed(1) + '%';
const signed = (n: number | null) => n === null ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + ' pp';
const date = (time: number | string) => forecastDate(typeof time === 'number' ? new Date(time).toISOString() : time);
const count = (n: number, singular: string, plural = singular + 's') => n.toLocaleString() + ' ' + (n === 1 ? singular : plural);
const gridLabels = (sizes: number[]) => [...new Set(sizes)].sort((a, b) => a - b).map(size => `${size}×${size}`).join(' · ');
const support = (matched: number, total: number) => total > 0 ? (100 * matched / total).toFixed(0) + '%' : '—';

type Selection = {kind: 'fold'; origin: number; horizon: number} | {kind: 'regime'; id: string};
type Props = {report: ForecastReport; metric: ForecastSeriesMetric; color: string; horizon: number; onHorizonChange: (horizon: number) => void};

function FoldStrip({folds, selectedIndex, layout, onSelect, clipId}: {
  folds: MarketValidationFold[];
  selectedIndex: number;
  layout: ReturnType<typeof forecastPlotLayout>;
  onSelect: (index: number) => void;
  clipId: string;
}) {
  const visibleStart = Math.max(0, Math.min(selectedIndex - 1, folds.length - 4));
  const visible = folds.slice(visibleStart, visibleStart + 4);
  const rowHeight = 22, height = visible.length * rowHeight + 18;
  const {width, left, right, origin, x} = layout;
  return <svg className="ct-fold-svg" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Historical replay windows aligned with the chart above">
    <defs><clipPath id={clipId}><rect x={left} y="0" width={Math.max(0, origin - left)} height={height}/></clipPath></defs>
    <line x1={origin} x2={origin} y1="0" y2={height} stroke="#8290a4" strokeDasharray="3 4" opacity=".5"/>
    <text x={right} y="12" textAnchor="end" className="tf-axis">Future</text>
    {selectedIndex >= 0 && <line x1={x(folds[selectedIndex].outcome)} x2={x(folds[selectedIndex].outcome)} y1="0" y2={height} className="ct-history-cursor" stroke="#e2e8f0" strokeDasharray="3 3" opacity=".65"/>}
    {visible.map((fold, row) => {
      const index = visibleStart + row, selected = index === selectedIndex, y = row * rowHeight + 17;
      const label = `Replay ${index + 1}. Train ${date(fold.trainingFrom)} to ${date(fold.origin)}; observed outcome ${date(fold.outcome)}. Matched-area actual ${value(fold.actual)}, modeled ${value(fold.prediction)}, residual ${signed(fold.residual)}.`;
      return <g key={fold.origin} className="ct-fold-choice" role="button" tabIndex={0} aria-label={label} aria-pressed={selected} onClick={() => onSelect(index)} onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); onSelect(index);}
      }}>
        <title>{label}</title>
        <rect className="ct-fold-hit" x="3" y={y - 10} width={Math.max(0, origin - 3)} height="20" rx="3" fill={selected ? '#5eead412' : 'transparent'} stroke={selected ? '#5eead455' : 'transparent'}/>
        <text x="9" y={y + 3} className="ct-fold-label" fill={selected ? '#d5fff6' : '#91a2b8'} fontSize="9">{String(index + 1).padStart(2, '0')}</text>
        <g clipPath={`url(#${clipId})`}>
          <rect x={x(fold.trainingFrom)} y={y - 4} width={Math.max(1.5, x(fold.origin) - x(fold.trainingFrom))} height="8" rx="2" fill={selected ? '#52677d' : '#334155'}/>
          <line x1={x(fold.origin)} x2={x(fold.outcome)} y1={y} y2={y} stroke={selected ? '#a1d5f9' : '#62849d'} strokeWidth="1.5" strokeDasharray="2 2"/>
          <line x1={x(fold.origin)} x2={x(fold.origin)} y1={y - 6} y2={y + 6} stroke="#94a3b8" strokeWidth="1.5"/>
          <line x1={x(fold.outcome)} x2={x(fold.outcome)} y1={y - 7} y2={y + 7} stroke={selected ? '#5eead4' : '#9db5c7'} strokeWidth={selected ? 2.5 : 1.5}/>
        </g>
      </g>;
    })}
  </svg>;
}

function FoldInspector({fold, index, report, metric}: {fold: MarketValidationFold; index: number; report: ForecastReport; metric: ForecastSeriesMetric}) {
  const trainingScans = new Set(report.snapshots.filter(snapshot => snapshot.metrics[metric].eligibleLocations >= 3 && Date.parse(snapshot.date) >= fold.trainingFrom && Date.parse(snapshot.date) <= fold.origin).flatMap(snapshot => snapshot.scanIds));
  const sizes = report.sources.filter(source => trainingScans.has(source.id) && source.metrics[metric].eligibleObservations > 0).map(source => source.gridSize);
  return <>
    <div className="ct-inspector-card">
      <span className="ct-inspector-tag">Replay {index + 1} · training history</span>
      <strong>{date(fold.trainingFrom)} → {date(fold.origin)}</strong>
      <span>{count(fold.trainingDates, 'snapshot date')} · {count(fold.trainingScans, 'scan')}</span>
      {sizes.length > 0 && <small>Included grids: {gridLabels(sizes)}</small>}
    </div>
    <div className="ct-inspector-card">
      <span className="ct-inspector-tag">Repeated area support</span>
      <strong>{count(fold.matchedCells, 'shared area')}</strong>
      <span>{fold.matchedCells}/{fold.originCells} at origin ({support(fold.matchedCells, fold.originCells)}) · {fold.matchedCells}/{fold.outcomeCells} at outcome ({support(fold.matchedCells, fold.outcomeCells)})</span>
      <small>{fold.sameFootprint ? 'Identical measured footprint' : 'Comparison uses the shared measured areas'}</small>
    </div>
    <div className="ct-inspector-card">
      <span className="ct-inspector-tag">Observed outcome · {date(fold.outcome)}</span>
      <strong className="ct-residual">{signed(fold.residual)}</strong>
      <span>Matched-area actual {value(fold.actual)} − modeled {value(fold.prediction)}</span>
      <small>{fold.method === 'persistence' ? 'Persistence replay' : 'Within-area trend replay'} · target {date(fold.target)}</small>
    </div>
  </>;
}

function RegimeInspector({regime, replay}: {regime: MarketRegime; replay?: MarketValidationFold}) {
  return <>
    <div className="ct-inspector-card">
      <span className="ct-inspector-tag" style={{color: regimeAppearance[regime.kind].color}}>{regimeAppearance[regime.kind].label} · observed period</span>
      <strong>{date(regime.startDate)} → {date(regime.endDate)}</strong>
      <span>{count(regime.snapshotDates.length, 'snapshot date')} · {count(regime.scanCount, 'scan')}</span>
      {regime.gridSizes.length > 0 && <small>Included grids: {gridLabels(regime.gridSizes)}</small>}
    </div>
    <div className="ct-inspector-card">
      <span className="ct-inspector-tag">Matched area support</span>
      <strong>{count(regime.matchedCells, 'shared area')}</strong>
      <span>{regime.matchedCells}/{regime.originCells} at start · {regime.matchedCells}/{regime.outcomeCells} at end</span>
      <small>{count(regime.addedCells, 'area')} added · {count(regime.lostCells, 'area')} absent</small>
    </div>
    <div className="ct-inspector-card">
      <span className="ct-inspector-tag">Observed matched change</span>
      <strong>{signed(regime.changePp)}</strong>
      <span>Matched-area actual {value(regime.observedStart)} → {value(regime.observedEnd)}</span>
      <small>{replay ? `Replay error: ${signed(replay.residual)} (actual − modeled)` : 'Replay error: not evaluated for this period'}</small>
    </div>
  </>;
}

export function ClientKeywordTrajectory({report, metric, color, horizon, onHorizonChange}: Props) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const foldClipId = useId(), scrubberId = useId();
  const series = report.series[metric];
  if (!series || !series.historical.length || !series.forecast.length) return null;
  if (metric === 'avg_rank') return <GridForecastFan series={series} color={color} activeHorizon={horizon} showDetails={false}/>;

  const anchor = Date.parse(series.forecast[0].date), start = Date.parse(series.historical[0].date);
  const layout = forecastPlotLayout(start, anchor, Date.parse(series.forecast.at(-1)!.date));
  const regimes = (report.regimes?.[metric] ?? []).filter(regime => Date.parse(regime.endDate) <= anchor && Date.parse(regime.endDate) > start);
  const validation = report.validation?.[metric]?.[horizon], folds = validation?.folds ?? [];
  const requestedRegime = selection?.kind === 'regime' ? regimes.find(regime => regime.id === selection.id) : undefined;
  const requestedFold = selection?.kind === 'fold' && selection.horizon === horizon ? folds.findIndex(fold => fold.origin === selection.origin) : -1;
  const index = requestedFold >= 0 ? requestedFold : folds.length - 1;
  const regime = requestedRegime ?? (!folds.length ? regimes.at(-1) : undefined);
  const fold = !regime && index >= 0 ? folds[index] : undefined;
  const selectFold = (selected: number) => {
    const next = folds[Math.max(0, Math.min(folds.length - 1, selected))];
    if (next) setSelection({kind: 'fold', origin: next.origin, horizon});
  };
  const selectRegime = (id: string) => setSelection({kind: 'regime', id});
  const available = [7, 14, 21, 30].filter(days => days !== horizon && (report.validation?.[metric]?.[days]?.folds.length ?? 0) > 0);
  const regimeReplay = regime ? folds.find(candidate => candidate.origin === Date.parse(regime.startDate) && candidate.outcome === Date.parse(regime.endDate) && candidate.matchedCells === regime.matchedCells) : undefined;
  const trend = report.trends[metric];
  const cursorDate = fold ? new Date(fold.outcome).toISOString() : regime?.endDate ?? null;

  return <div className="ck-trajectory">
    <div className="ck-trajectory-scroll"><div className="ck-trajectory-canvas">
      <GridForecastFan series={series} color={color} activeHorizon={horizon} showDetails={false}
        historicalBands={regimes.map(item => ({id: item.id, startDate: item.startDate, endDate: item.endDate, color: regimeAppearance[item.kind].color, label: `${regimeAppearance[item.kind].label}: ${date(item.startDate)} to ${date(item.endDate)}. ${item.note}`}))}
        selectedBandId={regime?.id ?? null} onSelectHistoricalBand={selectRegime} cursorDate={cursorDate}
        cursorLabel={fold ? `Selected replay outcome ${date(fold.outcome)}` : regime ? `Selected ${regimeAppearance[regime.kind].label.toLowerCase()} period ends ${date(regime.endDate)}` : undefined}/>
      {folds.length > 0 && <FoldStrip folds={folds} selectedIndex={fold ? index : -1} layout={layout} onSelect={selectFold} clipId={foldClipId}/>}
    </div></div>

    {regimes.length > 0 && <div className="ct-regime-controls" role="group" aria-label="Inspect observed market periods">
      <span className="ct-section-label">Observed periods</span>
      {regimes.map(item => <button key={item.id} type="button" className="ct-regime-chip" style={{'--ct-regime-color': regimeAppearance[item.kind].color} as CSSProperties} aria-pressed={regime?.id === item.id} onClick={() => selectRegime(item.id)} title={item.note}>
        <i aria-hidden="true"/>{regimeAppearance[item.kind].label}<span>{date(item.startDate)}–{date(item.endDate)}</span>
      </button>)}
    </div>}

    <div className="ct-fold-controls">
      <div><span className="ct-section-label">Historical replay · {horizon}d</span><small>{count(folds.length, 'matched window')} · training stops before its outcome</small></div>
      {folds.length > 0 && <div className="ct-fold-scrubber">
        <label htmlFor={scrubberId}>Replay {index + 1}/{folds.length}</label>
        <button type="button" aria-label="Select previous historical replay" disabled={index <= 0} onClick={() => selectFold(index - 1)}>‹</button>
        <input id={scrubberId} type="range" min="0" max={Math.max(0, folds.length - 1)} value={Math.max(0, index)} disabled={folds.length < 2} onChange={event => selectFold(Number(event.target.value))}/>
        <button type="button" aria-label="Select next historical replay" disabled={index >= folds.length - 1} onClick={() => selectFold(index + 1)}>›</button>
      </div>}
    </div>
    {!folds.length && <div className="ct-empty"><span>No qualifying {horizon}-day replay window yet.</span>{available.length > 0 ? available.map(days => <button key={days} type="button" onClick={() => onHorizonChange(days)}>View {days}d replays ({report.validation![metric]![days].folds.length})</button>) : <small>A later measured snapshot with sufficient shared area is needed to evaluate error.</small>}</div>}

    <div className="ct-inspector" aria-live="polite" aria-atomic="true">
      {fold ? <FoldInspector fold={fold} index={index} report={report} metric={metric}/> : regime ? <RegimeInspector regime={regime} replay={regimeReplay}/> : <>
        <div className="ct-inspector-card"><span className="ct-inspector-tag">Observed history</span><strong>{count(series.historical.length, 'snapshot date')}</strong><span>{date(series.historical[0].date)} → {date(series.meta.anchorDate)}</span></div>
        <div className="ct-inspector-card"><span className="ct-inspector-tag">Current trend support</span><strong>{count(trend.repeatedCells, 'repeated area')}</strong><span>{trend.repeatedCells}/{trend.latestCells} latest measured areas · {trend.supportPercent.toFixed(0)}% support</span></div>
        <div className="ct-inspector-card"><span className="ct-inspector-tag">Historical replay error</span><strong>Not evaluated</strong><span>No qualifying matched outcome for this horizon.</span></div>
      </>}
    </div>
    {regime && <p className="ct-selection-note">{regime.note} Matched-area values can differ from the full market curve. These labels describe observed movement; they do not identify its cause.</p>}
    {fold && <p className="ct-selection-note">Replay errors compare shared areas identified retrospectively and can differ from the full market curve. These are not forecasts issued on those dates.</p>}
  </div>;
}
