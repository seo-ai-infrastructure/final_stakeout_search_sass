// apps/nextjs/src/components/ForecastPanel.tsx
// Minimal panel that shows 7-day rank/SoLV bands + receipt lineage for a pin.
// Drop into ReportPointInspector or GeoGridDashboard next to the existing evidence.

"use client";

import { useEffect, useState } from "react";

type Forecast = {
  id: string;
  rankQ10: number | null;
  rankQ50: number | null;
  rankQ90: number | null;
  soLvQ50: number | null;
  aioProb: number | null;
  competitorBreakoutProb: number | null;
  uncertaintyReason: string | null;
  baselineRank: number | null;
  receiptLineage: {
    scanIds?: string[];
    pinIds?: string[];
    evidenceSha256s?: string[];
  };
  topDrivers?: { feature: string; contribution: number }[];
};

export function ForecastPanel({ scanId, rowIdx, colIdx }: { scanId: string; rowIdx: number; colIdx: number }) {
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/forecast?scanId=${scanId}&row=${rowIdx}&col=${colIdx}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setForecast(data.forecast ?? null);
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [scanId, rowIdx, colIdx]);

  if (loading) return <div className="text-sm text-muted">Loading forecast…</div>;
  if (!forecast) return <div className="text-sm text-muted">No forecast yet (needs at least 2 scans on this pin).</div>;

  return (
    <div className="rounded-lg border p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">7-day forecast</h3>
        {forecast.uncertaintyReason && (
          <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded">
            {forecast.uncertaintyReason.replace(/_/g, " ")}
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <div className="text-muted">Rank band</div>
          <div className="font-mono">
            {forecast.rankQ10 ?? "–"} – {forecast.rankQ50 ?? "–"} – {forecast.rankQ90 ?? "–"}
          </div>
        </div>
        <div>
          <div className="text-muted">SoLV</div>
          <div className="font-mono">{forecast.soLvQ50 != null ? `${(forecast.soLvQ50 * 100).toFixed(0)}%` : "–"}</div>
        </div>
        <div>
          <div className="text-muted">Breakout risk</div>
          <div className="font-mono">{forecast.competitorBreakoutProb != null ? `${(forecast.competitorBreakoutProb * 100).toFixed(0)}%` : "–"}</div>
        </div>
      </div>

      {forecast.baselineRank != null && (
        <div className="text-xs text-muted">
          Simple baseline (rolling median): rank {forecast.baselineRank}
        </div>
      )}

      {forecast.topDrivers && forecast.topDrivers.length > 0 && (
        <div className="text-xs">
          <div className="text-muted mb-1">Top drivers</div>
          {forecast.topDrivers.slice(0, 3).map((d) => (
            <div key={d.feature}>
              {d.feature}: {(d.contribution * 100).toFixed(0)}%
            </div>
          ))}
        </div>
      )}

      <div className="text-xs">
        <div className="text-muted">Receipt lineage</div>
        <div>{forecast.receiptLineage.scanIds?.length ?? 0} scans · {forecast.receiptLineage.evidenceSha256s?.length ?? 0} evidence hashes</div>
        {/* Wire these to your existing video/evidence viewer */}
        <button className="mt-1 underline text-blue-600" onClick={() => alert("Open evidence viewer for these scan/pin IDs")}>
          View the phones that informed this band
        </button>
      </div>
    </div>
  );
}
