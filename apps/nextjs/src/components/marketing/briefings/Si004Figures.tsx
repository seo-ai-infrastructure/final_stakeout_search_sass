// @ts-nocheck
/* eslint-disable */
'use client';
/**
 * SI-004's two interactive figures, as supplied and verified by the author: the walk-forward
 * validation design and the two-deck chart (running totals above, weekly counts with Poisson
 * ranges below). Written as plain JavaScript, so type checks are off for this file. Only the demo
 * page that wrapped them was removed; they render in their dark theme to match the site.
 */
import React, { useState, useMemo, useRef } from 'react';
import { Sun, Moon, Sliders, ShieldCheck, Activity, Layers, AlertTriangle, Info, Check, ChevronLeft, ChevronRight, Terminal } from 'lucide-react';

// ============================================================================
// EXACT DATASET & MATHEMATICAL UTILITIES (HUNTINGTON, NY — SI-004)
// ============================================================================

const RAW_WEEKS = [
  { fold: 1, date: 'Aug 10', fullDate: 'Aug 10 – Aug 16, 2026', cutoffDate: 'Tue Aug 4', featStart: 'Jul 8', trainWeeks: 47, actual: 2, forecast: 1.13, tag: 'OOS Start' },
  { fold: 2, date: 'Aug 17', fullDate: 'Aug 17 – Aug 23, 2026', cutoffDate: 'Tue Aug 11', featStart: 'Jul 15', trainWeeks: 48, actual: 3, forecast: 1.27 },
  { fold: 3, date: 'Aug 24', fullDate: 'Aug 24 – Aug 30, 2026', cutoffDate: 'Tue Aug 18', featStart: 'Jul 22', trainWeeks: 49, actual: 0, forecast: 1.61 },
  { fold: 4, date: 'Aug 31', fullDate: 'Aug 31 – Sep 6, 2026', cutoffDate: 'Tue Aug 25', featStart: 'Jul 29', trainWeeks: 50, actual: 1, forecast: 1.93 },
  { fold: 5, date: 'Sep 7', fullDate: 'Sep 7 – Sep 13, 2026', cutoffDate: 'Tue Sep 1', featStart: 'Aug 5', trainWeeks: 51, actual: 1, forecast: 1.83 },
  { fold: 6, date: 'Sep 14', fullDate: 'Sep 14 – Sep 20, 2026', cutoffDate: 'Tue Sep 8', featStart: 'Aug 12', trainWeeks: 52, actual: 6, forecast: 1.52, tag: 'Exogenous Spike' },
  { fold: 7, date: 'Sep 21', fullDate: 'Sep 21 – Sep 27, 2026', cutoffDate: 'Tue Sep 15', featStart: 'Aug 19', trainWeeks: 53, actual: 2, forecast: 1.41 },
  { fold: 8, date: 'Sep 28', fullDate: 'Sep 28 – Oct 4, 2026', cutoffDate: 'Tue Sep 22', featStart: 'Aug 26', trainWeeks: 54, actual: 1, forecast: 1.84 },
  { fold: 9, date: 'Oct 5', fullDate: 'Oct 5 – Oct 11, 2026', cutoffDate: 'Tue Sep 29', featStart: 'Sep 2', trainWeeks: 55, actual: 0, forecast: 1.52, tag: 'Zero-Run Onset' },
  { fold: 10, date: 'Oct 12', fullDate: 'Oct 12 – Oct 18, 2026', cutoffDate: 'Tue Oct 6', featStart: 'Sep 9', trainWeeks: 56, actual: 0, forecast: 1.29 },
  { fold: 11, date: 'Oct 19', fullDate: 'Oct 19 – Oct 25, 2026', cutoffDate: 'Tue Oct 13', featStart: 'Sep 16', trainWeeks: 57, actual: 0, forecast: 0.98 },
  { fold: 12, date: 'Oct 26', fullDate: 'Oct 26 – Nov 1, 2026', cutoffDate: 'Tue Oct 20', featStart: 'Sep 23', trainWeeks: 58, actual: 0, forecast: 0.96, tag: 'Zero-Run End' },
  { fold: 13, date: 'Nov 2', fullDate: 'Nov 2 – Nov 8, 2026', cutoffDate: 'Tue Oct 27', featStart: 'Sep 30', trainWeeks: 59, actual: 2, forecast: 0.89 },
  { fold: 14, date: 'Nov 9', fullDate: 'Nov 9 – Nov 15, 2026', cutoffDate: 'Tue Nov 3', featStart: 'Oct 7', trainWeeks: 60, actual: 1, forecast: 0.88 },
  { fold: 15, date: 'Nov 16', fullDate: 'Nov 16 – Nov 22, 2026', cutoffDate: 'Tue Nov 10', featStart: 'Oct 14', trainWeeks: 61, actual: 1, forecast: 0.97 },
  { fold: 16, date: 'Nov 23', fullDate: 'Nov 23 – Nov 29, 2026', cutoffDate: 'Tue Nov 17', featStart: 'Oct 21', trainWeeks: 62, actual: 1, forecast: 0.96, tag: 'Final OOS Fold' }
];

const BENCHMARKS = [
  {
    name: 'Expanding Historical Mean',
    badge: 'LOWEST MAE',
    isWinner: true,
    cumPred: '19.59',
    recorded: '21',
    mae: '1.04',
    rmse: '1.45',
    note: '~1.224 clicks/wk naive anchor'
  },
  {
    name: 'GBP-Only L2 Poisson',
    badge: 'SINGLE SOURCE',
    isWinner: false,
    cumPred: '22.19',
    recorded: '21',
    mae: '1.11',
    rmse: '1.49',
    note: '4 lagged GBP actions (α = 1.0)'
  },
  {
    name: '3-Source L2 Poisson (Report Model)',
    badge: '20.97 VS 21 ILLUSION',
    isPrimary: true,
    cumPred: '20.97',
    recorded: '21',
    mae: '1.12',
    rmse: '1.50',
    note: 'GBP + GSC + GA4 (weekly rounded sum: 20.99)'
  },
  {
    name: 'Recent 4-Week Rolling Mean',
    badge: 'HIGH VARIANCE',
    isWinner: false,
    cumPred: '21.25',
    recorded: '21',
    mae: '1.33',
    rmse: '1.68',
    note: 'Chases local noise & post-spike decay'
  }
];

// Exact discrete Poisson PMF: P(Y = k | lambda) = (e^-lambda * lambda^k) / k!
function poissonPMF(k, lambda) {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let logP = -lambda + k * Math.log(lambda);
  for (let i = 2; i <= k; i++) {
    logP -= Math.log(i);
  }
  return Math.exp(logP);
}

// Exact discrete Poisson CDF: P(Y <= k | lambda)
function poissonCDF(k, lambda) {
  if (k < 0) return 0;
  let sum = 0;
  for (let i = 0; i <= Math.floor(k); i++) {
    sum += poissonPMF(i, lambda);
  }
  return Math.min(1, sum);
}

