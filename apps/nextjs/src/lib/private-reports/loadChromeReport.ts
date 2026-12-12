import 'server-only';
import { db } from '@stakeout/db';
import { scanPageReport } from '@/lib/reports';
import type { PrivateReportConfig } from '@/lib/privateReportAccess';
import { mapPrivateChromeReport, type ChromeReportInput, type MapProjection } from './mapChromeReport';

// Extent of the unannotated geographic asset. No saved scan coordinates are stored in source.
export const BASEMAP_PROJECTION: MapProjection = {
  zoom: 13, pixelWidth: 1440, pixelHeight: 1000,
  worldPixelOrigin: { x: 570480, y: 877797 },
};

/** Use only after privateReportResponse authorizes the individual account. */
export async function loadPrivateChromeReport(scope: PrivateReportConfig) {
  const [report, detailRows] = await Promise.all([
    scanPageReport({ id: scope.scanId, userId: scope.ownerId }, { admin: true, hydrateCensus: false }),
    db.gridPin.findMany({
      where: { scanId: scope.scanId, scan: { userId: scope.ownerId } },
      select: { id: true, rowIdx: true, colIdx: true, videoUrl: true, metaJsonUrl: true, dumpsTarUrl: true, proxyMeta: true, insights: true, startedAt: true, updatedAt: true },
    }),
  ]);
  if (report.targetType !== 'mobile_chrome') throw new Error('Private report requires a Chrome scan');
  const sourceUrl = `https://www.stakeoutsearch.com/scans/${encodeURIComponent(scope.scanId)}`;
  const result = mapPrivateChromeReport(report as ChromeReportInput, detailRows, {
    projection: BASEMAP_PROJECTION, sourceUrl,
    evidenceUrl: pinId => `${sourceUrl}?tab=evidence&pin=${encodeURIComponent(pinId)}`,
    timeZone: 'America/New_York',
  });
  if (result.data.pins.some(pin => pin.xNormalized < 0 || pin.xNormalized > 1 || pin.yNormalized < 0 || pin.yNormalized > 1)) {
    throw new Error('Scan lies outside this report basemap');
  }
  return { ...result, detailRows };
}
