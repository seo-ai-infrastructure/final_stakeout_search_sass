'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { ClientKeywordForecastReport as ForecastReport } from '@stakeout/core/clientKeywordForecast';
import type { ForecastSeriesMetric, GridForecastSeriesResponse } from '@stakeout/core/gridForecastSeries';
import type { Horizon, SeriesHorizon } from '@stakeout/core/temporalForecast';
import { GridForecastFan } from './GridForecastFan';
import './forecast-charts.css';
import './client-keyword-forecast.css';

export type ForecastScopeOption = {
  scanId: string; clientKey: string; clientName: string; keyword: string;
  city: string; stateCode: string; targetType: string; network: string;
  gridSize: number; completedAt: string;
};
export type ClientKeywordForecastResponse = {
  status: string; report?: ForecastReport; options?: ForecastScopeOption[];
  notices?: string[]; reason?: string; error?: string; pending?: boolean;
};

export const forecastNumber = (value: number | null | undefined, unit = '%') =>
  value == null ? '—' : value.toFixed(1) + unit;
export const forecastDate = (value: string) => new Date(value).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
export const forecastSurface = (surface: string) => ({
  mobile_maps: 'Google Maps', mobile_chrome: 'Google Search · Chrome', mobile_google: 'Google Search · app',
}[surface] ?? surface);
export const forecastNetwork = (network: string) => ({ mobile: 'Mobile', residential: 'Residential', mix: 'Mixed networks' }[network] ?? network);
export const forecastMetricLabel: Record<ForecastSeriesMetric, string> = {
  top3_share: 'Local Top-3 visibility', aio_visibility: 'Overall AI visibility', avg_rank: 'Average rank when found',
};
export const forecastRangeLabel = (series: GridForecastSeriesResponse) => {
  const ranges = series.forecast.filter(point => point.horizonDays > 0);
  if (ranges.some(point => point.rangeKind === 'scenario')) return 'Sensitivity scenario';
  if (ranges.some(point => point.rangeKind === 'pooled_provisional')) return 'Provisional error range';
  return 'Empirical error range';
};

/** A changed scope immediately drops the previous response. Pending and failed requests recover. */
export function useClientKeywordForecast(scanId = '', _legacyRadiusKm = 25, windowDays = 0, refreshKey = 0, view: 'report' | 'summary' = 'report') {
  const query = new URLSearchParams({ windowDays: String(windowDays) });
  if (scanId) query.set('scanId', scanId);
  if (view === 'summary') query.set('view', 'summary');
  const key = query.toString();
  const [state, setState] = useState<{ key: string; data: ClientKeywordForecastResponse | null; error: string | null; loading: boolean }>({
    key: '', data: null, error: null, loading: true,
  });
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ key, data: null, error: null, loading: true });
    async function read() {
      try {
        const response = await fetch('/api/forecast/client-keyword?' + key, { cache: 'no-store', signal: controller.signal });
        const data = await response.json() as ClientKeywordForecastResponse;
        if (!alive) return;
        if (response.ok || response.status === 422) {
          setState({ key, data, error: null, loading: false });
          if (data.pending || ['pending', 'incomplete', 'scan_in_progress'].includes(data.status)) timer = setTimeout(read, 15000);
        } else {
          setState({ key, data: null, error: data.error || data.reason || 'Forecast could not be loaded.', loading: false });
          if (response.status >= 500 || response.status === 429) timer = setTimeout(read, 30000);
        }
      } catch {
        if (!alive) return;
        setState({ key, data: null, error: 'Forecast connection interrupted. Retrying automatically.', loading: false });
        timer = setTimeout(read, 30000);
      }
    }
    void read();
    return () => { alive = false; controller.abort(); if (timer) clearTimeout(timer); };
  }, [key, refreshKey]);
  return state.key === key ? state : { key, data: null, error: null, loading: true };
}

