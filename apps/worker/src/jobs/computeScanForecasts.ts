import crypto from 'node:crypto';
import { db, Prisma } from '@stakeout/db';

export interface CompletedPinObservation {
  rowIdx: number;
  colIdx: number;
  lat: number;
  lng: number;
  gridPinId: string;
  rank: number | null;
  isTop3: boolean;
  aioTriggered: boolean;
  aiPosition: number | null;
  oneBoxTriggered: boolean;
  geotargetScore?: number;
  schemaScore?: number;
  proximityScore?: number;
  jsonFile: string | null;
  evidenceSha256?: string | null;
  deviceId?: string;
  carrier?: string;
  capturedAt?: string;
  rawJsonUrl?: string;
  rawPayloadForHash?: unknown;
}

export interface CompletedScanPayload {
  userId: string;
  campaignId: string;
  scanId: string;
  keyword: string;
  targetBusiness: string;
  surface: string;
  intent: string;
  asOfTimestamp: Date;
  horizonDays?: number;
  pins: CompletedPinObservation[];
}

interface PriorHyperparameters {
  alpha0: number;
  beta0: number;
  n0: number;
  priorSurfaceLabel: string;
}

const UNRANKED_SENTINEL = 21;

function sha256Hex(input: unknown): string {
  const serialized = typeof input === 'string' ? input : JSON.stringify(input ?? {});
  return crypto.createHash('sha256').update(serialized).digest('hex');
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function quantileSorted(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * clamp01(q);
  const base = Math.floor(pos);
  const rest = pos - base;
  const lower = sorted[base];
  const upper = sorted[Math.min(base + 1, sorted.length - 1)];
  return lower + rest * (upper - lower);
}

function normalQuantile(p: number): number {
  const clamped = Math.max(1e-6, Math.min(1 - 1e-6, p));
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0, -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0, 3.754408661907416e0];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (clamped < plow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (clamped > phigh) {
    const q = Math.sqrt(-2 * Math.log(1 - clamped));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = clamped - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

async function resolvePriorPool(userId: string, surface: string, intent: string, asOfTimestamp: Date, horizonDays: number): Promise<PriorHyperparameters> {
  const n0 = 8;
  const label = `${intent.replace(/_/g, ' ')} prior`;
  const priorRows = await db.forecast.findMany({
    where: { userId, rowIdx: -1, colIdx: -1, horizonDays, asOfTimestamp: { lt: asOfTimestamp }, modelVersion: 'v1-gamma-poisson' },
    orderBy: { asOfTimestamp: 'desc' },
    take: 100,
    select: { soLvQ50: true, features: true },
  });
  const matchingRates: number[] = [];
  for (const row of priorRows) {
    const feat = (row.features ?? {}) as Record<string, unknown>;
    if (feat.surface === surface && feat.intent === intent && typeof row.soLvQ50 === 'number') {
      matchingRates.push(clamp01(row.soLvQ50 / 100));
    }
  }
  const priorMeanRate = matchingRates.length > 0 ? matchingRates.reduce((acc, v) => acc + v, 0) / matchingRates.length : 0.35;
  const beta0 = n0;
  const alpha0 = Math.max(0.25, priorMeanRate * beta0);
  return { alpha0, beta0, n0, priorSurfaceLabel: label };
}

function rankTopDrivers(pins: CompletedPinObservation[]): string[] {
  if (!pins.length) return ['geotarget consistency', 'schema alignment', 'proximity authority'];
  const avgGeo = pins.reduce((sum, p) => sum + (p.geotargetScore ?? 0.65), 0) / pins.length;
  const avgSchema = pins.reduce((sum, p) => sum + (p.schemaScore ?? 0.6), 0) / pins.length;
  const avgProx = pins.reduce((sum, p) => sum + (p.proximityScore ?? 0.7), 0) / pins.length;
  const scored = [
    { label: 'geotarget consistency', score: avgGeo },
    { label: 'schema alignment', score: avgSchema },
    { label: 'proximity authority', score: avgProx },
  ];
  return scored.sort((a, b) => b.score - a.score).map((s) => s.label);
}

export async function computeAndPersistScanForecasts(payload: CompletedScanPayload) {
  const { userId, campaignId, scanId, keyword, targetBusiness, surface, intent, asOfTimestamp, horizonDays = 7, pins } = payload;
  if (!pins.length) throw new Error('No local-rank observations');

  const prior = await resolvePriorPool(userId, surface, intent, asOfTimestamp, horizonDays);
  const priorScanCount = await db.forecast.count({
    where: { userId, campaignId, keyword, horizonDays, rowIdx: -1, colIdx: -1, asOfTimestamp: { lt: asOfTimestamp } },
  });
  const k = priorScanCount + 1;
  const shrinkageWeight = Number((prior.n0 / (prior.n0 + k)).toFixed(4));
  const pinCount = pins.length;
  const top3HitsInScan = pins.filter((p) => p.isTop3 || (p.rank !== null && p.rank >= 1 && p.rank <= 3)).length;
  const observedTop3Rate = top3HitsInScan / pinCount;
  const priorCumulativeHits = priorScanCount * (prior.alpha0 / prior.beta0);
  const cumulativeHits = priorCumulativeHits + observedTop3Rate;
  const alphaPost = prior.alpha0 + cumulativeHits;
  const betaPost = prior.beta0 + k;
  const postMeanRate = clamp01(alphaPost / betaPost);
  const postRateStd = Math.sqrt(alphaPost) / betaPost;
  const soLvQ50 = Number((postMeanRate * 100).toFixed(2));
  const soLvQ10 = Number((clamp01(postMeanRate + normalQuantile(0.1) * postRateStd) * 100).toFixed(2));
  const soLvQ90 = Number((clamp01(postMeanRate + normalQuantile(0.9) * postRateStd) * 100).toFixed(2));
  const baselineSoLv = Number((observedTop3Rate * 100).toFixed(2));

  const prevRollup = await db.forecast.findFirst({
    where: { userId, campaignId, keyword, horizonDays, rowIdx: -1, colIdx: -1, asOfTimestamp: { lt: asOfTimestamp } },
    orderBy: { asOfTimestamp: 'desc' },
    select: { soLvQ50: true, shrinkageWeight: true },
  });

  let uncertaintyReason: string | null = null;
  if (prevRollup && typeof prevRollup.soLvQ50 === 'number') {
    const prevRate = prevRollup.soLvQ50 / 100;
    const approxHalfWidth = 1.96 * Math.sqrt(Math.max(0.01, prevRate * (1 - prevRate)) / Math.max(1, pinCount)) * 100;
    const lower95 = prevRollup.soLvQ50 - approxHalfWidth;
    const upper95 = prevRollup.soLvQ50 + approxHalfWidth;
    if (baselineSoLv < lower95 || baselineSoLv > upper95) {
      const aioCount = pins.filter((p) => p.aioTriggered).length;
      uncertaintyReason = aioCount / pinCount >= 0.5 ? 'AIO pack displacement shift' : 'Observed scan outside 95% predictive interval';
    }
  }

  const topDrivers = rankTopDrivers(pins);
  const rankedValues = pins.map((p) => (p.rank !== null && p.rank > 0 ? p.rank : UNRANKED_SENTINEL)).sort((a, b) => a - b);
  const gridRankQ10 = Math.round(quantileSorted(rankedValues, 0.1) ?? UNRANKED_SENTINEL);
  const gridRankQ50 = Math.round(quantileSorted(rankedValues, 0.5) ?? UNRANKED_SENTINEL);
  const gridRankQ90 = Math.round(quantileSorted(rankedValues, 0.9) ?? UNRANKED_SENTINEL);
  const gridBaselineRank = Number((rankedValues.reduce((a, b) => a + b, 0) / rankedValues.length).toFixed(2));
  const aioProb = Number((pins.filter((p) => p.aioTriggered).length / pinCount).toFixed(4));
  const oneBoxProb = Number((pins.filter((p) => p.oneBoxTriggered).length / pinCount).toFixed(4));
  const competitorBreakoutProb = Number(clamp01(1 - postMeanRate * 0.65 + (1 - shrinkageWeight) * 0.1).toFixed(4));
  const centroidLat = pins.reduce((s, p) => s + p.lat, 0) / pinCount;
  const centroidLng = pins.reduce((s, p) => s + p.lng, 0) / pinCount;

  const rollupReceiptLineage = {
    scanId,
    gridPinId: 'GRID_ROLLUP',
    pinCount,
    pinIds: pins.map((p) => p.gridPinId),
    jsonFile: null,
    sha256: sha256Hex(pins.map((p) => ({ id: p.gridPinId, rank: p.rank, aio: p.aioTriggered }))),
  };

  const upsertOps = [
    ...pins.map((pin) => {
      const pinHit = pin.isTop3 || (pin.rank !== null && pin.rank >= 1 && pin.rank <= 3) ? 1 : 0;
      const pinRate = clamp01(shrinkageWeight * postMeanRate + (1 - shrinkageWeight) * pinHit);
      const pinSoLv = Number((pinRate * 100).toFixed(2));
      const pinBaselineRank = pin.rank !== null && pin.rank > 0 ? pin.rank : UNRANKED_SENTINEL;
      const pinRankQ50 = Math.max(1, Math.round(shrinkageWeight * gridRankQ50 + (1 - shrinkageWeight) * pinBaselineRank));
      const pinRankQ10 = Math.max(1, Math.min(pinRankQ50, pinRankQ50 - 1));
      const pinRankQ90 = Math.min(UNRANKED_SENTINEL, Math.max(pinRankQ50, pinRankQ50 + 2));
      const lineage = {
        scanId,
        gridPinId: pin.gridPinId,
        jsonFile: pin.jsonFile,
        evidenceSha256: pin.evidenceSha256 ?? null,
        capturedAt: pin.capturedAt ?? asOfTimestamp.toISOString(),
        rawJsonUrl: pin.rawJsonUrl ?? null,
        sha256: sha256Hex(pin.rawPayloadForHash ?? pin),
      };
      const data = {
        userId, scanId, campaignId, keyword, targetBusiness,
        rowIdx: pin.rowIdx, colIdx: pin.colIdx, lat: pin.lat, lng: pin.lng,
        horizonDays, asOfTimestamp,
        features: { surface, intent, observedRank: pin.rank, observedAioTriggered: pin.aioTriggered, observedAiPosition: pin.aiPosition, alphaPost: Number(alphaPost.toFixed(4)), betaPost: Number(betaPost.toFixed(4)) } as Prisma.InputJsonValue,
        receiptLineage: lineage as Prisma.InputJsonValue,
        rankQ10: pinRankQ10, rankQ50: pinRankQ50, rankQ90: pinRankQ90,
        soLvQ10: Number((clamp01(pinRate - 0.15) * 100).toFixed(2)),
        soLvQ50: pinSoLv,
        soLvQ90: Number((clamp01(pinRate + 0.15) * 100).toFixed(2)),
        aioProb: pin.aioTriggered ? 1 : aioProb,
        oneBoxProb: pin.oneBoxTriggered ? 1 : oneBoxProb,
        competitorBreakoutProb,
        topDrivers: topDrivers as Prisma.InputJsonValue,
        baselineMethod: 'rolling_pin_observation',
        baselineRank: pin.rank,
        baselineSoLv: pinHit * 100,
        scanCountInPool: k,
        shrinkageWeight,
        priorSurfaceLabel: prior.priorSurfaceLabel,
        uncertaintyReason,
        modelVersion: 'v1-gamma-poisson',
      };
      return db.forecast.upsert({
        where: { scanId_keyword_rowIdx_colIdx_horizonDays: { scanId, keyword, rowIdx: pin.rowIdx, colIdx: pin.colIdx, horizonDays } },
        update: data,
        create: data,
      });
    }),
    db.forecast.upsert({
      where: { scanId_keyword_rowIdx_colIdx_horizonDays: { scanId, keyword, rowIdx: -1, colIdx: -1, horizonDays } },
      update: {
        userId, scanId, campaignId, keyword, targetBusiness,
        rowIdx: -1, colIdx: -1, lat: centroidLat, lng: centroidLng,
        horizonDays, asOfTimestamp,
        features: { surface, intent, pinCount, top3HitsInScan, alphaPost: Number(alphaPost.toFixed(4)), betaPost: Number(betaPost.toFixed(4)) } as Prisma.InputJsonValue,
        receiptLineage: rollupReceiptLineage as Prisma.InputJsonValue,
        rankQ10: gridRankQ10, rankQ50: gridRankQ50, rankQ90: gridRankQ90,
        soLvQ10, soLvQ50, soLvQ90,
        aioProb, oneBoxProb, competitorBreakoutProb,
        topDrivers: topDrivers as Prisma.InputJsonValue,
        baselineMethod: 'rolling_grid_top3_share',
        baselineRank: gridBaselineRank,
        baselineSoLv,
        scanCountInPool: k,
        shrinkageWeight,
        priorSurfaceLabel: prior.priorSurfaceLabel,
        uncertaintyReason,
        modelVersion: 'v1-gamma-poisson',
      },
      create: {
        userId, scanId, campaignId, keyword, targetBusiness,
        rowIdx: -1, colIdx: -1, lat: centroidLat, lng: centroidLng,
        horizonDays, asOfTimestamp,
        features: { surface, intent, pinCount, top3HitsInScan, alphaPost: Number(alphaPost.toFixed(4)), betaPost: Number(betaPost.toFixed(4)) } as Prisma.InputJsonValue,
        receiptLineage: rollupReceiptLineage as Prisma.InputJsonValue,
        rankQ10: gridRankQ10, rankQ50: gridRankQ50, rankQ90: gridRankQ90,
        soLvQ10, soLvQ50, soLvQ90,
        aioProb, oneBoxProb, competitorBreakoutProb,
        topDrivers: topDrivers as Prisma.InputJsonValue,
        baselineMethod: 'rolling_grid_top3_share',
        baselineRank: gridBaselineRank,
        baselineSoLv,
        scanCountInPool: k,
        shrinkageWeight,
        priorSurfaceLabel: prior.priorSurfaceLabel,
        uncertaintyReason,
        modelVersion: 'v1-gamma-poisson',
      },
    }),
  ];

  await db.$transaction(upsertOps);
  return { upsertedCount: upsertOps.length, shrinkageWeight, scanCountInPool: k, soLvQ50, baselineSoLv, uncertaintyReason };
}

/** Generate 7d, 14d, and 30d forecasts for a completed scan. */
export async function computeAndPersistMultiHorizonForecasts(
  payload: Omit<CompletedScanPayload, 'horizonDays'>
) {
  const horizons = [7, 14, 30];
  const results = [];
  for (const horizonDays of horizons) {
    const result = await computeAndPersistScanForecasts({ ...payload, horizonDays });
    results.push({ horizonDays, ...result });
  }
  return results;
}
