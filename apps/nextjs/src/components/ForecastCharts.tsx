'use client';

import React, { useEffect, useMemo, useState } from 'react';
import './forecast-charts.css';
import { AiForecastCharts } from './AiForecastCharts';
import { TemporalForecastCharts } from './TemporalForecastCharts';

export interface ConvergencePoint {
  date: string;
  forecast: number;
  actual: number;
  lower?: number;
  upper?: number;
  isOutlier?: boolean;
}

export interface ReceiptLineage {
  scanId?: string;
  gridPinId?: string;
  jsonFile?: string;
  deviceId?: string;
  carrier?: string;
  capturedAt?: string;
  rawJsonUrl?: string;
  sha256?: string;
  evidenceSha256?: string;
  videoUrl?: string;
}

export interface PinForecastRecord {
  id: string;
  scanId: string;
  keyword: string;
  targetBusiness: string;
  rowIdx: number;
  colIdx: number;
  lat: number;
  lng: number;
  horizonDays: number;
  asOfTimestamp: string;
  rankQ10: number | null;
  rankQ50: number | null;
  rankQ90: number | null;
  soLvQ10: number | null;
  soLvQ50: number | null;
  soLvQ90: number | null;
  aioProb: number | null;
  oneBoxProb: number | null;
  competitorBreakoutProb: number | null;
  topDrivers: string[] | null;
  baselineMethod: string | null;
  baselineRank: number | null;
  baselineSoLv: number | null;
  scanCountInPool: number;
  shrinkageWeight: number;
  priorSurfaceLabel: string | null;
  uncertaintyReason: string | null;
  receiptLineage: ReceiptLineage;
  observedRank?: number | null;
  observedAioTriggered?: boolean;
  observedAiPosition?: number | null;
}

export interface ForecastChartsResponse {
  points: ConvergencePoint[];
  pins: PinForecastRecord[];
  locked?: boolean;
  status?: 'ready' | 'pending' | 'no_local_results' | 'unsupported_surface' | 'incomplete_scan' | 'scan_in_progress';
  observed?: { completedPins: number; totalPins: number; solv: number | null; aioTriggerRate: number | null; aioCitationRate: number | null };
}

export interface SelectedPinCoord {
  rowIdx: number;
  colIdx: number;
}

export interface ForecastChartsProps {
  scanId: string;
  mode?: 'summary' | 'full';
  horizonDays?: 7 | 14 | 30;
  selectedPin?: SelectedPinCoord | null;
  onSelectPin?: (pin: SelectedPinCoord | null) => void;
  onHorizonChange?: (h:7|14|30)=>void;
  onOpenInference?: ()=>void;
  onInspectReceipt?: (lineage:ReceiptLineage)=>void;
  onInspectLineage?: (lineage: ReceiptLineage, pin: PinForecastRecord) => void;
}

function formatRankBand(q10: number | null, q50: number | null, q90: number | null): string {
  if (q10 == null && q90 == null && q50 == null) return 'Not found';
  const low = q10 ?? q50;
  const high = q90 ?? q50;
  if (low != null && high != null && low !== high) return `${low} – ${high}`;
  return `#${q50 ?? low ?? high}`;
}

function formatBaselineDelta(baselineRank: number | null, rankQ50: number | null): { label: string; improved: boolean } {
  if (baselineRank == null || rankQ50 == null) return { label: '— vs. unpooled baseline', improved: false };
  const delta = Math.round(baselineRank - rankQ50);
  if (delta > 0) return { label: `↑ +${delta} positions`, improved: true };
  if (delta < 0) return { label: `↓ ${delta} positions`, improved: false };
  return { label: '0 positions (flat)', improved: false };
}

export function ForecastCharts(props: ForecastChartsProps) {
  return <TemporalForecastCharts scanId={props.scanId} horizonDays={props.horizonDays} mode={props.mode} selectedPin={props.selectedPin} onSelectPin={props.onSelectPin} onHorizonChange={props.onHorizonChange} onOpenInference={props.onOpenInference} onInspectReceipt={props.onInspectReceipt} />;
}

