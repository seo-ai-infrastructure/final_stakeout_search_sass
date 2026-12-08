// apps/nextjs/src/components/ForecastCharts.tsx
// Top-of-report charts for hierarchical Bayesian forecasting.
// Designed to sit directly under ReportMetricsStrip without altering existing layout.

'use client';

import { useEffect, useState } from 'react';

type ChartPoint = {
  date: string;
  forecast: number;
  actual: number;
  lower?: number;
  upper?: number;
  isOutlier?: boolean;
};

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
  if (!points.length) return null;

  return (
    <div className="report-forecast-charts">
      <div className="report-forecast-chart">
        <h3>Cumulative Convergence</h3>
        <p className="report-forecast-chart-sub">Forecast vs. Actual Convergence to Local Top 3</p>
        {/* Placeholder for chart library — replace with your preferred chart component */}
        <div className="report-forecast-chart-placeholder">
          Cumulative Convergence chart ({points.length} points)
        </div>
      </div>
      <div className="report-forecast-chart">
        <h3>Posterior Predictive Intervals</h3>
        <p className="report-forecast-chart-sub">Weekly distribution of local top 3 outcomes</p>
        <div className="report-forecast-chart-placeholder">
          Posterior Predictive Intervals chart ({points.length} points)
        </div>
      </div>
    </div>
  );
}
