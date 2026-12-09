// apps/nextjs/src/components/ForecastCharts.tsx
'use client';

import { useEffect, useState } from 'react';
import './forecast-charts.css';

type ChartPoint = {
  date: string;
  forecast: number;
  actual: number;
  lower?: number;
  upper?: number;
  isOutlier?: boolean;
};

type PinForecast = {
  rowIdx: number;
  colIdx: number;
  soLvQ50?: number | null;
  rankQ50?: number | null;
  shrinkageWeight?: number | null;
  scanCountInPool?: number | null;
  priorSurfaceLabel?: string | null;
  topDrivers?: string[] | null;
  uncertaintyReason?: string | null;
  receiptLineage?: any;
};

export function ForecastCharts({
  scanId,
  mode = 'summary',
  selectedPin = null,
}: {
  scanId: string;
  mode?: 'summary' | 'full';
  selectedPin?: { rowIdx: number; colIdx: number } | null;
}) {
  const [points, setPoints] = useState<ChartPoint[]>([]);
  const [pins, setPins] = useState<PinForecast[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/forecast/charts?scanId=${scanId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          setPoints(data.points ?? []);
          setPins(data.pins ?? []);
        }
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [scanId]);

  if (loading) return <div className="report-forecast-charts-loading">Loading inference…</div>;

  const selected = selectedPin
    ? pins.find((p) => p.rowIdx === selectedPin.rowIdx && p.colIdx === selectedPin.colIdx)
    : null;

  const coldStart = points.length < 2;

  return (
    <div className="report-forecast-charts">
      {coldStart ? (
        <div className="report-forecast-chart-placeholder">
          {points.length === 0
            ? 'Need at least 2 scans'
            : `1 scan · ~${Math.round((points[0]?.forecast ? 0.9 : 0.9) * 100)}% pooled toward prior`}
        </div>
      ) : (
        <>
          <div className="report-forecast-chart">
            <h3>Cumulative Convergence</h3>
            <p className="report-forecast-chart-sub">Forecast vs. Actual</p>
            <CumulativeChart points={points} />
          </div>
          <div className="report-forecast-chart">
            <h3>Posterior Predictive Intervals</h3>
            <p className="report-forecast-chart-sub">Weekly SoLV distribution</p>
            <IntervalsChart points={points} />
          </div>
        </>
      )}

      {mode === 'full' && selected && (
        <div className="report-point-receipt-forecast">
          <div className="shrinkage-badge">
            {selected.scanCountInPool ?? 1} scans · {Math.round((selected.shrinkageWeight ?? 0.5) * 100)}% pooled toward {selected.priorSurfaceLabel ?? 'prior'}
          </div>
          <div>Expected SoLV: {((selected.soLvQ50 ?? 0) * 100).toFixed(0)}%</div>
          <div>Expected rank: {selected.rankQ50 ?? '—'}</div>
          {selected.uncertaintyReason && <div className="uncertainty">{selected.uncertaintyReason}</div>}
          {selected.receiptLineage && (
            <button type="button" className="receipt-link">View receipt lineage →</button>
          )}
        </div>
      )}
    </div>
  );
}

function CumulativeChart({ points }: { points: ChartPoint[] }) {
  if (points.length < 2) return null;
  const w = 320, h = 140, pad = 24;
  const max = Math.max(...points.flatMap(p => [p.forecast, p.actual]), 1);
  const x = (i: number) => pad + (i / (points.length - 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - (v / max) * (h - pad * 2);
  const forecastPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.forecast)}`).join(' ');
  const actualPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.actual)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="report-forecast-svg">
      <path d={forecastPath} fill="none" stroke="#60a5fa" strokeWidth="2" strokeDasharray="4 3" />
      <path d={actualPath} fill="none" stroke="#34d399" strokeWidth="2" />
    </svg>
  );
}

function IntervalsChart({ points }: { points: ChartPoint[] }) {
  if (!points.length) return null;
  const w = 320, h = 140, pad = 24;
  const max = Math.max(...points.map(p => p.upper ?? p.actual), 1);
  const barW = (w - pad * 2) / points.length;
  const y = (v: number) => h - pad - (v / max) * (h - pad * 2);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="report-forecast-svg">
      {points.map((p, i) => {
        const cx = pad + i * barW + barW / 2;
        const barH = ((p.actual ?? 0) / max) * (h - pad * 2);
        return (
          <g key={i}>
            {p.lower != null && p.upper != null && (
              <rect x={cx - 6} y={y(p.upper)} width={12} height={y(p.lower) - y(p.upper)} fill="rgba(148,163,184,0.25)" />
            )}
            <rect x={cx - 4} y={h - pad - barH} width={8} height={barH} fill={p.isOutlier ? '#f87171' : '#94a3b8'} rx="1" />
          </g>
        );
      })}
    </svg>
  );
}