function LocalForecastCharts({
  scanId,
  mode = 'full',
  horizonDays = 7,
  selectedPin,
  onSelectPin,
  onInspectLineage,
}: ForecastChartsProps) {
  const [data, setData] = useState<ForecastChartsResponse>({ points: [], pins: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let poll: ReturnType<typeof setTimeout> | undefined;
    let firstLoad = true;
    async function loadForecast() {
      if (cancelled) return;
      if (firstLoad) { setLoading(true); setData({ points: [], pins: [] }); }
      setError(null);
      try {
        const params = new URLSearchParams({ scanId, horizonDays: String(horizonDays) });
        const res = await fetch(`/api/forecast/charts?${params.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Forecast API error (${res.status})`);
        const json = (await res.json()) as ForecastChartsResponse;
        if (!cancelled) {
          setData({
            points: json.points ?? [],
            pins: json.pins ?? [],
            locked: json.locked ?? false,
            status: json.status,
            observed: json.observed,
          });
          if (json.status === 'pending' || json.status === 'scan_in_progress') poll = setTimeout(loadForecast, 15000);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load forecast data');
          poll = setTimeout(loadForecast, 30000);
        }
      } finally {
        firstLoad = false;
        if (!cancelled) setLoading(false);
      }
    }
    if (scanId) void loadForecast();
    return () => { cancelled = true; if (poll) clearTimeout(poll); };
  }, [scanId, horizonDays]);

  const activePinRecord = useMemo(() => {
    if (!data.pins.length) return null;
    if (selectedPin) {
      const match = data.pins.find(p => p.rowIdx === selectedPin.rowIdx && p.colIdx === selectedPin.colIdx);
      if (match) return match;
    }
    return data.pins[0];
  }, [data.pins, selectedPin]);

  if (loading) {
    return (
      <div className="fc-grid fc-grid--loading">
        <div className="fc-card fc-skeleton" />
        <div className="fc-card fc-skeleton" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="fc-card fc-card--error">
        <span className="fc-error-text">{error}</span>
      </div>
    );
  }

  if (!data.points.length) {
    const observed = data.observed;
    const title = data.status === 'no_local_results' ? 'Local ranking forecast not applicable'
      : data.status === 'unsupported_surface' ? 'Forecast not supported for this search surface'
      : data.status === 'incomplete_scan' ? 'Forecast unavailable for incomplete scan'
      : data.status === 'scan_in_progress' ? 'Scan in progress — forecast follows completion'
      : 'Forecast queued — awaiting computed history';
    const detail = data.status === 'no_local_results'
      ? 'No local pack, finder or single-business ranking results were recorded. AI Overview results remain available below.'
      : data.status === 'pending' || data.status === 'scan_in_progress' ? 'This panel checks for results automatically every 15 seconds.'
      : 'The local ranking model requires an eligible, fully completed scan.';
    const pct = (v: number | null | undefined) => v == null ? '—' : `${v.toFixed(1)}%`;
    return (
      <section className="fc-card">
        <h3 className="fc-card-title">{title}</h3>
        <p className="fc-card-subtitle">{detail}</p>
        {observed && <dl className="fc-metrics-list">
          <div className="fc-metric-row"><dt>Completed pins</dt><dd>{observed.completedPins} / {observed.totalPins}</dd></div>
          <div className="fc-metric-row"><dt>Observed local SoLV</dt><dd>{pct(observed.solv)}</dd></div>
          <div className="fc-metric-row"><dt>Observed AIO trigger rate</dt><dd>{pct(observed.aioTriggerRate)}</dd></div>
          <div className="fc-metric-row"><dt>Observed AIO citation rate</dt><dd>{pct(observed.aioCitationRate)}</dd></div>
        </dl>}
      </section>
    );
  }

  return (
    <div className={`fc-container fc-mode--${mode}`}>
      {data.status === 'pending' && <p className="fc-card-subtitle">Showing computed campaign history. This scan is still queued; results refresh automatically.</p>}
      {data.points.length === 1 && <p className="fc-card-subtitle">One computed scan available. More scans are needed to establish a trend.</p>}
      <div className="fc-charts-row">
        <CumulativeConvergenceCard points={data.points} />
        <PosteriorIntervalsCard points={data.points} />
      </div>

      {mode === 'full' && (
        <div className="fc-inspector-section">
          {data.pins.length > 0 && (
            <div className="fc-pin-strip" role="tablist" aria-label="Grid pins">
              {data.pins.map((pin) => {
                const isSelected = activePinRecord?.id === pin.id;
                return (
                  <button
                    key={pin.id}
                    type="button"
                    className={`fc-pin-chip ${isSelected ? 'is-active' : ''}`}
                    onClick={() => onSelectPin?.({ rowIdx: pin.rowIdx, colIdx: pin.colIdx })}
                  >
                    R{pin.rowIdx + 1} · C{pin.colIdx + 1}
                  </button>
                );
              })}
            </div>
          )}
          {activePinRecord && (
            <PointReceiptCard pin={activePinRecord} horizonDays={horizonDays} onInspectLineage={onInspectLineage} />
          )}
        </div>
      )}
    </div>
  );
}

