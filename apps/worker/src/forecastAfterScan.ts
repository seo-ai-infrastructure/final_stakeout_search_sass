// apps/worker/src/forecastAfterScan.ts
// Lightweight, receipt-backed forecast generation after a GridScan completes.
// Writes one Forecast row per pin with feature snapshot + lineage so UI/MCP can deep-link to MP4s.

import { db as prisma } from "@stakeout/db";

// The separate Forecast model is not yet part of the generated schema or migrated.
// Keep the placeholder predictor disabled until a real model and migration are ready.
type ForecastWriter = { create(input: { data: Record<string, unknown> }): Promise<unknown> };

export async function processForecastAfterScan(scanId: string) {
  const forecasts = (prisma as unknown as { forecast?: ForecastWriter }).forecast;
  if (!forecasts || process.env.FORECAST_ENABLED !== "true") return;
  const scan = await prisma.gridScan.findUnique({
    where: { id: scanId },
    include: { pins: true },
  });
  if (!scan || scan.status !== "COMPLETED") return;

  for (const pin of scan.pins) {
    if (pin.status !== "COMPLETED") continue;

    const history = await prisma.gridPin.findMany({
      where: {
        scan: { campaignId: scan.campaignId, keyword: scan.keyword },
        rowIdx: pin.rowIdx,
        colIdx: pin.colIdx,
        status: "COMPLETED",
      },
      orderBy: { updatedAt: "asc" },
      take: 30,
      include: { scan: { select: { id: true, completedAt: true } } },
    });

    const features = buildFeatures(history, pin, scan);
    const prediction = lightweightPredict(features); // placeholder; replace with real model later
    const baseline = rollingMedian(history);

    await forecasts.create({
      data: {
        userId: scan.userId,
        scanId: scan.id,
        campaignId: scan.campaignId,
        keyword: scan.keyword,
        targetBusiness: scan.targetBusiness,
        rowIdx: pin.rowIdx,
        colIdx: pin.colIdx,
        lat: pin.lat,
        lng: pin.lng,
        horizonDays: 7,
        asOfTimestamp: scan.completedAt ?? new Date(),
        features,
        receiptLineage: {
          scanIds: history.map((h) => h.scanId),
          pinIds: history.map((h) => h.id),
          evidenceSha256s: history.map((h) => h.evidenceSha256).filter(Boolean),
        },
        rankQ10: prediction.rankQ10,
        rankQ50: prediction.rankQ50,
        rankQ90: prediction.rankQ90,
        soLvQ50: prediction.soLvQ50,
        aioProb: prediction.aioProb,
        oneBoxProb: prediction.oneBoxProb,
        competitorBreakoutProb: prediction.breakoutProb,
        topDrivers: prediction.drivers,
        baselineMethod: "rolling_median_last_5",
        baselineRank: baseline.rank,
        baselineSoLv: baseline.soLv,
        uncertaintyReason: history.length < 5 ? "low_scan_count" : null,
        modelVersion: "v1-quantile",
      },
    });
  }
}

function buildFeatures(history: any[], pin: any, scan: any) {
  const ranks = history.map((h) => h.rankFound).filter((r): r is number => r != null);
  const aioRate = history.filter((h) => h.hasAiOverview).length / Math.max(history.length, 1);
  return {
    rank_current: pin.rankFound,
    so_lv_current: scan.solv,
    aio_present: pin.hasAiOverview,
    aio_cited_us: pin.targetCitedInAi,
    scans_in_window: history.length,
    neighbor_avg_rank: null, // fill from spatial join later
    hour_of_day: (scan.completedAt ?? new Date()).getUTCHours(),
    day_of_week: (scan.completedAt ?? new Date()).getUTCDay(),
    aio_rate_history: aioRate,
    rank_history: ranks.slice(-5),
  };
}

function lightweightPredict(features: any) {
  // Placeholder: replace with quantile regression / light GBM once enough pooled data exists.
  // For now emit a conservative band around current rank.
  const r = features.rank_current ?? 10;
  return {
    rankQ10: Math.max(1, r - 2),
    rankQ50: r,
    rankQ90: r + 3,
    soLvQ50: features.so_lv_current,
    aioProb: features.aio_rate_history,
    oneBoxProb: 0.1,
    breakoutProb: 0.2,
    drivers: [{ feature: "rank_current", contribution: 0.6 }],
  };
}

function rollingMedian(history: any[]) {
  const ranks = history.map((h) => h.rankFound).filter((r): r is number => r != null);
  if (!ranks.length) return { rank: null, soLv: null };
  const sorted = [...ranks].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    rank: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    soLv: null,
  };
}