// Upper tail probability: P(Y >= k | lambda)
function poissonUpperTail(k, lambda) {
  if (k <= 0) return 1.0;
  return Math.max(0, 1 - poissonCDF(k - 1, lambda));
}

// Exact discrete quantile: smallest integer k such that P(Y <= k | lambda) >= p
function poissonQuantile(p, lambda) {
  let cum = 0;
  let k = 0;
  while (k < 30) {
    cum += poissonPMF(k, lambda);
    if (cum >= p) return k;
    k++;
  }
  return k;
}

// Enrich all 16 weeks with cumulative series, residuals, and exact Poisson quantiles
function buildEnrichedDataset() {
  let cumActual = 0;
  let cumForecast = 0;
  let cumNaive = 0;
  const naiveWeeklyRate = 19.59 / 16; // ~1.224375/wk

  const totalSqError = RAW_WEEKS.reduce(
    (acc, w) => acc + Math.pow(w.forecast - w.actual, 2),
    0
  );

  return RAW_WEEKS.map((w, idx) => {
    cumActual += w.actual;
    cumForecast += w.forecast;
    cumNaive += naiveWeeklyRate;

    const residual = w.forecast - w.actual; // + means overprediction, - means underprediction
    const sqError = Math.pow(residual, 2);
    const mseShare = (sqError / totalSqError) * 100;

    const q10 = poissonQuantile(0.10, w.forecast);
    const q50 = poissonQuantile(0.50, w.forecast);
    const q90 = poissonQuantile(0.90, w.forecast);
    const q95 = poissonQuantile(0.95, w.forecast);

    const pGeActual = poissonUpperTail(w.actual, w.forecast);
    const pEqActual = poissonPMF(w.actual, w.forecast);

    return {
      ...w,
      idx,
      naiveWeekly: naiveWeeklyRate,
      cumActual,
      cumForecast,
      cumNaive,
      cumGap: cumForecast - cumActual,
      residual,
      sqError,
      mseShare,
      q10,
      q50,
      q90,
      q95,
      pGeActual,
      pEqActual
    };
  });
}

// ============================================================================
// FIGURE 1: EXPANDING WALK-FORWARD VALIDATION & LEAKAGE GUARD
// ============================================================================

