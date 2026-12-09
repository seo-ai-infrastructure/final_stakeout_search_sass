import { db } from '@stakeout/db';
import { FORECAST_SURFACES } from '@stakeout/core/forecastQueue';
import { aiPositionOf, localRankOf, noLocalResults, oneBoxOf } from '@stakeout/core/localRank';
import type { CompletedScanPayload } from './computeScanForecasts';

export async function loadForecastScan(scanId: string, completedAt?: string): Promise<CompletedScanPayload | null> {
  const scan = await db.gridScan.findUnique({
    where: { id: scanId },
    include: { pins: { where: { status: 'COMPLETED' }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } },
  });
  if (!scan || scan.status !== 'COMPLETED' || !scan.completedAt || scan.solv == null ||
      scan.failedPins !== 0 || scan.completedPins !== scan.totalPins || scan.pins.length !== scan.totalPins ||
      !FORECAST_SURFACES.includes(scan.targetType) ||
      (completedAt && scan.completedAt.toISOString() !== completedAt)) return null;

  // AIO-only pages have no local rank; do not turn them into rank 21 or Top-3 losses.
  const pins = scan.pins.filter(p => !noLocalResults(p.proxyMeta)).map(p => {
    const rank = localRankOf(p.proxyMeta, p.rankFound);
    const meta = (p.proxyMeta ?? {}) as Record<string, unknown>;
    const aiPosition = typeof meta.aiPosition === 'number' && Number.isFinite(meta.aiPosition) ? meta.aiPosition : aiPositionOf(p.proxyMeta, p.rankFound);
    return {
      rowIdx: p.rowIdx, colIdx: p.colIdx, lat: p.lat, lng: p.lng, gridPinId: p.id,
      rank, isTop3: rank != null && rank >= 1 && rank <= 3,
      aioTriggered: p.hasAiOverview, aiPosition: p.hasAiOverview ? aiPosition : null,
      oneBoxTriggered: oneBoxOf(p.proxyMeta, p.rankFound) !== null,
      jsonFile: p.metaJsonUrl ? p.metaJsonUrl.split('/').pop()?.split('?')[0] ?? null : null,
      evidenceSha256: p.evidenceSha256, capturedAt: p.updatedAt.toISOString(),
    };
  });
  if (!pins.length) return null;
  return {
    scanId: scan.id, userId: scan.userId, campaignId: scan.campaignId,
    keyword: scan.keyword, targetBusiness: scan.targetBusiness,
    surface: scan.targetType, intent: 'local_service',
    asOfTimestamp: scan.completedAt, pins,
  };
}
