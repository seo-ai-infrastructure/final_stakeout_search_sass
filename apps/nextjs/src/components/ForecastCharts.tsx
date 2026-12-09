// apps/nextjs/src/components/ForecastCharts.tsx
// Top-of-report charts with scan-count honesty badges.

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

function badgeFor(n: number) {
  if (n < 2) return null;
  if (n < 10) return { text: `${n} scans · low scan count / pooled`, tone: 'amber' };
  if (n < 20) return { text: `${n} scans · 7-day forecast actionable`, tone: 'blue' };
  return { text: `${n} scans · intervals ready to share`, tone: 'green' };
}

function CumulativeChart({ points }: { points: ChartPoint[] }) {
  if (points.length < 2) return <div className="report-forecast-chart-placeholder">Need at least 2 scans</div>;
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
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.forecast)} r="2.5" fill="#60a5fa" />
          <circle cx={x(i)} cy={y(p.actual)} r="2.5" fill="#34d399" />
        </g>
      ))}
    </svg>
  );
}

function IntervalsChart({ points }: { points: ChartPoint[] }) {
  if (points.length < 2) return <div className="report-forecast-chart-placeholder">Need at least 2 scans</div>;
  const w = 320, h = 140, pad = 24;
  const max = Math.max(...points.map(p => p.upper ?? p.actual), 1);
  const barW = (w - pad * 2) / points.length;
  const y = (v: number) => h - pad - (v / max) * (h - pad * 2);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="report-forecast-svg">
      {points.map((p, i) => {
        const cx = pad + i * barW + barW / 2;
        const barH = (p.actual / max) * (h - pad * 2);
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

export function ForecastCharts({ scanId }: { scanId: string }) {
  const [points, setPoints] = useState<ChartPoint[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/forecast/charts?scanId=${scanId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setPoints(data.points ?? []);
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [scanId]);

  if (loading) return <div className="report-forecast-charts-loading">Loading forecasting charts…</div>;

  const badge = badgeFor(points.length);

  return (
    <div className="report-forecast-charts">
      {badge && (
        <div className={`report-forecast-badge report-forecast-badge--${badge.tone}`}>
          {badge.text}
        </div>
      )}
      <div className="report-forecast-chart">
        <h3>Cumulative Convergence</h3>
        <p className="report-forecast-chart-sub">Forecast vs. Actual Convergence to Local Top 3</p>
        <CumulativeChart points={points} />
      </div>
      <div className="report-forecast-chart">
        <h3>Posterior Predictive Intervals</h3>
        <p className="report-forecast-chart-sub">Weekly distribution of local top 3 outcomes</p>
        <IntervalsChart points={points} />
      </div>
    </div>
  );
}
