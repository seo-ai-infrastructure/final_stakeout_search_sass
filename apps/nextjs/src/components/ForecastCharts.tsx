'use client';

import { useEffect, useState } from 'react';
import './forecast-charts.css';

type Point = {
  date: string;
  forecast: number;
  actual: number;
  lower?: number | null;
  upper?: number | null;
  vol?: number;
};

function badgeFor(n: number) {
  if (n < 2) return null;
  if (n < 10) return { text: `${n} scans · low scan count / pooled`, tone: 'amber' };
  if (n < 20) return { text: `${n} scans · 7-day forecast actionable`, tone: 'blue' };
  return { text: `${n} scans · intervals ready to share`, tone: 'green' };
}

function fmt(d: string) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function Chart({ points }: { points: Point[] }) {
  if (points.length < 2) return <div className="report-forecast-chart-placeholder">Need at least 2 scans</div>;

  const w = 520, h = 220, pL = 40, pR = 16, pT = 20, pB = 32;
  const max = Math.max(...points.map(p => Math.max(p.forecast, p.actual, p.upper ?? 0)), 10);
  const x = (i: number) => pL + (i / (points.length - 1)) * (w - pL - pR);
  const y = (v: number) => h - pB - (v / max) * (h - pT - pB);

  // Cumulative
  let cAct = 0, cFor = 0;
  const cum = points.map(p => {
    cAct += p.actual;
    cFor += p.forecast;
    return { ...p, cAct, cFor };
  });
  const cMax = Math.max(...cum.map(c => Math.max(c.cAct, c.cFor)), 1);
  const cy = (v: number) => (h * 0.48) - (v / cMax) * (h * 0.48 - pT);

  const actualPath = cum.map((c, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${cy(c.cAct)}`).join(' ');
  const forecastPath = cum.map((c, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${cy(c.cFor)}`).join(' ');

  // Weekly bars in lower half
  const barTop = h * 0.55;
  const barBot = h - pB;
  const barH = (v: number) => (v / max) * (barBot - barTop);
  const bw = (w - pL - pR) / points.length;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="report-forecast-svg">
      {/* Cumulative panel */}
      <text x={pL} y={12} fill="rgba(255,255,255,0.45)" fontSize="9">CUMULATIVE LOCAL VISIBILITY</text>
      <path d={forecastPath} fill="none" stroke="#60a5fa" strokeWidth="1.5" strokeDasharray="4 3" opacity="0.8" />
      <path d={actualPath} fill="none" stroke="#34d399" strokeWidth="2" />
      {cum.map((c, i) => (
        <circle key={i} cx={x(i)} cy={cy(c.cAct)} r="2.5" fill="#34d399" />
      ))}

      {/* Weekly panel */}
      <text x={pL} y={barTop - 4} fill="rgba(255,255,255,0.45)" fontSize="9">WEEKLY SCORE</text>
      {points.map((p, i) => {
        const cx = pL + i * bw + bw / 2;
        const outlier = p.vol != null && p.vol > 40;
        return (
          <g key={i}>
            <rect
              x={cx - Math.min(bw * 0.3, 8)}
              y={barBot - barH(p.actual)}
              width={Math.min(bw * 0.6, 16)}
              height={barH(p.actual)}
              fill={outlier ? '#f87171' : '#94a3b8'}
              rx="1.5"
              opacity="0.9"
            />
            {(i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 6) === 0) && (
              <text x={cx} y={h - 6} textAnchor="middle" fill="rgba(255,255,255,0.4)" fontSize="8">{fmt(p.date)}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function ForecastCharts({ scanId }: { scanId: string }) {
  const [points, setPoints] = useState<Point[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/forecast/charts?scanId=${scanId}`)
      .then(r => r.json())
      .then(data => setPoints(data.points ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [scanId]);

  if (loading) return <div className="report-forecast-charts-loading">Loading…</div>;
  const badge = badgeFor(points.length);

  return (
    <div className="report-forecast-charts report-forecast-charts--single">
      {badge && <div className={`report-forecast-badge report-forecast-badge--${badge.tone}`}>{badge.text}</div>}
      <div className="report-forecast-chart report-forecast-chart--wide">
        <h3>Local Visibility Forecast</h3>
        <p className="report-forecast-chart-sub">Cumulative convergence + weekly score · red = high volatility</p>
        <Chart points={points} />
      </div>
    </div>
  );
}
