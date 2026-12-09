import { db, Prisma } from '@stakeout/db';
import { clientMerges } from './clients';
import { clientKey, clientName } from './clientNames';
import { aiForecastObservation } from './aiForecast';
import { localRankOf } from './localRank';
import { buildClientKeywordForecast, type ClientKeywordForecastScope } from './clientKeywordForecast';
import {
  belongsToForecastMarket, FORECAST_SURFACES, pointInForecastMarket,
  type MarketForecastOptions,
} from './clientKeywordForecastScope';

const MAX_SOURCE_SCANS = 2000;
const MAX_DISCOVERY_SCANS = 5000;
const scanSelect = {
  id: true, userId: true, keyword: true, targetBusiness: true, targetType: true,
  network: true, centerLat: true, centerLng: true, city: true, stateCode: true,
  gridSize: true, spacingKm: true, totalPins: true, completedPins: true, failedPins: true,
  status: true, completedAt: true, trackAiOverviews: true,
  targetKgmid: true, targetPlaceId: true, targetDomain: true,
} as const;
const pinSelect = {
  id: true, rowIdx: true, colIdx: true, lat: true, lng: true, rankFound: true,
  hasAiOverview: true, targetCitedInAi: true, proxyMeta: true, insights: true,
} as const;
type ScanMetadata = Prisma.GridScanGetPayload<{ select: typeof scanSelect }>;
const metadataKeys = Object.keys(scanSelect) as (keyof ScanMetadata)[];
const sameRevision = (before: ScanMetadata, after: ScanMetadata) => metadataKeys.every(key => {
  const a = before[key], b = after[key];
  return (a instanceof Date ? a.getTime() : a) === (b instanceof Date ? b.getTime() : b);
});

export type ClientKeywordForecastOption = {
  scanId: string; clientKey: string; clientName: string; keyword: string; city: string;
  stateCode: string; targetType: string; network: string; gridSize: number; completedAt: string;
};

/** Discovery is owner-scoped and contains only completed scan labels, never pin receipts. */
export async function listClientKeywordForecastOptions(userId: string) {
  const [scans, merges] = await Promise.all([
    db.gridScan.findMany({
      where: { userId, targetType: { in: [...FORECAST_SURFACES] }, status: 'COMPLETED', failedPins: 0, completedAt: { lte: new Date() } },
      orderBy: [{ completedAt: 'desc' }, { id: 'asc' }], take: MAX_DISCOVERY_SCANS + 1, select: scanSelect,
    }),
    clientMerges(userId),
  ]);
  const groups = new Map<string, ClientKeywordForecastOption>();
  for (const scan of scans.slice(0, MAX_DISCOVERY_SCANS)) {
    if (!scan.completedAt || scan.completedPins !== scan.totalPins || !scan.totalPins) continue;
    const name = clientName(scan.targetBusiness, merges), key = clientKey(name);
    // A market label is a selector, not a geographic admission boundary. Nearby city labels
    // (for example an adjoining neighborhood) are pooled when inside the selected radius.
    const group = [key, clientKey(scan.keyword), clientKey(scan.city), clientKey(scan.stateCode), scan.targetType, scan.network].join('\u0000');
    if (!groups.has(group)) groups.set(group, {
      scanId: scan.id, clientKey: key, clientName: name, keyword: scan.keyword, city: scan.city,
      stateCode: scan.stateCode, targetType: scan.targetType, network: scan.network,
      gridSize: scan.gridSize, completedAt: scan.completedAt.toISOString(),
    });
  }
  return {
    options: [...groups.values()],
    notices: scans.length > MAX_DISCOVERY_SCANS ? ['The selector shows the latest 5,000 completed scans. A direct scan link can open an older market.'] : [],
  };
}