function SummaryMetric({ report, metric, horizon }: { report: ForecastReport; metric: 'top3_share' | 'aio_visibility'; horizon: SeriesHorizon }) {
  const series = report.series[metric], color = metric === 'top3_share' ? '#DE2529' : '#a855f7';
  const point = series?.forecast.find(value => value.horizonDays === horizon);
  const trend = report.trends[metric];
  return <section className="tf-panel tf-compact-panel ck-summary-metric" style={{ '--tf-accent': color } as CSSProperties}>
    <div className="tf-compact-main">
      <div className="tf-compact-copy">
        <h3>{forecastMetricLabel[metric]}</h3>
        <div className="tf-compact-number"><strong>{forecastNumber(point?.q50)}</strong><span>{series ? `${horizon}d outlook` : 'Not measured'}</span></div>
        <p>{series ? `${series.historical.length} snapshot ${series.historical.length === 1 ? 'date' : 'dates'} · ${trend.method === 'persistence' ? 'Persistence baseline' : 'Spatially adjusted trend'}` : trend.reason}</p>
        {series && <p>{forecastDate(series.meta.anchorDate)} · {forecastRangeLabel(series)}</p>}
      </div>
      {series && <GridForecastFan series={series} color={color} compact activeHorizon={horizon} />}
    </div>
    <div className="tf-compact-horizons">{([7, 14, 21, 30] as const).map(days => <span key={days} className={days === horizon ? 'tf-current' : ''}><span>{days}d</span><strong>{forecastNumber(series?.forecast.find(value => value.horizonDays === days)?.q50)}</strong></span>)}</div>
  </section>;
}

export function ClientKeywordForecastSummary({ scanId, horizonDays = 7, onHorizonChange }: {
  scanId: string; horizonDays?: Horizon; onHorizonChange?: (horizon: Horizon) => void;
}) {
  const [selected,setSelected]=useState<SeriesHorizon>(horizonDays);
  useEffect(()=>setSelected(horizonDays),[scanId,horizonDays]);
  const selectHorizon=(h:SeriesHorizon)=>{setSelected(h);if(h!==21)onHorizonChange?.(h);};
  const { data, loading, error } = useClientKeywordForecast(scanId, 25, 0, 0, 'summary');
  const report = data?.report;
  const href = '/forecasts?' + new URLSearchParams({ scanId });
  if (!report) return <div className="tf-compact-placeholder" aria-live="polite">
    <span>Client + keyword outlook · {loading ? 'Preparing market history' : error || data?.reason || 'Awaiting comparable observations'}</span>
    <Link className="tf-inference-link" href={href}>Forecast report →</Link>
  </div>;
  const latest = report.snapshots.at(-1);
  const anchorDates = [...new Set([report.series.top3_share, report.series.aio_visibility].flatMap(series => series ? [series.meta.anchorDate] : []))].sort();
  const baselineLabel = anchorDates.length === 1 ? `Market baseline ${forecastDate(anchorDates[0])}` : anchorDates.length > 1 ? 'Market baseline dates shown per metric' : 'Awaiting a broader market snapshot';
  return <div className="tf-container tf-overview ck-summary">
    <div className="tf-topline"><div><h2>Client + keyword outlook</h2><p className="ck-summary-scope">{report.pooling.scanCount} scans · {report.pooling.gridSizes.map(size => `${size}×${size}`).join(', ')} · {baselineLabel}</p></div>
      <div className="tf-compact-actions"><div className="tf-horizon-switch" aria-label="Forecast horizon">{([7, 14, 21, 30] as const).map(days => <button key={days} type="button" aria-pressed={days === selected} onClick={() => selectHorizon(days)}>{days}d</button>)}</div><Link className="tf-inference-link" href={href}>Forecast Intelligence Report →</Link></div>
    </div>
    <div className="tf-dual"><SummaryMetric report={report} metric="top3_share" horizon={selected} /><SummaryMetric report={report} metric="aio_visibility" horizon={selected} /></div>
    <p className="ck-summary-scope">All eligible client + keyword scans · All grid sizes, locations and capture networks pooled</p>
    {latest?.sparseUpdate && <p className="ck-summary-scope ck-summary-notice">Latest capture: {forecastDate(latest.date)} · {latest.distinctLocationCount} {latest.distinctLocationCount === 1 ? 'location' : 'locations'}. This limited follow-up stays in evidence; a market snapshot needs at least 3 measured locations.</p>}
  </div>;
}
