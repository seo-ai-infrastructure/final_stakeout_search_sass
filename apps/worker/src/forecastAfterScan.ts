// apps/worker/src/forecastAfterScan.ts
// Writes pin-level Forecast rows + one grid-rollup row (rowIdx/colIdx = -1)
// after a GridScan completes. Receipt lineage is stored for deep-linking.

import { db as prisma } from "@stakeout/db";

export async function processForecastAfterScan(scanId: string) {
  const scan = await prisma.gridScan.findUnique({
    where: { id: scanId },
    include: { pins: true },
  });
  if (!scan || scan.status !== "COMPLETED") return;

  const completedPins = scan.pins.filter((p) => p.status === "COMPLETED");
  if (completedPins.length === 0) return;

  const asOf = scan.completedAt ?? new Date();
  let totalSoLv = 0;
  let pinCount = 0;

  for (const pin of completedPins) {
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

    const ranks = history.map((h) => h.rankFound).filter((r): r is number => r != null);
    const soLvRate = history.filter((h) => h.rankFound != null && h.rankFound <= 3).length / Math.max(history.length, 1);
    const baselineRank = ranks.length ? ranks.slice(-5).sort((a, b) => a - b)[Math.floor(ranks.length / 2)] : null;
    const baselineSoLv = soLvRate;

    const prediction = {
      rankQ10: ranks.length ? Math.min(...ranks) : pin.rankFound,
      rankQ50: pin.rankFound,
      rankQ90: ranks.length ? Math.max(...ranks) : pin.rankFound,
      soLvQ10: Math.max(0, soLvRate - 0.15),
      soLvQ50: soLvRate,
      soLvQ90: Math.min(1, soLvRate + 0.15),
      aioProb: history.filter((h) => h.hasAiOverview).length / Math.max(history.length, 1),
      oneBoxProb: 0,
      breakoutProb: 0,
      drivers: ["proximity", "reviews", "open_hours"],
    };

    totalSoLv += soLvRate;
    pinCount++;

    await prisma.forecast.upsert({
      where: {
        scanId_keyword_rowIdx_colIdx_horizonDays: {
          scanId: scan.id,
          keyword: scan.keyword,
          rowIdx: pin.rowIdx,
          colIdx: pin.colIdx,
          horizonDays: 7,
        },
      },
      create: {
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
        asOfTimestamp: asOf,
        features: { rank_current: pin.rankFound, history_len: history.length },
        receiptLineage: {
          scanIds: history.map((h) => h.scanId),
          pinIds: history.map((h) => h.id),
          evidenceSha256s: history.map((h) => h.evidenceSha256).filter(Boolean),
        },
        rankQ10: prediction.rankQ10,
        rankQ50: prediction.rankQ50,
        rankQ90: prediction.rankQ90,
        soLvQ10: prediction.soLvQ10,
        soLvQ50: prediction.soLvQ50,
        soLvQ90: prediction.soLvQ90,
        aioProb: prediction.aioProb,
        oneBoxProb: prediction.oneBoxProb,
        competitorBreakoutProb: prediction.breakoutProb,
        topDrivers: prediction.drivers,
        baselineMethod: "rolling_median_last_5",
        baselineRank,
        baselineSoLv,
        scanCountInPool: history.length,
        shrinkageWeight: Math.min(0.8, history.length / 10),
        priorSurfaceLabel: "local service prior",
        uncertaintyReason: history.length < 5 ? "low_scan_count" : null,
        modelVersion: "v1-gamma-poisson",
      },
      update: {},
    });
  }

  // Grid-wide rollup row for the top charts
  if (pinCount > 0) {
    const avgSoLv = totalSoLv / pinCount;
    await prisma.forecast.upsert({
      where: {
        scanId_keyword_rowIdx_colIdx_horizonDays: {
          scanId: scan.id,
          keyword: scan.keyword,
          rowIdx: -1,
          colIdx: -1,
          horizonDays: 7,
        },
      },
      create: {
        userId: scan.userId,
        scanId: scan.id,
        campaignId: scan.campaignId,
        keyword: scan.keyword,
        targetBusiness: scan.targetBusiness,
        rowIdx: -1,
        colIdx: -1,
        lat: scan.centerLat,
        lng: scan.centerLng,
        horizonDays: 7,
        asOfTimestamp: asOf,
        features: { pin_count: pinCount },
        receiptLineage: { type: "grid_rollup", scanId: scan.id },
        soLvQ10: Math.max(0, avgSoLv - 0.12),
        soLvQ50: avgSoLv,
        soLvQ90: Math.min(1, avgSoLv + 0.12),
        baselineSoLv: avgSoLv,
        scanCountInPool: pinCount,
        shrinkageWeight: 0.5,
        priorSurfaceLabel: "local service prior",
        modelVersion: "v1-gamma-poisson",
      },
      update: {},
    });
  }

  console.log("[forecast] wrote", pinCount, "pin rows + rollup for", scanId);
}
