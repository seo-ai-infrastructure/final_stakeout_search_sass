'use client';

import { useEffect, useState } from 'react';
import './forecast-charts.css';

type ChartPoint = {
  date: string;
  forecast: number;
  actual: number;
  lower?: number | null;
  upper?: number | null;
};

function badgeFor(n: number) {
  if (n < 2) return null;
  if (n < 10) return { text: `${n} scans · low scan count / pooled`, tone: 'amber' };
  if (n < 20) return { text: `${n} scans · 7-day forecast actionable`, tone: 'blue' };
  return { text: `${n} scans · intervals ready to share`, tone: 'green' };
}

function fmt(d: string) {
  const dt = new Date(d);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function CumulativeChart({ points }: { points: ChartPoint[] }) {
  if (points.length < 2) return <div className="report-forecast-chart-placeholder">Need at least 2 scans</div>;
  const w = 480, h = 200, padL = 36, padR = 12, padT = 16, padB = 28;
  const max = Math.max(...points.flatMap(p => [p.forecast, p.actual]), 10);
  const x = (i: number) => padL + (i / (points.length - 1)) * (w - padL - padR);
  const y = (v: number) => h - padB - (v / max) * (h - padT - padB);
  const forecastPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.forecast)}`).join(' ');
  const actualPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.actual)}`).join(' ');
  const area = `${actualPath} L${x(points.length - 1)},${h - padB} L${x(0)},${h - padB} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="report-forecast-svg">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <g key={t}>
          <line x1={padL} x2={w - padR} y1={y(max * t)} y2={y(max * t)} stroke="rgba(255,255,255,0.06)" />
          <text x={padL - 6} y={y(max * t) + 3} textAnchor="end" fill="rgba(255,255,255,0.35)" fontSize="9">{Math.round(max * t)}</text>
        </g>
      ))}
      <path d={area} fill="rgba(52,211,153,0.08)" />
      <path d={forecastPath} fill="none" stroke="#60a5fa" strokeWidth="1.5" strokeDasharray="4 3" opacity="0.7" />
      <path d={actualPath} fill="none" stroke="#34d399" strokeWidth="2" />
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.actual)} r="3" fill="#34d399" />
          {(i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 5) === 0) && (
            <text x={x(i)} y={h - 8} textAnchor="middle" fill="rgba(255,255,255,0.4)" fontSize="9">{fmt(p.date)}</text>
          )}
        </g>
      ))}
    </svg>
  );
}

function IntervalsChart({ points }: { points: ChartPoint[] }) {
  if (points.length < 2) return <div className="report-forecast-chart-placeholder">Need at least 2 scans</div>;
  const w = 480, h = 200, padL = 36, padR = 12, padT = 16, padB = 28;
  const vals = points.map(p => p.actual);
  const max = Math.max(...vals, 10);
  const barW = (w - padL - padR) / points.length;
  const y = (v: number) => h - padB - (v / max) * (h - padT - padB);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="report-forecast-svg">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={padL} x2={w - padR} y1={y(max * t)} y2={y(max * t)} stroke="rgba(255,255,255,0.06)" />
          <text x={padL - 6} y={y(max * t) + 3} textAnchor="end" fill="rgba(255,255,255,0.35)" fontSize="9">{Math.round(max * t)}</text>
        </g>
      ))}
      {points.map((p, i) => {
        const cx = padL + i * barW + barW / 2;
        const barH = (p.actual / max) * (h - padT - padB);
        return (
          <g key={i}>
            <rect x={cx - Math.min(barW * 0.35, 10)} y={h - padB - barH} width={Math.min(barW * 0.7, 20)} height={barH} fill="#94a3b8" rx="2" opacity="0.85" />
            {(i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 5) === 0) && (
              <text x={cx} y={h - 8} textAnchor="middle" fill="rgba(255,255,255,0.4)" fontSize="9">{fmt(p.date)}</text>
            )}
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
    fetch(`/api/forecast/charts?scanId=${scanId}`)
      .then(r => r.json())
      .then(data => setPoints(data.points ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [scanId]);

  if (loading) return <div className="report-forecast-charts-loading">Loading forecasting charts…</div>;

  const badge = badgeFor(points.length);

  return (
    <div className="report-forecast-charts">
      {badge && <div className={`report-forecast-badge report-forecast-badge--${badge.tone}`}>{badge.text}</div>}
      <div className="report-forecast-chart">
        <h3>Cumulative Convergence</h3>
        <p className="report-forecast-chart-sub">Forecast vs. Actual · Local Top 3 %</p>
        <CumulativeChart points={points} />
      </div>
      <div className="report-forecast-chart">
        <h3>Posterior Predictive Intervals</h3>
        <p className="report-forecast-chart-sub">Weekly Local Top 3 outcomes</p>
        <IntervalsChart points={points} />
      </div>
    </div>
  );
}