function CumulativeConvergenceCard({ points }: { points: ConvergencePoint[] }) {
  const width = 520, height = 180;
  const pad = { top: 16, right: 16, bottom: 26, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { forecastPath, actualPath, xLabels } = useMemo(() => {
    if (!points.length) return { forecastPath: '', actualPath: '', xLabels: [] as { x: number; label: string }[] };
    const denom = Math.max(points.length - 1, 1);
    const toX = (idx: number) => points.length === 1 ? pad.left + plotW / 2 : pad.left + (idx / denom) * plotW;
    const toY = (val: number) => pad.top + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;
    const fPts = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.forecast).toFixed(1)}`);
    const aPts = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.actual).toFixed(1)}`);
    const step = Math.max(1, Math.floor(points.length / 6));
    const labels = points.map((p, i) => ({ x: toX(i), label: p.date.slice(5) })).filter((_, i) => i % step === 0 || i === points.length - 1);
    return { forecastPath: fPts.join(' '), actualPath: aPts.join(' '), xLabels: labels };
  }, [points]);

  return (
    <section className="fc-card">
      <header className="fc-card-header">
        <div>
          <h3 className="fc-card-title">Cumulative Convergence</h3>
          <p className="fc-card-subtitle">Forecast vs. Actual Convergence to Local Top 3</p>
        </div>
      </header>
      <div className="fc-svg-wrap">
        <svg viewBox={`0 0 ${width} ${height}`} className="fc-svg">
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = pad.top + plotH - (tick / 100) * plotH;
            return (
              <g key={tick}>
                <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} className="fc-gridline" />
                <text x={pad.left - 8} y={y + 3} textAnchor="end" className="fc-axis-label">{tick}%</text>
              </g>
            );
          })}
          {forecastPath && <path d={forecastPath} className="fc-line-forecast" fill="none" />}
          {actualPath && <path d={actualPath} className="fc-line-actual" fill="none" />}
          {points.length === 1 && <>
            <circle cx={pad.left + plotW / 2} cy={pad.top + plotH * (1 - Math.max(0, Math.min(100, points[0].forecast)) / 100)} r={4} className="fc-line-forecast" />
            <circle cx={pad.left + plotW / 2} cy={pad.top + plotH * (1 - Math.max(0, Math.min(100, points[0].actual)) / 100)} r={4} className="fc-line-actual" />
          </>}
          {xLabels.map((lbl, idx) => (
            <text key={`${lbl.label}-${idx}`} x={lbl.x} y={height - 6} textAnchor="middle" className="fc-axis-label">{lbl.label}</text>
          ))}
        </svg>
        <div className="fc-legend">
          <span className="fc-legend-item"><i className="fc-swatch fc-swatch--dashed" /> Forecast</span>
          <span className="fc-legend-item"><i className="fc-swatch fc-swatch--solid-green" /> Actual</span>
        </div>
      </div>
    </section>
  );
}

