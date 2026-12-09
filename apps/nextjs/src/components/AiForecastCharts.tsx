'use client';
import { useEffect, useState } from 'react';
import type { AiForecastMetrics, AiMetricKey } from '@stakeout/core/aiForecast';

type Row = { rowIdx: number; colIdx: number; asOf: string; metrics: Partial<AiForecastMetrics>; observed: { pins: number; triggered: number; parsed: number; legacy: number; unread: number }; sampleScans: number };
type Data = { status: 'pending' | 'ready' | 'unsupported' | 'incomplete'; rollup?: Row | null; pins?: Row[]; history?: Row[] };
const labels: [AiMetricKey, string][] = [['trigger','AIO trigger'], ['visible','Business visibility | readable AIO'], ['included','Featured or named | parsed AIO'], ['cited','Listing or verified site cited | parsed AIO'], ['featured','Featured | parsed AIO'], ['named','Named | parsed AIO'], ['listing','Listing cited | parsed AIO'], ['website','Verified website cited | parsed AIO']];
const pct = (v: number | null | undefined) => v == null ? '—' : `${v.toFixed(1)}%`;

export function AiForecastCharts({ scanId, horizonDays, selectedPin }: { scanId: string; horizonDays: 7 | 14 | 30; selectedPin?: { rowIdx: number; colIdx: number } | null }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setData(null); setError(false);
    async function read() {
      try {
        const r = await fetch('/api/forecast/ai?' + new URLSearchParams({ scanId, horizonDays: String(horizonDays) }), { cache: 'no-store' });
        if (!r.ok) throw new Error('AI forecast unavailable');
        const next = await r.json() as Data;
        if (!cancelled) { setData(next); setError(false); if (next.status === 'pending') timer = setTimeout(read, 15000); }
      } catch { if (!cancelled) { setError(true); timer = setTimeout(read, 30000); } }
    }
    void read();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [scanId, horizonDays]);
  if (data?.status === 'unsupported') return null;
  const row = selectedPin ? data?.pins?.find(p => p.rowIdx === selectedPin.rowIdx && p.colIdx === selectedPin.colIdx) ?? data?.rollup : data?.rollup;
  return <section className="fc-card" style={{ marginTop: 12 }}>
    <header className="fc-card-header"><div>
      <h3 className="fc-card-title">AI Search Intelligence · {horizonDays}-day outlook</h3>
      <p className="fc-card-subtitle">Independent AIO visibility model · {row && row.rowIdx >= 0 ? `R${row.rowIdx+1} C${row.colIdx+1}` : 'Grid overview'}</p>
    </div></header>
    {error ? <p className="fc-card-subtitle">AI forecast could not be loaded. Retrying automatically.</p> : data?.status === 'incomplete' ? <p className="fc-card-subtitle">Requires a fully completed scan.</p> : !row ? <p className="fc-card-subtitle">AI forecast pending. This panel checks for results every 15 seconds.</p> : <>
      <p className="fc-card-subtitle">{row.sampleScans} scan(s) · {row.observed.parsed} parsed · {row.observed.legacy} legacy · {row.observed.unread} unread AIO observations in this scan. Unknowns excluded.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 12, margin: '12px 0' }}>
        <div><div className="fc-card-subtitle">Overall AI visibility</div><strong style={{ fontSize: 24 }}>{pct(row.metrics.overallVisibility?.forecast)}</strong><div className="fc-card-subtitle">Observed: {pct(row.metrics.overallVisibility?.observed)}</div></div>
        {row.metrics.expectedCardPosition && <div><div className="fc-card-subtitle">Expected card position (if featured)</div><strong style={{ fontSize: 24 }}>{row.metrics.expectedCardPosition.forecast == null ? '—' : '#' + row.metrics.expectedCardPosition.forecast.toFixed(1)}</strong><div className="fc-card-subtitle">{row.metrics.expectedCardPosition.samples} numbered card observations</div></div>}
      </div>
      <div style={{ display: 'grid', gap: 14 }}>
        {labels.map(([key,label]) => { const m = row.metrics[key]; if (!m) return null; return <div key={key}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{label}</span><strong>{pct(m.forecast)}</strong></div>
          <div style={{ height: 6, background: 'rgba(128,128,128,.18)', borderRadius: 6, position: 'relative', margin: '6px 0' }}>
            {m.forecast !== null && <div style={{ height: '100%', width: m.forecast+'%', background: '#a855f7', borderRadius: 6 }}/>}
            {m.observed !== null && <span style={{ position: 'absolute', left: 'calc('+m.observed+'% - 1px)', top: -2, width: 2, height: 10, background: 'currentColor' }}/>}
          </div>
          <div className="fc-card-subtitle">Observed {pct(m.observed)} · Approx. band {pct(m.lower)} – {pct(m.upper)} · {m.samples} known observations</div>
        </div>; })}
      </div>
      {!!data?.history?.length && <div style={{ marginTop: 16 }}>
        <h4 className="fc-card-title">Campaign history · AIO trigger and overall visibility</h4>
        <svg viewBox="0 0 440 150" role="img" aria-label="AI forecast campaign history" style={{ width: '100%', maxHeight: 230 }}>
          {[0,25,50,75,100].map(n => <g key={n}><line x1="32" x2="430" y1={130-n*1.1} y2={130-n*1.1} stroke="currentColor" opacity=".15"/><text x="28" y={134-n*1.1} textAnchor="end" fill="currentColor" fontSize="9">{n}%</text></g>)}
          {data.history.map((p,i) => { const x = 32 + 398*(i+.5)/data.history!.length; const a=p.metrics.trigger?.forecast; const b=p.metrics.overallVisibility?.forecast; return <g key={i}>{a != null && <circle cx={x} cy={130-a*1.1} r="3" fill="#a855f7"/>}{b != null && <circle cx={x} cy={130-b*1.1} r="3" fill="#DE2529"/>}</g>; })}
        </svg>
        <p className="fc-card-subtitle">Purple: trigger probability · Red: overall visibility probability</p>
      </div>}
      <p className="fc-card-subtitle" style={{ marginTop: 12 }}>Recency-weighted persistence baseline, not a calibrated prediction of future Google changes. Longer horizons discount evidence. Role-specific metrics require parsed captures; card positions exclude non-numbered mentions.</p>
    </>}
  </section>;
}
