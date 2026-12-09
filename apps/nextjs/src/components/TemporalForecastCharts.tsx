'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { InferenceMetricGroups } from './InferenceMetricGroups';
import { toInferenceMetricSet } from './inferenceMetricAdapter';
import { ClientKeywordForecastSummary } from './ClientKeywordForecastSummary';
import type { ReceiptLineage } from './ForecastCharts';
import type { TemporalMetric, Horizon } from '@stakeout/core/temporalForecast';

type Row = { rowIdx: number; colIdx: number; horizonDays: number; asOf: string; target: string; metrics: Record<string, TemporalMetric>; evidence: { scanIds: string[]; gridPinId: string | null; evidenceSha256: string | null; capturedAt?: string | null } };
type Data = { status: 'ready' | 'pending' | 'unsupported' | 'incomplete'; aiSupported: boolean; observed: { solv: number | null; aioTriggerRate: number | null; completedPins: number; totalPins: number }; rollup?: Row | null; horizons?: Row[]; pins?: Row[] };
type Props = { scanId: string; horizonDays?: Horizon; mode?: 'summary' | 'full'; selectedPin?: { rowIdx: number; colIdx: number } | null; onSelectPin?: (pin: { rowIdx: number; colIdx: number } | null) => void; onHorizonChange?: (h: Horizon) => void; onInspectReceipt?: (lineage: ReceiptLineage) => void; onOpenInference?: () => void };
const fmt = (n: number | null | undefined, unit = '%') => n == null ? '—' : n.toFixed(1) + unit;

/** Main report keeps two market summary charts; the dedicated route owns the full forecast. */
export function TemporalForecastCharts(props: Props) {
  if (props.mode === 'summary') return <ClientKeywordForecastSummary scanId={props.scanId} horizonDays={props.horizonDays} onHorizonChange={props.onHorizonChange} />;
  return <TemporalEvidence key={props.scanId} {...props} />;
}

function TemporalEvidence({ scanId, horizonDays = 7, selectedPin, onSelectPin, onInspectReceipt }: Props) {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    setData(null); setError(false);
    async function read() {
      try {
        const response = await fetch('/api/forecast/temporal?' + new URLSearchParams({ scanId, horizonDays: String(horizonDays), scope: 'full' }), { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw Error('unavailable');
        const next = await response.json() as Data;
        if (!cancelled) { setData(next); setError(false); if (next.status === 'pending' || next.status === 'incomplete') timer = setTimeout(read, 15000); }
      } catch { if (!cancelled) { setError(true); timer = setTimeout(read, 30000); } }
    }
    void read();
    return () => { cancelled = true; controller.abort(); if (timer) clearTimeout(timer); };
  }, [scanId, horizonDays]);
  const reportLink = <section className="tf-panel ck-scan-report-link"><div><h3>Client + Keyword Forecast Report</h3><p>Explore pooled market history, forecast ranges and competitor movement across every eligible grid size.</p></div><Link href={'/forecasts?' + new URLSearchParams({ scanId })}>Open forecast report →</Link></section>;
  if (error) return <div className="tf-container">{reportLink}<section className="tf-panel"><p className="tf-muted">Scan observations could not be loaded. Retrying automatically.</p></section></div>;
  if (!data?.rollup) return <div className="tf-container">{reportLink}<section className="tf-panel"><div className="tf-eyebrow">Scan evidence</div><h3>{data?.status === 'unsupported' ? 'Evidence signals not supported for this surface' : data?.status === 'incomplete' ? 'Awaiting the completed scan' : 'Preparing scan observations'}</h3>{data?.observed && <div className="tf-horizon-grid"><div><span>Observed local SoLV</span><strong>{fmt(data.observed.solv)}</strong></div><div><span>Observed AIO trigger</span><strong>{fmt(data.observed.aioTriggerRate)}</strong></div><div><span>Completed points</span><strong>{data.observed.completedPins}/{data.observed.totalPins}</strong></div></div>}</section></div>;
  const row = data.rollup, pin = (selectedPin ? data.pins?.find(p => p.rowIdx === selectedPin.rowIdx && p.colIdx === selectedPin.colIdx) : null) ?? data.pins?.[0];
  return <div className="tf-container">
    {reportLink}
    {data.status === 'pending' && <p className="tf-muted">Grid observations are available. Saved pin evidence is still being prepared for this scan.</p>}
    <section className="tf-panel"><div className="tf-eyebrow">Observed evidence</div><h3>Signals from this scan</h3><InferenceMetricGroups metrics={toInferenceMetricSet(row.metrics)} scopeLabel="Grid rollup"/><p className="tf-muted">These receipt-backed measurements describe this scan. The separate forecast report pools its observations with other scans of the same client, keyword and market.</p></section>
    <section className="tf-panel">
      <div className="tf-eyebrow">Point intelligence</div>
      <h3>Pin-level evidence</h3>
      <div className="fc-pin-strip">
        {data.pins?.map(p=><button key={p.rowIdx+':'+p.colIdx} type="button" className={'fc-pin-chip '+(pin?.rowIdx===p.rowIdx&&pin?.colIdx===p.colIdx?'is-active':'')} onClick={()=>onSelectPin?.({rowIdx:p.rowIdx,colIdx:p.colIdx})}>R{p.rowIdx+1} · C{p.colIdx+1}</button>)}
      </div>
      {pin ? <>
        <p className="tf-muted">
          {pin.evidence.scanIds.length} comparable scan receipts · Scan completed {new Date(pin.asOf).toLocaleString()}
          {!pin.evidence.evidenceSha256 && ' · No bundle fingerprint recorded'}
        </p>
        <details className="tf-pin-details" key={pin.rowIdx+':'+pin.colIdx} open>
          <summary>Pin observations and receipt history</summary>
          <InferenceMetricGroups
            metrics={toInferenceMetricSet(pin.metrics)}
            scopeLabel={'R'+(pin.rowIdx+1)+' · C'+(pin.colIdx+1)}
            receiptHashShort={pin.evidence.evidenceSha256 ? pin.evidence.evidenceSha256.slice(0,12)+'…' : null}
            onInspectReceipt={onInspectReceipt && pin.evidence.gridPinId ? ()=>onInspectReceipt({
              scanId,
              gridPinId:pin.evidence.gridPinId!,
              evidenceSha256:pin.evidence.evidenceSha256??undefined,
              capturedAt:pin.evidence.capturedAt??undefined,
            }) : undefined}
          />
        </details>
      </> : <p className="tf-muted">Saved pin-level forecasts are not yet available for this scan. Observed results remain available in Evidence.</p>}
    </section>
  </div>;
}