async function resolveMarket(scanId: string, userId: string, options: MarketForecastOptions) {
  const [anchor, merges] = await Promise.all([
    db.gridScan.findFirst({ where: { id: scanId, userId }, select: scanSelect }),
    clientMerges(userId),
  ]);
  if (!anchor) return { status: 'not_found' as const };
  if (!(FORECAST_SURFACES as readonly string[]).includes(anchor.targetType)) {
    return { status: 'unavailable' as const, reason: 'Forecasting is available for Google mobile search and Maps scans.' };
  }
  if (!['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(anchor.status)) {
    return { status: 'pending' as const, reason: 'The selected scan is still running. Its market report refreshes when capture finishes.' };
  }
  const asOf = new Date();
  const name = clientName(anchor.targetBusiness, merges);
  const key = clientKey(name);
  const aliases = [...new Set([anchor.targetBusiness, name, ...Object.keys(merges)]
    .filter(value => clientKey(clientName(value, merges)) === key).map(clientKey))];
  // Apply the client/keyword/market boundaries before the bound. An agency's other
  // clients or cities must not crowd the requested history out of the candidate set.
  const candidateIds = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "GridScan"
    WHERE "userId" = ${userId} AND "targetType" = ${anchor.targetType} AND network = ${anchor.network}
      AND status = 'COMPLETED' AND "failedPins" = 0 AND "totalPins" > 0 AND "completedPins" = "totalPins"
      AND "completedAt" >= ${options.windowDays > 0 ? new Date(asOf.getTime() - options.windowDays * 86400000) : new Date(0)} AND "completedAt" <= ${asOf}
      AND lower(btrim(regexp_replace(keyword, '[[:space:]]+', ' ', 'g'))) = ${clientKey(anchor.keyword)}
      AND lower(btrim(regexp_replace("targetBusiness", '[[:space:]]+', ' ', 'g'))) IN (${Prisma.join(aliases)})
      AND "centerLat" BETWEEN -90 AND 90 AND "centerLng" BETWEEN -180 AND 180
      AND 12742 * asin(sqrt(least(1.0, greatest(0.0,
        power(sin(radians("centerLat" - ${anchor.centerLat}) / 2), 2)
        + cos(radians(${anchor.centerLat})) * cos(radians("centerLat"))
        * power(sin(radians("centerLng" - ${anchor.centerLng}) / 2), 2)
      )))) <= ${options.radiusKm} + greatest(0, "gridSize" - 1) * greatest(0.0, "spacingKm") / sqrt(2.0)
    ORDER BY "completedAt" DESC, id ASC LIMIT ${MAX_SOURCE_SCANS + 1}`;
  const candidates = candidateIds.length ? await db.gridScan.findMany({
    where: { id: { in: candidateIds.slice(0, MAX_SOURCE_SCANS).map(scan => scan.id) }, userId },
    orderBy: [{ completedAt: 'desc' }, { id: 'asc' }], select: scanSelect,
  }) : [];
  const sources = candidates.filter(scan => belongsToForecastMarket(scan, anchor, userId, merges, options, asOf));
  const scope: ClientKeywordForecastScope = {
    anchorScanId: anchor.id, clientKey: clientKey(name), clientName: name, keyword: anchor.keyword,
    targetType: anchor.targetType, network: anchor.network,
    market: { centerLat: anchor.centerLat, centerLng: anchor.centerLng, radiusKm: options.radiusKm, cellSizeKm: 2, city: anchor.city, stateCode: anchor.stateCode },
  };
  return {
    status: 'ready' as const, scope, sources, asOf, anchor, merges,
    notices: candidateIds.length > MAX_SOURCE_SCANS ? ['This report uses the latest 2,000 completed scans matching this client, keyword, market and capture regime.'] : [],
  };
}

/** Current client/keyword market outlook, independent of scan schedule and grid shape.
 * No saved per-pin or same-grid forecasts are used in this aggregation.
 */
export async function readClientKeywordForecast(scanId: string, userId: string, options: MarketForecastOptions) {
  const market = await resolveMarket(scanId, userId, options);
  if (market.status !== 'ready') return market;
  if (!market.sources.length) return { status: 'unavailable' as const, reason: 'No fully completed scans match this client, keyword, market and capture surface in the selected window.' };
  const [freshAnchor, scans] = await Promise.all([
    db.gridScan.findFirst({ where: { id: scanId, userId }, select: scanSelect }),
    db.gridScan.findMany({
      where: { id: { in: market.sources.map(scan => scan.id) }, userId, status: 'COMPLETED', failedPins: 0 },
      select: { ...scanSelect, pins: { where: { status: 'COMPLETED' }, select: pinSelect } },
    }),
  ]);
  if (!freshAnchor) return { status: 'not_found' as const };
  if (!sameRevision(market.anchor, freshAnchor)) return { status: 'pending' as const, reason: 'The selected scan changed while loading. Refreshing the report scope.' };
  const revisions = new Map(market.sources.map(scan => [scan.id, scan]));
  const captured = scans.filter(scan => {
    const before = revisions.get(scan.id);
    return before && sameRevision(before, scan)
      && belongsToForecastMarket(scan, freshAnchor, userId, market.merges, options, market.asOf)
      && scan.pins.length === scan.totalPins;
  })
    .map(scan => ({ ...scan, completedAt: scan.completedAt! }));
  const report = buildClientKeywordForecast(market.scope, captured);
  if (!report.pooling.pinCaptureCount) return { status: 'unavailable' as const, reason: 'These scans have no completed points inside the selected market radius.' };
  const notices = [...market.notices];
  if (captured.length !== market.sources.length) notices.push('A scan changed while loading or has incomplete stored receipts and was excluded.');
  return { status: 'ready' as const, report, notices };
}

/** Evidence is fetched only on demand, and source membership is rechecked server-side.
 * Only customer-safe fields leave this route. Storage paths and device metadata stay private.
 */
export async function readClientKeywordForecastEvidence(scanId: string, sourceScanId: string, userId: string, options: MarketForecastOptions) {
  const market = await resolveMarket(scanId, userId, options);
  if (market.status !== 'ready') return market;
  const before = market.sources.find(scan => scan.id === sourceScanId);
  if (!before) return { status: 'not_found' as const };
  const [freshAnchor, source] = await Promise.all([
    db.gridScan.findFirst({ where: { id: scanId, userId }, select: scanSelect }),
    db.gridScan.findFirst({
      where: { id: sourceScanId, userId, status: 'COMPLETED', failedPins: 0 },
      select: { ...scanSelect, pins: { where: { status: 'COMPLETED' }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], select: { ...pinSelect, evidenceSha256: true, metaJsonUrl: true } } },
    }),
  ]);
  if (!freshAnchor || !sameRevision(market.anchor, freshAnchor)
    || !source?.completedAt || !sameRevision(before, source)
    || !belongsToForecastMarket(source, freshAnchor, userId, market.merges, options, market.asOf)
    || source.pins.length !== source.totalPins) return { status: 'not_found' as const };
  const aiSupported = source.trackAiOverviews && source.targetType !== 'mobile_maps';
  const points = source.pins.filter(pin => pointInForecastMarket(pin, market.scope.market, options.radiusKm)).map(pin => {
    const ai = aiForecastObservation(pin);
    return {
      id: pin.id, rowIdx: pin.rowIdx, colIdx: pin.colIdx, lat: pin.lat, lng: pin.lng,
      rank: localRankOf(pin.proxyMeta, pin.rankFound),
      aioTriggered: aiSupported ? pin.hasAiOverview : null,
      aiVisible: !aiSupported ? null : ai.values.trigger === false ? false : ai.values.visible,
      // Scan completion is not the time this individual receipt was captured.
      capturedAt: null, scanCompletedAt: source.completedAt!.toISOString(), evidenceSha256: pin.evidenceSha256,
      rawJsonUrl: pin.metaJsonUrl ? '/api/proof/' + encodeURIComponent(pin.id) + '?kind=meta&format=receipt' : null,
    };
  });
  return { status: 'ready' as const, scanId: source.id, scanCompletedAt: source.completedAt.toISOString(), points };
}
