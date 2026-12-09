// apps/worker/src/forecastAfterScan.ts
// Gamma-Poisson conjugate update + grid rollup after a completed scan.

import { db as prisma } from "@stakeout/db";
import { CONVERSATION_SURFACE } from "@stakeout/core/conversationCapture";

const N0 = 8; // prior strength in equivalent scans

export async function processForecastAfterScan(scanId: string) {
  const scan = await prisma.gridScan.findUnique({
    where: { id: scanId },
    include: { pins: true },
  });
  if (!scan || scan.status !== "COMPLETED" || scan.completedPins !== scan.totalPins || scan.targetType === CONVERSATION_SURFACE) return;

  const completedPins = scan.pins.filter((p) => p.status === "COMPLETED");
  if (completedPins.length === 0) return;

  const asOf = scan.completedAt ?? new Date();
  let totalSoLv = 0;
  let pinCount = 0;

  // Simple prior (can be replaced with a nightly pooled prior later)
  const alpha0 = 2;
  const beta0 = 5;

  for (const pin of completedPins) {
    const history = await prisma.gridPin.findMany({
      where: {
        scan: { userId: scan.userId, campaignId: scan.campaignId, keyword: scan.keyword, targetType: scan.targetType, status: "COMPLETED", completedAt: { lte: asOf } },
        rowIdx: pin.rowIdx,
        colIdx: pin.colIdx,
        lat: pin.lat,
        lng: pin.lng,
        status: "COMPLETED",
      },
      orderBy: { updatedAt: "asc" },
      take: 30,
      include: { scan: { select: { id: true, completedAt: true } } },
    });

    const k = history.length;
    const ySum = history.filter((h) => h.rankFound != null && h.rankFound <= 3).length;
    const alphaPost = alpha0 + ySum;
    const betaPost = beta0 + k;
    const mean = alphaPost / betaPost;
    const wPrior = N0 / (N0 + k);

    const ranks = history.map((h) => h.rankFound).filter((r): r is number => r != null);
    const rankQ50 = pin.rankFound ?? null;
    const rankQ10 = ranks.length ? Math.min(...ranks) : null;
    const rankQ90 = ranks.length ? Math.max(...ranks) : null;

    totalSoLv += mean;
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
        features: { k, ySum, alphaPost, betaPost },
        receiptLineage: {
          scanId: scan.id,
          gridPinId: pin.id,
          evidenceSha256: pin.evidenceSha256,
          videoUrl: pin.videoUrl,
        },
        rankQ10,
        rankQ50,
        rankQ90,
        soLvQ10: Math.max(0, mean - 0.15),
        soLvQ50: mean,
        soLvQ90: Math.min(1, mean + 0.15),
        aioProb: history.filter((h) => h.hasAiOverview).length / Math.max(k, 1),
        oneBoxProb: 0,
        competitorBreakoutProb: 0,
        topDrivers: ["proximity", "reviews", "open_hours"],
        baselineMethod: "rolling_median",
        baselineRank: ranks.length ? ranks.slice(-5).sort((a, b) => a - b)[Math.floor(ranks.length / 2)] : null,
        baselineSoLv: ySum / Math.max(k, 1),
        scanCountInPool: k,
        shrinkageWeight: wPrior,
        priorSurfaceLabel: "local service prior",
        uncertaintyReason: k < 3 ? "low_scan_count" : null,
        modelVersion: "v1-gamma-poisson",
      },
      update: {},
    });
  }

  if (pinCount > 0) {
    const avg = totalSoLv / pinCount;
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
        features: { pinCount },
        receiptLineage: { type: "grid_rollup", scanId: scan.id },
        soLvQ10: Math.max(0, avg - 0.12),
        soLvQ50: avg,
        soLvQ90: Math.min(1, avg + 0.12),
        baselineSoLv: avg,
        scanCountInPool: pinCount,
        shrinkageWeight: 0.5,
        priorSurfaceLabel: "local service prior",
        modelVersion: "v1-gamma-poisson",
      },
      update: {},
    });
  }

  console.log("[forecast] wrote", pinCount, "pins + rollup for", scanId);
}
