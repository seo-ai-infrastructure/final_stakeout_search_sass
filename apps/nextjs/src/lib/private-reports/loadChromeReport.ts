import 'server-only';
import { withoutFlags } from '@stakeout/core/aiFlags';
import { db } from '@stakeout/db';
import { swapName } from '@stakeout/core/clientNames';
import { scanPageReport } from '@/lib/reports';
import type { PrivateReportConfig } from '@/lib/privateReportAccess';
import { mapPrivateChromeReport, type ChromeReportInput } from './mapChromeReport';
import { buildChromeBasemap } from './chromeBasemap';
import { fitsSavedChromeBasemap, SAVED_CHROME_MAP_PROJECTION } from './mapProjection';
import { assetDataUrl, chromeReportAsset } from './chromeReportAssets';

/** Requires a verified account scope or a verified share grant for this scan. */
export async function loadPrivateChromeReport(scope: PrivateReportConfig, customer = false, shareToken?: string) {
  const grant = shareToken ? { shareToken } : {};
  const [report, rawRows] = await Promise.all([
    scanPageReport({ id: scope.scanId, userId: scope.ownerId, ...grant }, { admin: !customer && !shareToken, hydrateCensus: customer }),
    db.gridPin.findMany({
      where: { scanId: scope.scanId, scan: { userId: scope.ownerId, ...grant } },
      select: { id: true, rowIdx: true, colIdx: true, zip: true, topCompetitors: true, census: true, videoUrl: true, metaJsonUrl: true, dumpsTarUrl: true, proxyMeta: true, insights: true, startedAt: true, updatedAt: true },
    }),
  ]);
  if (report.targetType !== 'mobile_chrome') throw new Error('Private report requires a Chrome scan');
  const flags = 'aiFlags' in report && report.aiFlags.shown;
  // The raw rows carry the name on the phone's screen: the same name as the report's from here on.
  const former = 'recordedBusiness' in report ? report.recordedBusiness : undefined;
  const oneName = <T,>(value: T): T => former ? swapName(value, former, report.targetBusiness) : value;
  const census = new Map(report.pins.map(p => [p.id, 'census' in p ? p.census : null] as const));
  const detailRows = rawRows.map(row => ({
    ...oneName(flags ? row : withoutFlags(row)), census: census.get(row.id) ?? row.census,
    ...(customer ? {dumpsTarUrl:null} : {}),
  }));
  const sourceUrl = `https://www.stakeoutsearch.com/scans/${encodeURIComponent(scope.scanId)}`;
  let basemap = await buildChromeBasemap(report.pins, {
    center: { lat: report.centerLat, lng: report.centerLng },
    surround:customer,
    allowExternalRequests: process.env.PRIVATE_CHROME_EXTERNAL_BASEMAPS === 'true',
  });
  if (basemap.status === 'unavailable' && fitsSavedChromeBasemap(report.pins)) {
    basemap = {
      dataUrl: assetDataUrl(await chromeReportAsset('basemap.webp'), 'image/webp'), projection: SAVED_CHROME_MAP_PROJECTION,
      status: 'available', message: 'Saved basemap for this area.',
      attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright',
    };
  }
  const result = mapPrivateChromeReport(report as ChromeReportInput, detailRows, {
    projection: basemap.projection, sourceUrl,
    evidenceUrl: pinId => `${sourceUrl}?tab=evidence&pin=${encodeURIComponent(pinId)}`,
    timeZone: 'America/New_York',
  });
  const metadata = { status: basemap.status, message: basemap.message, attribution: basemap.attribution, attributionUrl: basemap.attributionUrl };
  return { ...result, recordedBusiness: former, data: { ...result.data, basemap: metadata }, detailRows, flags, basemap, projection: basemap.projection };
}