function WalkForwardFigure({ data, isDark }) {
  const [selectedFold, setSelectedFold] = useState(6); // Default to Fold 6 (Sep 14 Spike Week)
  const representativeFolds = [1, 6, 9, 16];

  const activeWeek = data[selectedFold - 1];

  // Visual theme tokens
  const t = {
    card: isDark ? 'bg-[#0F141C] border-slate-800 text-slate-100' : 'bg-white border-stone-300 text-stone-900',
    subCard: isDark ? 'bg-[#151C28] border-slate-800/90' : 'bg-[#F8F7F4] border-stone-200',
    muted: isDark ? 'text-slate-400' : 'text-stone-500',
    hairline: isDark ? 'border-slate-800' : 'border-stone-200',
    svgGrid: isDark ? '#1E293B' : '#E7E5E4',
    svgText: isDark ? '#94A3B8' : '#57534E',
    svgStrong: isDark ? '#F1F5F9' : '#1C1917',
    trainFill: isDark ? '#334155' : '#D6D3D1',
    trainStroke: isDark ? '#475569' : '#A8A29E',
    featFill: isDark ? '#0D9488' : '#0F766E',
    guardStroke: isDark ? '#F59E0B' : '#D97706',
    oosFill: isDark ? '#E11D48' : '#BE123C',
    oosNormalFill: isDark ? '#3B82F6' : '#1D4ED8'
  };

  // Timeline coordinate geometry (Total span = 63 weeks: W1..W63)
  // Using SVG viewBox 880 x 265
  const svgW = 880;
  const svgH = 268;
  const leftLabelW = 192;
  const rightPad = 26;
  const trackW = svgW - leftLabelW - rightPad; // 662px representing 63 weeks
  const totalSpanWeeks = 63.4;
  const wkToX = (wk) => leftLabelW + (wk / totalSpanWeeks) * trackW;

  // Build rows to render: the 4 representative folds, highlighting if selected, plus dynamic inspector bar at bottom
  const rowsToRender = representativeFolds.map((fNum) => data[fNum - 1]);

  return (
    <section className={`rounded-md border ${t.card} shadow-sm transition-colors duration-200 overflow-hidden`}>
      {/* Figure Header Bar */}
      <div className={`px-5 py-4 border-b ${t.hairline} flex flex-col md:flex-row md:items-center md:justify-between gap-3`}>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-semibold tracking-widest uppercase px-2 py-0.5 rounded bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20">
              FIG 1 // TEMPORAL ARCHITECTURE
            </span>
            <span className={`font-mono text-xs ${t.muted}`}>63 TOTAL WEEKS • 16 EXPANDING FOLDS</span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold tracking-tight mt-1.5">
            Expanding Walk-Forward Validation &amp; Reporting Latency Guard
          </h2>
        </div>

        {/* Legend Pills */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-xs inline-block" style={{ backgroundColor: t.trainFill, border: `1px solid ${t.trainStroke}` }} />
            History (W₁..Wₜ₋₁)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-xs inline-block" style={{ backgroundColor: t.featFill }} />
            28d Lagged Inputs
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-3 h-2.5 rounded-xs inline-block border border-amber-500"
              style={{
                backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 2px, rgba(245,158,11,0.45) 2px, rgba(245,158,11,0.45) 4px)'
              }}
            />
            Tue→Mon Leakage Guard
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-xs inline-block bg-blue-600 dark:bg-blue-500" />
            7d OOS Target (yₜ)
          </span>
        </div>
      </div>

      {/* Main SVG Schematic: Representative Folds + Active Interactive Scrub Row */}
      <div className="px-4 sm:px-6 pt-4 pb-2 overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto min-w-[680px] select-none"
          role="img"
          aria-label="Expanding walk-forward validation timeline across 63 weeks"
        >
          <defs>
            <pattern
              id="leakageHatch"
              width="6"
              height="6"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width="6" height="6" fill={isDark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(251, 191, 36, 0.18)'} />
              <line x1="0" y1="0" x2="0" y2="6" stroke={t.guardStroke} strokeWidth="2.2" />
            </pattern>
          </defs>

          {/* Top Week Axis Gridlines */}
          {[0, 10, 20, 30, 40, 47, 52, 55, 63].map((wk) => {
            const x = wkToX(wk);
            const isOOSBoundary = wk === 47;
            return (
              <g key={wk}>
                <line
                  x1={x}
                  y1={24}
                  x2={x}
                  y2={svgH - 18}
                  stroke={isOOSBoundary ? (isDark ? '#38BDF8' : '#0284C7') : t.svgGrid}
                  strokeWidth={isOOSBoundary ? 1.2 : 1}
                  strokeDasharray={isOOSBoundary ? '3 3' : undefined}
                />
                <text
                  x={x}
                  y={16}
                  textAnchor="middle"
                  fill={isOOSBoundary ? (isDark ? '#38BDF8' : '#0284C7') : t.svgText}
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fontWeight={isOOSBoundary ? '700' : '500'}
                >
                  {wk === 0 ? 'W1' : isOOSBoundary ? 'W47 (OOS)' : `W${wk}`}
                </text>
              </g>
            );
          })}

          {/* Render the 4 Canonical Folds + Dynamic Inspector Row */}
          {[...rowsToRender, { ...activeWeek, isInspectorRow: true }].map((row, rIdx) => {
            const isInspector = Boolean(row.isInspectorRow);
            const yTop = isInspector ? 212 : 34 + rIdx * 40;
            const barH = isInspector ? 24 : 20;
            const isSelectedCanonical = !isInspector && row.fold === selectedFold;

            // Exact timeline math in week units:
            // trainWeeks = N (e.g., Fold 1 has 47 weeks: [0 .. 47])
            // Reporting cutoff is Tuesday prior (~0.85 weeks before Monday OOS start)
            // 28-day rolling feature window = 4.0 weeks ending at Tuesday cutoff: [N - 4.85 .. N - 0.85]
            // Leakage Guard buffer = [N - 0.85 .. N] (6 days Tue->Sun before Monday OOS target)
            // 7-day OOS target = [N .. N + 1.0]
            const trainEndWk = row.trainWeeks;
            const guardStartWk = trainEndWk - 0.85;
            const featStartWk = guardStartWk - 4.0;
            const oosEndWk = trainEndWk + 1.0;

            const x0 = wkToX(0);
            const xFeatStart = wkToX(featStartWk);
            const xGuardStart = wkToX(guardStartWk);
            const xTrainEnd = wkToX(trainEndWk);
            const xOOSEnd = wkToX(oosEndWk);

            const isSpike = row.fold === 6;

            return (
              <g
                key={isInspector ? 'inspector-active' : `fold-${row.fold}`}
                onClick={() => !isInspector && setSelectedFold(row.fold)}
                className={!isInspector ? 'cursor-pointer' : ''}
              >
                {/* Separator above Dynamic Scrub Row */}
                {isInspector && (
                  <g>
                    <line
                      x1={12}
                      y1={198}
                      x2={svgW - 12}
                      y2={198}
                      stroke={t.svgGrid}
                      strokeWidth="1"
                    />
                    <text
                      x={14}
                      y={208}
                      fill={isDark ? '#2DD4BF' : '#0F766E'}
                      fontSize="9.5"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                      fontWeight="700"
                    >
                      ACTIVE SCRUBBER FOLD ↓
                    </text>
                  </g>
                )}

                {/* Highlight backdrop when selected */}
                {(isSelectedCanonical || isInspector) && (
                  <rect
                    x={8}
                    y={yTop - 5}
                    width={svgW - 16}
                    height={barH + 10}
                    rx={4}
                    fill={isDark ? 'rgba(20, 184, 166, 0.08)' : 'rgba(13, 148, 136, 0.06)'}
                    stroke={isDark ? 'rgba(45, 212, 191, 0.35)' : 'rgba(13, 148, 136, 0.3)'}
                    strokeWidth="1"
                  />
                )}

                {/* Left Row Metadata */}
                <text
                  x={16}
                  y={yTop + barH / 2 - 1}
                  fill={t.svgStrong}
                  fontSize="11"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight="700"
                >
                  {`Fold ${String(row.fold).padStart(2, '0')} · ${row.date}`}
                </text>
                <text
                  x={16}
                  y={yTop + barH / 2 + 10}
                  fill={isSpike ? (isDark ? '#FB7185' : '#BE123C') : t.svgText}
                  fontSize="9.5"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {`${row.trainWeeks} train wks${row.tag ? ` · ${row.tag}` : ''}`}
                </text>

                {/* Full Track Guide */}
                <rect
                  x={x0}
                  y={yTop}
                  width={trackW}
                  height={barH}
                  rx={2}
                  fill={isDark ? 'rgba(30,41,59,0.38)' : 'rgba(231,229,228,0.45)'}
                />

                {/* 1. Expanding Training Window */}
                <rect
                  x={x0}
                  y={yTop}
                  width={Math.max(0, xTrainEnd - x0)}
                  height={barH}
                  rx={2}
                  fill={t.trainFill}
                  stroke={t.trainStroke}
                  strokeWidth="0.8"
                />

                {/* 2. 28-Day Rolling Feature Window (overlaid inside latest training tail ending Tuesday) */}
                <rect
                  x={xFeatStart}
                  y={yTop + 2}
                  width={Math.max(4, xGuardStart - xFeatStart)}
                  height={barH - 4}
                  rx={1.5}
                  fill={t.featFill}
                />

                {/* 3. Leakage Guard / Tuesday Cutoff Buffer */}
                <rect
                  x={xGuardStart}
                  y={yTop}
                  width={Math.max(5, xTrainEnd - xGuardStart)}
                  height={barH}
                  fill="url(#leakageHatch)"
                  stroke={t.guardStroke}
                  strokeWidth="1"
                />

                {/* 4. 7-Day Monday-Sunday OOS Target Window */}
                <rect
                  x={xTrainEnd + 1}
                  y={yTop - 1}
                  width={Math.max(8, xOOSEnd - xTrainEnd)}
                  height={barH + 2}
                  rx={2}
                  fill={isSpike ? t.oosFill : t.oosNormalFill}
                />

                {/* Inline Label inside Expanding Bar */}
                <text
                  x={x0 + 8}
                  y={yTop + barH / 2 + 3.5}
                  fill={isDark ? '#E2E8F0' : '#292524'}
                  fontSize="9.5"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight="600"
                >
                  {`Fit β on W1–W${row.trainWeeks} (in-fold μ, σ)`}
                </text>

                {/* Right-side outcome telemetry tag */}
                <text
                  x={Math.min(svgW - 8, xOOSEnd + 7)}
                  y={yTop + barH / 2 + 3.5}
                  fill={isSpike ? (isDark ? '#FDA4AF' : '#BE123C') : t.svgStrong}
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight="600"
                >
                  {`ŷ=${row.forecast.toFixed(2)} | y=${row.actual}`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Interactive 16-Fold Scrubber & Live Fold Readout */}
      <div className={`mx-4 sm:mx-6 mb-4 p-3.5 rounded border ${t.subCard}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Slider Controls */}
          <div className="flex-1">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="fold-scrubber"
                className="font-mono text-xs font-semibold flex items-center gap-1.5"
              >
                <Sliders className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                SCRUB ALL 16 OUT-OF-SAMPLE FOLDS (FOLD {String(selectedFold).padStart(2, '0')} / 16)
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedFold((f) => Math.max(1, f - 1))}
                  disabled={selectedFold === 1}
                  className={`p-1 rounded border ${t.hairline} disabled:opacity-35 hover:bg-teal-500/10 transition`}
                  aria-label="Previous fold"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFold((f) => Math.min(16, f + 1))}
                  disabled={selectedFold === 16}
                  className={`p-1 rounded border ${t.hairline} disabled:opacity-35 hover:bg-teal-500/10 transition`}
                  aria-label="Next fold"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <input
              id="fold-scrubber"
              type="range"
              min={1}
              max={16}
              step={1}
              value={selectedFold}
              onChange={(e) => setSelectedFold(Number(e.target.value))}
              className="w-full accent-teal-600 cursor-pointer h-2 rounded-lg"
            />

            <div className={`flex justify-between font-mono text-[10px] ${t.muted} mt-1`}>
              <span>Fold 1 (Aug 10)</span>
              <span className="text-rose-600 dark:text-rose-400 font-semibold">Fold 6 (Sep 14 Spike)</span>
              <span>Fold 9 (Oct 5 Zero-Run)</span>
              <span>Fold 16 (Nov 23)</span>
            </div>
          </div>

          {/* 4-Column Exact Window Telemetry */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 lg:w-[58%] font-mono text-xs">
            <div className={`p-2.5 rounded border ${t.hairline} ${isDark ? 'bg-[#0F141C]' : 'bg-white'}`}>
              <div className={`text-[10px] uppercase ${t.muted}`}>Expanding Train</div>
              <div className="font-bold text-sm mt-0.5 tabular-nums">{activeWeek.trainWeeks} Weeks</div>
              <div className={`text-[10px] ${t.muted}`}>In-fold z-score fit</div>
            </div>

            <div className={`p-2.5 rounded border ${t.hairline} ${isDark ? 'bg-[#0F141C]' : 'bg-white'}`}>
              <div className="text-[10px] uppercase text-teal-600 dark:text-teal-400">28d Feature Window</div>
              <div className="font-bold text-sm mt-0.5 tabular-nums">{activeWeek.featStart} → {activeWeek.cutoffDate.replace('Tue ', '')}</div>
              <div className={`text-[10px] ${t.muted}`}>7 lagged signals</div>
            </div>

            <div className={`p-2.5 rounded border ${t.hairline} ${isDark ? 'bg-[#0F141C]' : 'bg-white'}`}>
              <div className="text-[10px] uppercase text-amber-600 dark:text-amber-400">Leakage Guard</div>
              <div className="font-bold text-sm mt-0.5 tabular-nums">{activeWeek.cutoffDate} Cutoff</div>
              <div className={`text-[10px] ${t.muted}`}>6d GSC/GBP lag buffer</div>
            </div>

            <div className={`p-2.5 rounded border ${t.hairline} ${isDark ? 'bg-[#0F141C]' : 'bg-white'}`}>
              <div className="text-[10px] uppercase text-blue-600 dark:text-blue-400">7d OOS Target (Mon–Sun)</div>
              <div className="font-bold text-sm mt-0.5 tabular-nums">
                y={activeWeek.actual} vs ŷ={activeWeek.forecast.toFixed(2)}
              </div>
              <div className={`text-[10px] ${activeWeek.residual < -2 ? 'text-rose-500 font-semibold' : t.muted}`}>
                err: {activeWeek.residual >= 0 ? '+' : ''}{activeWeek.residual.toFixed(2)} clicks
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mathematical Specification Callout Bar */}
      <div className={`px-5 py-3.5 border-t ${t.hairline} ${isDark ? 'bg-[#0B0F17]' : 'bg-[#F4F3EF]'} flex flex-col xl:flex-row xl:items-center justify-between gap-3`}>
        <div className="flex items-start sm:items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="font-mono text-xs leading-relaxed">
            <span className="font-bold">MODEL SPECIFICATION: </span>
            <span className="px-2 py-0.5 rounded bg-teal-500/10 text-teal-700 dark:text-teal-300 font-semibold">
              λ̂ₜ = exp(β₀ + zₜ₋Δᵀ β)
            </span>
            <span className={`ml-2 ${t.muted}`}>
              fit via L2-penalized Poisson log-likelihood (<strong className={isDark ? 'text-slate-200' : 'text-stone-800'}>α = 1.0</strong>) with strict in-fold z-score standardization: zⱼ = (xⱼ − μⱼ,train) / σⱼ,train.
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
          <span className={`uppercase font-semibold mr-1 ${t.muted}`}>zₜ₋Δ (7 Inputs):</span>
          {[
            'GBP Call Clicks (28d)',
            'GBP Profile Views',
            'GBP Website Clicks',
            'GBP Directions',
            'GSC Impressions',
            'GSC Clicks',
            'GA4 Landing Sessions'
          ].map((feat) => (
            <span
              key={feat}
              className={`px-1.5 py-0.5 rounded border ${t.hairline} ${isDark ? 'bg-slate-900 text-slate-300' : 'bg-white text-stone-700'}`}
            >
              {feat}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

// ============================================================================
// FIGURE 2: CUMULATIVE ERROR CANCELLATION VS. WEEKLY POISSON PREDICTION BANDS
// ============================================================================

function DualDeckConvergenceFigure({ data, isDark }) {
  const [hoverIdx, setHoverIdx] = useState(5); // Default spotlight on Sep 14 (index 5) so telemetry is immediately inspectable
  const [showPoissonBands, setShowPoissonBands] = useState(true);
  const [showNaiveBaseline, setShowNaiveBaseline] = useState(true);
  const [showRegimes, setShowRegimes] = useState(true);

  const svgContainerRef = useRef(null);

  const t = {
    card: isDark ? 'bg-[#0F141C] border-slate-800 text-slate-100' : 'bg-white border-stone-300 text-stone-900',
    subCard: isDark ? 'bg-[#151C28] border-slate-800' : 'bg-[#F8F7F4] border-stone-200',
    muted: isDark ? 'text-slate-400' : 'text-stone-500',
    hairline: isDark ? 'border-slate-800' : 'border-stone-200',
    grid: isDark ? '#1E293B' : '#E7E5E4',
    axisText: isDark ? '#94A3B8' : '#57534E',
    strongText: isDark ? '#F8FAFC' : '#1C1917',
    actualStroke: isDark ? '#F8FAFC' : '#18181B',
    forecastStroke: isDark ? '#2DD4BF' : '#0D9488',
    naiveStroke: isDark ? '#94A3B8' : '#78716C',
    spikeColor: isDark ? '#FB7185' : '#E11D48',
    amberColor: isDark ? '#FBBF24' : '#D97706'
  };

  // Unified SVG Geometry for both vertically synchronized decks
  const svgW = 900;
  const svgH = 575;
  const padL = 62;
  const padR = 68;
  const plotW = svgW - padL - padR; // 770px

  // Panel 2A (Top Deck: Cumulative 0..24)
  const topY0 = 36;
  const topH = 212;
  const topY1 = topY0 + topH; // 248
  const maxCumY = 24;

  // Divider gap between decks: 248..312
  // Panel 2B (Bottom Deck: Weekly Counts 0..7)
  const botY0 = 316;
  const botH = 210;
  const botY1 = botY0 + botH; // 526
  const maxWeeklyY = 7;

  // Shared X coordinate helper (16 discrete weeks centered in 16 equal columns)
  const colW = plotW / 16;
  const idxToX = (i) => padL + colW * (i + 0.5);

  const cumValToY = (v) => topY1 - (v / maxCumY) * topH;
  const wkValToY = (v) => botY1 - (v / maxWeeklyY) * botH;

  // Precompute SVG paths for Top Deck & Bottom Deck
  const paths = useMemo(() => {
    // 1. Cumulative Actual Step-Point Path
    let cumActualStep = '';
    data.forEach((d, i) => {
      const x = idxToX(i);
      const y = cumValToY(d.cumActual);
      if (i === 0) {
        cumActualStep += `M ${x} ${y}`;
      } else {
        const prevY = cumValToY(data[i - 1].cumActual);
        cumActualStep += ` L ${x} ${prevY} L ${x} ${y}`;
      }
    });

    // 2. Cumulative 3-Source Forecast Line
    const cumForecastLine = data
      .map((d, i) => `${i === 0 ? 'M' : 'L'} ${idxToX(i)} ${cumValToY(d.cumForecast)}`)
      .join(' ');

    // 3. Cumulative Naive Historical Mean Line
    const cumNaiveLine = data
      .map((d, i) => `${i === 0 ? 'M' : 'L'} ${idxToX(i)} ${cumValToY(d.cumNaive)}`)
      .join(' ');

    // 4. Divergence Polygon between Cumulative Forecast and Cumulative Actual (from Sep 14 idx=5 through Nov 23 idx=15)
    // Following step geometry on actuals so shading matches exact step gap
    let gapPoly = '';
    const startIdx = 5;
    for (let i = startIdx; i < data.length; i++) {
      const x = idxToX(i);
      const yF = cumValToY(data[i].cumForecast);
      gapPoly += `${i === startIdx ? 'M' : 'L'} ${x} ${yF} `;
    }
    for (let i = data.length - 1; i >= startIdx; i--) {
      const x = idxToX(i);
      const yA = cumValToY(data[i].cumActual);
      gapPoly += `L ${x} ${yA} `;
      if (i > startIdx) {
        const prevX = idxToX(i - 1);
        gapPoly += `L ${prevX} ${yA} `;
      }
    }
    gapPoly += 'Z';

    // 5. Bottom Deck Stepped Poisson Quantile Band Polygons ([q10..q90] and [0..q95])
    let band90Top = '';
    let band90Bot = '';
    let band95Top = '';

    data.forEach((d, i) => {
      const xLeft = padL + i * colW;
      const xRight = padL + (i + 1) * colW;
      const yQ90 = wkValToY(d.q90);
      const yQ10 = wkValToY(d.q10);
      const yQ95 = wkValToY(d.q95);

      band90Top += `${i === 0 ? 'M' : 'L'} ${xLeft} ${yQ90} L ${xRight} ${yQ90} `;
      band95Top += `${i === 0 ? 'M' : 'L'} ${xLeft} ${yQ95} L ${xRight} ${yQ95} `;
      band90Bot = `L ${xLeft} ${yQ10} L ${xRight} ${yQ10} ` + band90Bot;
    });

    // Build closed stepped polygon for [q10, q90]
    let poly90 = '';
    for (let i = 0; i < data.length; i++) {
      const xL = padL + i * colW;
      const xR = padL + (i + 1) * colW;
      const y90 = wkValToY(data[i].q90);
      poly90 += `${i === 0 ? 'M' : 'L'} ${xL} ${y90} L ${xR} ${y90} `;
    }
    for (let i = data.length - 1; i >= 0; i--) {
      const xR = padL + (i + 1) * colW;
      const xL = padL + i * colW;
      const y10 = wkValToY(data[i].q10);
      poly90 += `L ${xR} ${y10} L ${xL} ${y10} `;
    }
    poly90 += 'Z';

    // Build closed stepped polygon for [q90, q95] upper tail warning shelf
    let poly95 = '';
    for (let i = 0; i < data.length; i++) {
      const xL = padL + i * colW;
      const xR = padL + (i + 1) * colW;
      const y95 = wkValToY(data[i].q95);
      poly95 += `${i === 0 ? 'M' : 'L'} ${xL} ${y95} L ${xR} ${y95} `;
    }
    for (let i = data.length - 1; i >= 0; i--) {
      const xR = padL + (i + 1) * colW;
      const xL = padL + i * colW;
      const y90 = wkValToY(data[i].q90);
      poly95 += `L ${xR} ${y90} L ${xL} ${y90} `;
    }
    poly95 += 'Z';

    // 6. Weekly Forecast Line (lambda_hat_t)
    const weeklyForecastLine = data
      .map((d, i) => `${i === 0 ? 'M' : 'L'} ${idxToX(i)} ${wkValToY(d.forecast)}`)
      .join(' ');

    return {
      cumActualStep,
      cumForecastLine,
      cumNaiveLine,
      gapPoly,
      poly90,
      poly95,
      band95Top,
      weeklyForecastLine
    };
  }, [data]);

  // Pointer/Touch scrub handler across SVG
  const handlePointerMove = (e) => {
    if (!svgContainerRef.current) return;
    const rect = svgContainerRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const relX = ((clientX - rect.left) / rect.width) * svgW;
    const rawIdx = Math.floor((relX - padL) / colW);
    const clamped = Math.max(0, Math.min(15, rawIdx));
    setHoverIdx(clamped);
  };

  const activePoint = data[hoverIdx ?? 5];

  return (
    <section className={`rounded-md border ${t.card} shadow-sm transition-colors duration-200 overflow-hidden`}>
      {/* Figure Header & Interactive Layer Toggles */}
      <div className={`px-5 py-4 border-b ${t.hairline} flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3`}>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-semibold tracking-widest uppercase px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              FIG 2 // ERROR CANCELLATION &amp; UNCERTAINTY
            </span>
            <span className={`font-mono text-xs ${t.muted}`}>SYNCHRONIZED DUAL-DECK TELEMETRY</span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold tracking-tight mt-1.5">
            Cumulative Convergence (20.97 vs. 21) vs. Weekly Discrete Poisson Prediction Intervals
          </h2>
        </div>

        {/* Toggle Pills */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <button
            type="button"
            onClick={() => setShowPoissonBands((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border transition cursor-pointer ${
              showPoissonBands
                ? 'bg-teal-500/15 border-teal-500/40 text-teal-700 dark:text-teal-300 font-semibold'
                : `${t.hairline} ${t.muted}`
            }`}
          >
            <Check className={`w-3.5 h-3.5 ${showPoissonBands ? 'opacity-100' : 'opacity-30'}`} />
            90% / 95% Poisson Bands
          </button>

          <button
            type="button"
            onClick={() => setShowNaiveBaseline((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border transition cursor-pointer ${
              showNaiveBaseline
                ? 'bg-slate-500/15 border-slate-500/40 font-semibold'
                : `${t.hairline} ${t.muted}`
            }`}
          >
            <Check className={`w-3.5 h-3.5 ${showNaiveBaseline ? 'opacity-100' : 'opacity-30'}`} />
            Naive Mean Baseline
          </button>

          <button
            type="button"
            onClick={() => setShowRegimes((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border transition cursor-pointer ${
              showRegimes
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold'
                : `${t.hairline} ${t.muted}`
            }`}
          >
            <Check className={`w-3.5 h-3.5 ${showRegimes ? 'opacity-100' : 'opacity-30'}`} />
            Error Cancellation Regimes
          </button>
        </div>
      </div>

      {/* Live Synchronized Crosshair Telemetry Strip */}
      <div className={`px-5 py-3 border-b ${t.hairline} ${isDark ? 'bg-[#131A26]' : 'bg-[#F8F7F4]'} flex flex-wrap items-center justify-between gap-3 font-mono text-xs`}>
        <div className="flex items-center gap-2.5">
          <span className="px-2 py-0.5 rounded bg-teal-600 text-white font-bold tabular-nums">
            W{String(activePoint.fold).padStart(2, '0')} · {activePoint.date}
          </span>
          <span className={t.muted}>{activePoint.fullDate}</span>
          {activePoint.fold === 6 && (
            <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 font-semibold">
              55.6% OF TOTAL 16-WK MSE
            </span>
          )}
          {activePoint.fold >= 9 && activePoint.fold <= 12 && (
            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold">
              OCTOBER ZERO-RUN (+4.75 DRIFT)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
          <div>
            <span className={t.muted}>Weekly Actual / Forecast: </span>
            <strong className={activePoint.fold === 6 ? 'text-rose-500' : ''}>{activePoint.actual}</strong>
            <span className={t.muted}> vs </span>
            <strong className="text-teal-600 dark:text-teal-400">{activePoint.forecast.toFixed(2)}</strong>
          </div>

          <div>
            <span className={t.muted}>Residual (ŷ−y): </span>
            <strong className={activePoint.residual < 0 ? 'text-rose-500' : 'text-amber-600 dark:text-amber-400'}>
              {activePoint.residual >= 0 ? '+' : ''}{activePoint.residual.toFixed(2)}
            </strong>
          </div>

          <div>
            <span className={t.muted}>Poisson Tail P(Y ≥ {activePoint.actual} | λ̂): </span>
            <strong className={activePoint.pGeActual < 0.01 ? 'text-rose-500 underline' : ''}>
              {activePoint.pGeActual < 0.001 ? activePoint.pGeActual.toExponential(2) : activePoint.pGeActual.toFixed(4)}
            </strong>
          </div>

          <div>
            <span className={t.muted}>Cumul. Actual / Forecast: </span>
            <strong>{activePoint.cumActual}</strong>
            <span className={t.muted}> vs </span>
            <strong className="text-teal-600 dark:text-teal-400">{activePoint.cumForecast.toFixed(2)}</strong>
            <span className={`ml-1 ${t.muted}`}>
              ({activePoint.cumGap >= 0 ? '+' : ''}{activePoint.cumGap.toFixed(2)})
            </span>
          </div>
        </div>
      </div>

      {/* Synchronized Two-Deck Pure SVG Canvas */}
      <div className="px-3 sm:px-6 pt-3 pb-2 overflow-x-auto">
        <svg
          ref={svgContainerRef}
          viewBox={`0 0 ${svgW} ${svgH}`}
          onMouseMove={handlePointerMove}
          onTouchMove={handlePointerMove}
          onTouchStart={handlePointerMove}
          className="w-full h-auto min-w-[720px] select-none cursor-crosshair"
          role="img"
          aria-label="Two-panel chart showing cumulative forecast error cancellation on top and weekly discrete Poisson intervals on bottom"
        >
          <defs>
            <linearGradient id="deficitGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={isDark ? 'rgba(244, 63, 94, 0.28)' : 'rgba(225, 29, 72, 0.20)'} />
              <stop offset="45%" stopColor={isDark ? 'rgba(245, 158, 11, 0.22)' : 'rgba(217, 119, 6, 0.16)'} />
              <stop offset="100%" stopColor={isDark ? 'rgba(45, 212, 191, 0.10)' : 'rgba(13, 148, 136, 0.10)'} />
            </linearGradient>
          </defs>

          {/* ============================================================== */}
          {/* SHARED BACKGROUND REGIME WINDOWS (SEP 14 SPIKE & OCT ZERO-RUN) */}
          {/* ============================================================== */}
          {showRegimes && (
            <g>
              {/* Sep 14 Spike Column Highlight (idx 5) */}
              <rect
                x={padL + 5 * colW}
                y={topY0}
                width={colW}
                height={topH}
                fill={isDark ? 'rgba(244, 63, 94, 0.09)' : 'rgba(225, 29, 72, 0.06)'}
              />
              <rect
                x={padL + 5 * colW}
                y={botY0}
                width={colW}
                height={botH}
                fill={isDark ? 'rgba(244, 63, 94, 0.09)' : 'rgba(225, 29, 72, 0.06)'}
              />

              {/* Oct 5 – Oct 26 Phantom Drift / Error Cancellation Window (idx 8..11) */}
              <rect
                x={padL + 8 * colW}
                y={topY0}
                width={4 * colW}
                height={topH}
                fill={isDark ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.09)'}
              />
              <rect
                x={padL + 8 * colW}
                y={botY0}
                width={4 * colW}
                height={botH}
                fill={isDark ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.09)'}
              />

              {/* Top Banner Label inside Oct 5–26 Window */}
              <rect
                x={padL + 8 * colW + 6}
                y={topY0 + 8}
                width={4 * colW - 12}
                height={32}
                rx={3}
                fill={isDark ? 'rgba(15, 20, 28, 0.88)' : 'rgba(255, 255, 255, 0.9)'}
                stroke={t.amberColor}
                strokeWidth="0.9"
              />
              <text
                x={padL + 10 * colW}
                y={topY0 + 21}
                textAnchor="middle"
                fill={t.amberColor}
                fontSize="9.5"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                fontWeight="700"
              >
                ERROR CANCELLATION WINDOW
              </text>
              <text
                x={padL + 10 * colW}
                y={topY0 + 33}
                textAnchor="middle"
                fill={t.axisText}
                fontSize="9"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                +4.75 phantom clicks over 4 zero wks
              </text>
            </g>
          )}

          {/* ============================================================== */}
          {/* PANEL 2A: TOP DECK — CUMULATIVE TRAJECTORY                     */}
          {/* ============================================================== */}
          <text
            x={padL}
            y={22}
            fill={t.strongText}
            fontSize="11"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
            fontWeight="700"
          >
            PANEL 2A // CUMULATIVE CALL CLICKS &amp; THE AGGREGATION ILLUSION
          </text>

          {/* Horizontal Gridlines & Y-Axis Ticks (0, 6, 12, 18, 24) */}
          {[0, 6, 12, 18, 24].map((val) => {
            const y = cumValToY(val);
            return (
              <g key={`cum-y-${val}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  stroke={t.grid}
                  strokeWidth="1"
                />
                <text
                  x={padL - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fill={t.axisText}
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Vertical Week Hairlines (Top Deck) */}
          {data.map((d, i) => (
            <line
              key={`top-v-${d.fold}`}
              x1={idxToX(i)}
              y1={topY0}
              x2={idxToX(i)}
              y2={topY1}
              stroke={t.grid}
              strokeWidth="0.6"
              strokeDasharray="2 3"
            />
          ))}

          {/* Shaded Error Deficit & Cancellation Convergence Polygon */}
          {showRegimes && <path d={paths.gapPoly} fill="url(#deficitGrad)" />}

          {/* Expanding Historical Mean Dashed Reference Line */}
          {showNaiveBaseline && (
            <path
              d={paths.cumNaiveLine}
              fill="none"
              stroke={t.naiveStroke}
              strokeWidth="1.6"
              strokeDasharray="5 4"
            />
          )}

          {/* Cumulative Recorded Clicks Step-Point Line */}
          <path
            d={paths.cumActualStep}
            fill="none"
            stroke={t.actualStroke}
            strokeWidth="2.2"
          />

          {/* Cumulative 3-Source Forecast Smooth Line */}
          <path
            d={paths.cumForecastLine}
            fill="none"
            stroke={t.forecastStroke}
            strokeWidth="2.4"
          />

          {/* Data Nodes on Top Deck */}
          {data.map((d, i) => (
            <g key={`cum-pts-${d.fold}`}>
              <circle
                cx={idxToX(i)}
                cy={cumValToY(d.cumActual)}
                r={d.fold === 6 ? 4 : 2.8}
                fill={d.fold === 6 ? t.spikeColor : t.actualStroke}
              />
              <circle
                cx={idxToX(i)}
                cy={cumValToY(d.cumForecast)}
                r={2.8}
                fill={t.forecastStroke}
              />
            </g>
          ))}

          {/* Sep 14 Cumulative Deficit Callout */}
          <g>
            <line
              x1={idxToX(5)}
              y1={cumValToY(data[5].cumActual)}
              x2={idxToX(5)}
              y2={cumValToY(data[5].cumForecast)}
              stroke={t.spikeColor}
              strokeWidth="2"
              strokeDasharray="2 2"
            />
            <rect
              x={idxToX(5) - 118}
              y={cumValToY(13) - 24}
              width={110}
              height={28}
              rx={3}
              fill={isDark ? '#1E131A' : '#FFF1F2'}
              stroke={t.spikeColor}
              strokeWidth="0.9"
            />
            <text
              x={idxToX(5) - 63}
              y={cumValToY(13) - 12}
              textAnchor="middle"
              fill={t.spikeColor}
              fontSize="9.5"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
              fontWeight="700"
            >
              Sep 14 Shock: −4.48
            </text>
            <text
              x={idxToX(5) - 63}
              y={cumValToY(13) - 1}
              textAnchor="middle"
              fill={t.axisText}
              fontSize="8.5"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
            >
              Cumul: 13 vs 9.29
            </text>
          </g>

          {/* Right-Margin End Labels (21 Recorded / 20.97 Forecast / 19.59 Naive) */}
          <g fontFamily="ui-monospace, SFMono-Regular, monospace" fontSize="9.5">
            <text
              x={padL + plotW + 6}
              y={cumValToY(21) - 4}
              fill={t.actualStroke}
              fontWeight="700"
            >
              21 Rec.
            </text>
            <text
              x={padL + plotW + 6}
              y={cumValToY(20.99) + 7}
              fill={t.forecastStroke}
              fontWeight="700"
            >
              20.97 Pred.
            </text>
            {showNaiveBaseline && (
              <text
                x={padL + plotW + 6}
                y={cumValToY(19.59) + 12}
                fill={t.naiveStroke}
              >
                19.59 Mean
              </text>
            )}
          </g>

          {/* ============================================================== */}
          {/* PANEL 2B: BOTTOM DECK — WEEKLY COUNTS & POISSON INTERVALS      */}
          {/* ============================================================== */}
          <text
            x={padL}
            y={botY0 - 14}
            fill={t.strongText}
            fontSize="11"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
            fontWeight="700"
          >
            PANEL 2B // WEEKLY RECORDED COUNTS VS. EXACT POISSON [q10, q90] &amp; q95 BANDS
          </text>

          {/* Horizontal Gridlines & Y-Axis Ticks (0..7) */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((val) => {
            const y = wkValToY(val);
            return (
              <g key={`wk-y-${val}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  stroke={t.grid}
                  strokeWidth={val === 0 ? '1.2' : '1'}
                />
                <text
                  x={padL - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fill={t.axisText}
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Discrete Poisson Prediction Bands ([q10, q90] + q95 Upper Shelf) */}
          {showPoissonBands && (
            <g>
              {/* 10th-90th Percentile Core Band */}
              <path
                d={paths.poly90}
                fill={isDark ? 'rgba(45, 212, 191, 0.14)' : 'rgba(13, 148, 136, 0.13)'}
              />
              {/* 90th-95th Percentile Outer Tail Band */}
              <path
                d={paths.poly95}
                fill={isDark ? 'rgba(45, 212, 191, 0.06)' : 'rgba(13, 148, 136, 0.06)'}
              />
              {/* Crisp Stepped q95 Ceiling Line */}
              <path
                d={paths.band95Top}
                fill="none"
                stroke={isDark ? 'rgba(45, 212, 191, 0.5)' : 'rgba(13, 148, 136, 0.45)'}
                strokeWidth="1.1"
                strokeDasharray="3 2"
              />
              <text
                x={padL + plotW + 6}
                y={wkValToY(data[15].q95) + 3}
                fill={t.forecastStroke}
                fontSize="9"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                q95={data[15].q95}
              </text>
            </g>
          )}

          {/* Weekly Naive Mean Reference Line (~1.224/wk) */}
          {showNaiveBaseline && (
            <g>
              <line
                x1={padL}
                y1={wkValToY(19.59 / 16)}
                x2={padL + plotW}
                y2={wkValToY(19.59 / 16)}
                stroke={t.naiveStroke}
                strokeWidth="1.3"
                strokeDasharray="5 4"
              />
              <text
                x={padL + plotW + 6}
                y={wkValToY(19.59 / 16) + 3}
                fill={t.naiveStroke}
                fontSize="9"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                μ=1.22
              </text>
            </g>
          )}

          {/* Weekly Recorded Call Click Bars */}
          {data.map((d, i) => {
            const xCenter = idxToX(i);
            const barW = Math.min(24, colW * 0.52);
            const barH = (d.actual / maxWeeklyY) * botH;
            const yTop = botY1 - barH;
            const isSpike = d.fold === 6;
            const isZeroRun = d.fold >= 9 && d.fold <= 12;

            return (
              <g key={`bar-${d.fold}`}>
                {d.actual > 0 ? (
                  <rect
                    x={xCenter - barW / 2}
                    y={yTop}
                    width={barW}
                    height={barH}
                    rx={2}
                    fill={
                      isSpike
                        ? t.spikeColor
                        : isDark
                        ? 'rgba(148, 163, 184, 0.45)'
                        : 'rgba(87, 83, 78, 0.35)'
                    }
                    stroke={
                      isSpike
                        ? t.spikeColor
                        : isDark
                        ? '#94A3B8'
                        : '#57534E'
                    }
                    strokeWidth={isSpike ? '1.5' : '1'}
                  />
                ) : (
                  /* Crisp zero-click baseline marker */
                  <rect
                    x={xCenter - barW / 2}
                    y={botY1 - 3}
                    width={barW}
                    height={3}
                    fill={isZeroRun ? t.amberColor : t.axisText}
                  />
                )}
              </g>
            );
          })}

          {/* Weekly 3-Source Forecast Line (lambda_hat_t) + Nodes */}
          <path
            d={paths.weeklyForecastLine}
            fill="none"
            stroke={t.forecastStroke}
            strokeWidth="2.3"
          />
          {data.map((d, i) => (
            <circle
              key={`wk-f-${d.fold}`}
              cx={idxToX(i)}
              cy={wkValToY(d.forecast)}
              r={3.2}
              fill={isDark ? '#0F141C' : '#FFFFFF'}
              stroke={t.forecastStroke}
              strokeWidth="2"
            />
          ))}

          {/* Sep 14 Outlier Annotation Punching Above q95 = 4 */}
          <g>
            <line
              x1={idxToX(5) + 14}
              y1={wkValToY(6) + 6}
              x2={idxToX(5) + 42}
              y2={wkValToY(6) + 6}
              stroke={t.spikeColor}
              strokeWidth="1.3"
            />
            <rect
              x={idxToX(5) + 44}
              y={wkValToY(6) - 9}
              width={225}
              height={32}
              rx={3}
              fill={isDark ? '#1E131A' : '#FFF1F2'}
              stroke={t.spikeColor}
              strokeWidth="1"
            />
            <text
              x={idxToX(5) + 52}
              y={wkValToY(6) + 4}
              fill={t.spikeColor}
              fontSize="9.5"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
              fontWeight="700"
            >
              6 recorded vs 1.52 forecast (p = 0.0048)
            </text>
            <text
              x={idxToX(5) + 52}
              y={wkValToY(6) + 16}
              fill={t.axisText}
              fontSize="8.5"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
            >
              Breaches Poisson q95 = 4 ceiling · 55.6% of MSE
            </text>
          </g>

          {/* Oct 5–26 Zero-Run Baseline Callout */}
          {showRegimes && (
            <text
              x={padL + 10 * colW}
              y={botY1 - 10}
              textAnchor="middle"
              fill={t.amberColor}
              fontSize="9"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
              fontWeight="700"
            >
              4× ZERO ACTUALS (ŷ = 1.52, 1.29, 0.98, 0.96)
            </text>
          )}

          {/* ============================================================== */}
          {/* SYNCHRONIZED HOVER CROSSHAIR ACROSS BOTH DECKS                 */}
          {/* ============================================================== */}
          {activePoint && (
            <g pointerEvents="none">
              <line
                x1={idxToX(activePoint.idx)}
                y1={topY0}
                x2={idxToX(activePoint.idx)}
                y2={botY1}
                stroke={isDark ? '#38BDF8' : '#0284C7'}
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              {/* Highlight rings on active week */}
              <circle
                cx={idxToX(activePoint.idx)}
                cy={cumValToY(activePoint.cumActual)}
                r={5.5}
                fill="none"
                stroke={isDark ? '#38BDF8' : '#0284C7'}
                strokeWidth="1.8"
              />
              <circle
                cx={idxToX(activePoint.idx)}
                cy={cumValToY(activePoint.cumForecast)}
                r={5.5}
                fill="none"
                stroke={t.forecastStroke}
                strokeWidth="1.8"
              />
              <circle
                cx={idxToX(activePoint.idx)}
                cy={wkValToY(activePoint.forecast)}
                r={5.5}
                fill="none"
                stroke={t.forecastStroke}
                strokeWidth="1.8"
              />
            </g>
          )}

          {/* Shared X-Axis Week Labels (Aug 10 .. Nov 23) */}
          {data.map((d, i) => {
            const isSelected = activePoint && activePoint.idx === i;
            return (
              <g
                key={`xlab-${d.fold}`}
                onClick={() => setHoverIdx(i)}
                className="cursor-pointer"
              >
                <text
                  x={idxToX(i)}
                  y={botY1 + 18}
                  textAnchor="middle"
                  fill={
                    isSelected
                      ? isDark
                        ? '#38BDF8'
                        : '#0284C7'
                      : d.fold === 6
                      ? t.spikeColor
                      : t.axisText
                  }
                  fontSize="9.5"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight={isSelected || d.fold === 6 ? '700' : '500'}
                >
                  {d.date}
                </text>
                <text
                  x={idxToX(i)}
                  y={botY1 + 31}
                  textAnchor="middle"
                  fill={t.axisText}
                  fontSize="8.5"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  opacity={0.75}
                >
                  W{d.fold}
                </text>
              </g>
            );
          })}

          {/* Y-Axis Titles */}
          <text
            transform={`translate(18, ${topY0 + topH / 2}) rotate(-90)`}
            textAnchor="middle"
            fill={t.axisText}
            fontSize="9.5"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            CUMULATIVE CLICKS
          </text>
          <text
            transform={`translate(18, ${botY0 + botH / 2}) rotate(-90)`}
            textAnchor="middle"
            fill={t.axisText}
            fontSize="9.5"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            WEEKLY CLICKS
          </text>
        </svg>
      </div>

      {/* Bottom Figure Legend & Statistical Note */}
      <div className={`px-5 py-3.5 border-t ${t.hairline} ${isDark ? 'bg-[#0B0F17]' : 'bg-[#F4F3EF]'} flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs font-mono`}>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 inline-block" style={{ backgroundColor: t.actualStroke }} />
            Recorded Clicks (yₜ)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 inline-block" style={{ backgroundColor: t.forecastStroke }} />
            3-Source L2 Poisson (λ̂ₜ)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-2.5 rounded-xs inline-block bg-teal-500/25 border border-teal-500/50" />
            Discrete [q10, q90] &amp; q95
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0 border-t-2 border-dashed inline-block" style={{ borderColor: t.naiveStroke }} />
            Expanding Historical Mean (1.22/wk)
          </span>
        </div>

        <div className={`${t.muted} text-[11px]`}>
          Note: Unrounded 16-week cumulative model expectation is <strong className={isDark ? 'text-slate-200' : 'text-stone-800'}>20.97</strong> (sum of 2-decimal weekly table values = 20.99) vs. <strong className={isDark ? 'text-slate-200' : 'text-stone-800'}>21</strong> recorded.
        </div>
      </div>
    </section>
  );
}

// ============================================================================
// MAIN PUBLICATION SHELL — STAKEOUT INTELLIGENCE BRIEFING SI-004
// ============================================================================

export function Si004WalkForward() {
  const data = useMemo(() => buildEnrichedDataset(), []);
  return <WalkForwardFigure data={data} isDark />;
}
export function Si004DualDeck() {
  const data = useMemo(() => buildEnrichedDataset(), []);
  return <DualDeckConvergenceFigure data={data} isDark />;
}