function PosteriorIntervalsCard({ points }: { points: ConvergencePoint[] }) {
  const width = 520, height = 180;
  const pad = { top: 20, right: 16, bottom: 26, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { bars, intervalPolygon, outliers, xLabels } = useMemo(() => {
    if (!points.length) return { bars: [], intervalPolygon: '', outliers: [], xLabels: [] };
    const denom = Math.max(points.length - 1, 1);
    const slotW = plotW / Math.max(points.length, 1);
    const barW = Math.max(3, Math.min(12, slotW * 0.55));
    const toXCenter = (idx: number) => points.length === 1 ? pad.left + plotW / 2 : pad.left + (idx / denom) * plotW;
    const toY = (val: number) => pad.top + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;
    const barItems = points.map((p, i) => {
      const cx = toXCenter(i);
      const yTop = toY(p.actual);
      const yBase = toY(0);
      return { x: cx - barW / 2, y: yTop, w: barW, h: Math.max(1, yBase - yTop) };
    });
    const upperCoords = points.map((p, i) => `${toXCenter(i).toFixed(1)},${toY(p.upper ?? p.actual).toFixed(1)}`);
    const lowerCoords = [...points].reverse().map((p, revIdx) => {
      const i = points.length - 1 - revIdx;
      return `${toXCenter(i).toFixed(1)},${toY(p.lower ?? p.actual).toFixed(1)}`;
    });
    const poly = points.length > 1 && points.every(p => p.lower != null && p.upper != null) ? `${upperCoords.join(' ')} ${lowerCoords.join(' ')}` : '';
    const outlierDots = points.filter(p => p.isOutlier).map(p => {
      const origIdx = points.findIndex(item => item.date === p.date);
      return { cx: toXCenter(Math.max(0, origIdx)), cy: toY(p.actual), label: `Observed` };
    });
    const step = Math.max(1, Math.floor(points.length / 5));
    const labels = points.map((p, i) => ({ x: toXCenter(i), label: p.date.slice(5) })).filter((_, i) => i % step === 0 || i === points.length - 1);
    return { bars: barItems, intervalPolygon: poly, outliers: outlierDots, xLabels: labels };
  }, [points]);

  return (
    <section className="fc-card">
      <header className="fc-card-header">
        <div>
          <h3 className="fc-card-title">Posterior Predictive Intervals</h3>
          <p className="fc-card-subtitle">Distribution of local top 3 outcomes</p>
        </div>
      </header>
      <div className="fc-svg-wrap">
        <svg viewBox={`0 0 ${width} ${height}`} className="fc-svg">
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = pad.top + plotH - (tick / 100) * plotH;
            return (
              <g key={tick}>
                <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} className="fc-gridline" />
                <text x={pad.left - 8} y={y + 3} textAnchor="end" className="fc-axis-label">{tick}%</text>
              </g>
            );
          })}
          {intervalPolygon && <polygon points={intervalPolygon} className="fc-pi-cone" />}
          {bars.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={1.5} className="fc-obs-bar" />)}
          {outliers.map((dot, i) => (
            <circle key={i} cx={dot.cx} cy={dot.cy} r={4.5} className="fc-outlier-dot" />
          ))}
          {xLabels.map((lbl, idx) => (
            <text key={`${lbl.label}-${idx}`} x={lbl.x} y={height - 6} textAnchor="middle" className="fc-axis-label">{lbl.label}</text>
          ))}
        </svg>
        <div className="fc-legend">
          <span className="fc-legend-item"><i className="fc-swatch fc-swatch--bar" /> Observed</span>
          <span className="fc-legend-item"><i className="fc-swatch fc-swatch--cone" /> Q10–Q90 model band</span>
        </div>
      </div>
    </section>
  );
}

function PointReceiptCard({
  pin,
  horizonDays,
  onInspectLineage,
}: {
  pin: PinForecastRecord;
  horizonDays: number;
  onInspectLineage?: (lineage: ReceiptLineage, pin: PinForecastRecord) => void;
}) {
  const pooledPct = Math.round((pin.shrinkageWeight ?? 0.5) * 100);
  const rankBandText = formatRankBand(pin.rankQ10, pin.rankQ50, pin.rankQ90);
  const delta = formatBaselineDelta(pin.baselineRank, pin.rankQ50);
  const solVText = pin.soLvQ50 != null ? `${Math.round(pin.soLvQ50)}%` : '—';
  const breakoutText = pin.competitorBreakoutProb != null ? `${Math.round(pin.competitorBreakoutProb * 100)}%` : '—';

  return (
    <section className="fc-card fc-receipt-card">
      <header className="fc-receipt-header">
        <div>
          <h3 className="fc-card-title">Point Receipt</h3>
          <p className="fc-card-subtitle">R{pin.rowIdx + 1} · C{pin.colIdx + 1}</p>
        </div>
      </header>
      <div className="fc-forecast-block">
        <div className="fc-forecast-top">
          <h4 className="fc-forecast-heading">{horizonDays}-Day Forecast (Shrinkage)</h4>
          <span className="fc-shrinkage-pill">
            {pin.scanCountInPool ?? 1} scans · {pooledPct}% pooled toward {pin.priorSurfaceLabel ?? 'prior'}
          </span>
        </div>
        <dl className="fc-metrics-list">
          <div className="fc-metric-row"><dt>Expected rank band</dt><dd className="fc-mono">{rankBandText}</dd></div>
          <div className="fc-metric-row"><dt>Expected SoLV</dt><dd className="fc-mono">{solVText}</dd></div>
          <div className="fc-metric-row"><dt>Breakout risk</dt><dd className="fc-mono is-alert">{breakoutText}</dd></div>
          <div className="fc-metric-row"><dt>vs. baseline</dt><dd className={`fc-mono ${delta.improved ? 'is-positive' : ''}`}>{delta.label}</dd></div>
        </dl>
      </div>
      {pin.topDrivers && pin.topDrivers.length > 0 && (
        <div className="fc-drivers-row">
          <span className="fc-drivers-label">Top drivers</span>
          <div className="fc-driver-pills">
            {pin.topDrivers.map((driver) => <span key={driver} className="fc-driver-pill">{driver}</span>)}
          </div>
        </div>
      )}
      <footer className="fc-lineage-footer">
        <button type="button" className="fc-lineage-link" onClick={() => onInspectLineage?.(pin.receiptLineage, pin)}>
          View receipt lineage →
        </button>
      </footer>
    </section>
  );
}
