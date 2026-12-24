import { db, Prisma } from '@stakeout/db';
import { accountListings, clientMerges } from './clients';
import { scanPlace } from './grid';
import { branchReader, clientKey, clientName, listingKeys } from './clientNames';
import { aiForecastObservation } from './aiForecast';
import { localRankOf } from './localRank';
import { buildClientKeywordForecast, buildClientKeywordMomentum, type ClientKeywordForecastScope } from './clientKeywordForecast';
import {
  belongsToForecastMarket, FORECAST_SURFACES,
  type MarketForecastOptions,
} from './clientKeywordForecastScope';

const MAX_SOURCE_SCANS = 2000;
const MAX_DISCOVERY_SCANS = 5000;
const scanSelect = {
  id: true, userId: true, keyword: true, targetBusiness: true, targetType: true,
  network: true, centerLat: true, centerLng: true, city: true, stateCode: true,
  gridSize: true, spacingKm: true, totalPins: true, completedPins: true, failedPins: true,
  status: true, completedAt: true, trackAiOverviews: true,
  targetKgmid: true, targetPlaceId: true, targetDomain: true, shareToken: true,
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

/** One selector entry, and one market, for each branch of a client. */
const branchKey = (branch: { key: string; name: string }) => clientKey(branch.name) + '#' + branch.key;

/** Discovery is owner-scoped and contains only completed scan labels, never pin receipts. */
export async function listClientKeywordForecastOptions(userId: string) {
  const [scans, merges, known] = await Promise.all([
    db.gridScan.findMany({
      where: { userId, targetType: { in: [...FORECAST_SURFACES] }, status: 'COMPLETED', failedPins: 0, completedAt: { lte: new Date() } },
      orderBy: [{ completedAt: 'desc' }, { id: 'asc' }], take: MAX_DISCOVERY_SCANS + 1, select: scanSelect,
    }),
    clientMerges(userId),
    accountListings(userId),
  ]);
  const groups = new Map<string, ClientKeywordForecastOption>();
  const branchOf = branchReader(known, merges), placeOf = new Map(scans.map(scan => [scan.id, scanPlace(scan)]));
  for (const scan of scans.slice(0, MAX_DISCOVERY_SCANS)) {
    if (!scan.completedAt || scan.completedPins !== scan.totalPins || !scan.totalPins) continue;
    // One selector entry per listing and normalized keyword: a merged client has one for each branch.
    const branch = branchOf(scan), name = branch.name, key = branchKey(branch);
    const group = [key, clientKey(scan.keyword)].join('\u0000');
    if (!groups.has(group)) groups.set(group, {
      scanId: scan.id, clientKey: key, clientName: name, keyword: scan.keyword, city: scan.city,
      stateCode: scan.stateCode, targetType: scan.targetType, network: scan.network,
      gridSize: scan.gridSize, completedAt: scan.completedAt.toISOString(),
    });
  }
  // Branches of one name are told apart by where they were last scanned.
  const keysOf = new Map<string, Set<string>>();
  for (const option of groups.values()) keysOf.set(clientKey(option.clientName), (keysOf.get(clientKey(option.clientName)) ?? new Set()).add(option.clientKey));
  const places = new Map<string, string>();
  for (const option of groups.values()) if (!places.has(option.clientKey)) places.set(option.clientKey, placeOf.get(option.scanId)!);
  return {
    options: [...groups.values()].map(option => keysOf.get(clientKey(option.clientName))!.size > 1
      ? { ...option, clientName: [option.clientName, places.get(option.clientKey)].filter(Boolean).join(' · ') } : option),
    notices: scans.length > MAX_DISCOVERY_SCANS ? ['The selector shows the latest 5,000 completed scans. A direct scan link can open an older client and keyword.'] : [],
  };
}

async function resolveMarket(scanId: string, userId: string, options: MarketForecastOptions, sharedToken?:string) {
  const [anchor, merges, listings] = await Promise.all([
    db.gridScan.findFirst({ where: { id: scanId, userId, ...(sharedToken?{shareToken:sharedToken}:{}) }, select: scanSelect }),
    sharedToken?Promise.resolve({} as Record<string,string>):clientMerges(userId),
    sharedToken?null:accountListings(userId),
  ]);
  if (!anchor) return { status: 'not_found' as const };
  if (!['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(anchor.status)) {
    return { status: 'pending' as const, reason: 'The selected scan is still running. Its market report refreshes when capture finishes.' };
  }
  const asOf = new Date();
  const client = clientName(anchor.targetBusiness, merges);
  const key = clientKey(client);
  const aliases = [...new Set([anchor.targetBusiness, client, ...Object.keys(merges)]
    .filter(value => clientKey(clientName(value, merges)) === key).map(clientKey))];
  // Apply owner, client and exact keyword boundaries before the source count bound.
  const candidateIds = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "GridScan"
    WHERE "userId" = ${userId} AND "targetType" IN (${Prisma.join([...FORECAST_SURFACES])})
      AND status = 'COMPLETED' AND "failedPins" = 0 AND "totalPins" > 0 AND "completedPins" = "totalPins"
      AND "completedAt" >= ${options.windowDays > 0 ? new Date(asOf.getTime() - options.windowDays * 86400000) : new Date(0)} AND "completedAt" <= ${asOf}
      AND lower(btrim(regexp_replace(keyword, '[[:space:]]+', ' ', 'g'))) = ${clientKey(anchor.keyword)}
      AND lower(btrim(regexp_replace("targetBusiness", '[[:space:]]+', ' ', 'g'))) IN (${Prisma.join(aliases)})
      ${sharedToken?Prisma.sql`AND "shareToken" IS NOT NULL AND lower("targetBusiness") = lower(${anchor.targetBusiness})`:Prisma.empty}
    ORDER BY "completedAt" DESC, id ASC LIMIT ${MAX_SOURCE_SCANS + 1}`;
  const candidates = candidateIds.length ? await db.gridScan.findMany({
    where: { id: { in: candidateIds.slice(0, MAX_SOURCE_SCANS).map(scan => scan.id) }, userId, ...(sharedToken?{shareToken:{not:null}}:{}) },
    orderBy: [{ completedAt: 'desc' }, { id: 'asc' }], select: scanSelect,
  }) : [];
  // Which scans are of the anchor's own listing. (A shared report goes by the shared scans of its own name only.)
  const known = listings ?? [anchor, ...candidates], listing = listingKeys(known), branch = branchReader(known, merges)(anchor);
  const sources = candidates.filter(scan => belongsToForecastMarket(scan, anchor, userId, merges, options, asOf, listing) && (!sharedToken||(scan.shareToken && scan.targetBusiness.toLowerCase()===anchor.targetBusiness.toLowerCase())));
  const scope: ClientKeywordForecastScope = {
    anchorScanId: anchor.id, clientKey: branchKey(branch), clientName: branch.name, keyword: anchor.keyword,
    targetType: anchor.targetType, network: anchor.network,
    market: { centerLat: anchor.centerLat, centerLng: anchor.centerLng, radiusKm: null, cellSizeKm: 2, city: anchor.city, stateCode: anchor.stateCode },
  };
  return {
    status: 'ready' as const, scope, sources, asOf, anchor, merges, listing,
    notices: candidateIds.length > MAX_SOURCE_SCANS ? ['This report uses the latest 2,000 completed scans matching this client and keyword.'] : [],
  };
}

/** Current client/keyword market outlook, independent of scan schedule and grid shape.
 * No saved per-pin or same-grid forecasts are used in this aggregation.
 */
export async function readClientKeywordForecast(scanId: string, userId: string, options: MarketForecastOptions, reportOptions:{includeHistorical?:boolean;includeRoles?:boolean}={}) {
  const market = await resolveMarket(scanId, userId, options);
  if (market.status !== 'ready') return market;
  if (!market.sources.length) return { status: 'unavailable' as const, reason: 'No fully completed eligible scans match this client and keyword in the selected window.' };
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
      && belongsToForecastMarket(scan, freshAnchor, userId, market.merges, options, market.asOf, market.listing)
      && scan.pins.length === scan.totalPins;
  })
    .map(scan => ({ ...scan, completedAt: scan.completedAt! }));
  const report = buildClientKeywordForecast(market.scope, captured,reportOptions);
  if (!report.pooling.pinCaptureCount) return { status: 'unavailable' as const, reason: 'These scans have no completed points with valid geographic coordinates.' };
  const notices = [...market.notices];
  if (captured.length !== market.sources.length) notices.push('A scan changed while loading or has incomplete stored receipts and was excluded.');
  return { status: 'ready' as const, report, notices };
}

/** Visibility reports request only competitor history. A public request never enters the owner-only pool. */
export async function readVisibilityMomentum(scanId:string,userId:string,sharedToken?:string) {
  const options={windowDays:0},market=await resolveMarket(scanId,userId,options,sharedToken);
  if(market.status!=='ready')return market;
  if(!market.sources.length)return {status:'unavailable' as const,reason:'No fully completed eligible scans for this keyword.'};
  const revisions=new Map(market.sources.map(s=>[s.id,s]));
  const [anchor,scans]=await Promise.all([
    db.gridScan.findFirst({where:{id:scanId,userId,...(sharedToken?{shareToken:sharedToken}:{})},select:scanSelect}),
    db.gridScan.findMany({where:{id:{in:[...revisions.keys()]},userId,status:'COMPLETED',failedPins:0,...(sharedToken?{shareToken:{not:null}}:{})},select:{...scanSelect,pins:{where:{status:'COMPLETED'},select:pinSelect}}})
  ]);
  if(!anchor||!sameRevision(market.anchor,anchor))return {status:'not_found' as const};
  const captured=scans.filter(s=>{
    const before=revisions.get(s.id);
    return before&&sameRevision(before,s)&&belongsToForecastMarket(s,anchor,userId,market.merges,options,market.asOf,market.listing)&&s.pins.length===s.totalPins&&(!sharedToken||(s.shareToken&&s.targetBusiness.toLowerCase()===anchor.targetBusiness.toLowerCase()));
  }).map(s=>({...s,completedAt:s.completedAt!}));
  if(!captured.length)return {status:'unavailable' as const,reason:'No complete stored capture evidence is available.'};
  const report=buildClientKeywordMomentum(market.scope,captured);
  const byId=new Map(captured.map(s=>[s.id,s]));
  // Recheck every returned source and the anchor after calculation. Revocation must
  // never leave a private source in a public response, including aggregate charts.
  if(sharedToken){
    const ids=[...new Set([scanId,...report.sources.map(s=>s.id)])];
    const live=await db.gridScan.findMany({where:{id:{in:ids},userId,shareToken:{not:null}},select:scanSelect});
    const now=new Map(live.map(s=>[s.id,s]));
    const latestAnchor=now.get(scanId);
    if(!latestAnchor||latestAnchor.shareToken!==sharedToken||!sameRevision(anchor,latestAnchor)||report.sources.some(s=>{const a=byId.get(s.id),b=now.get(s.id);return !a||!b||!sameRevision(a,b);}))return {status:'not_found' as const};
  }
  return {status:'ready' as const,report:{...report,sources:report.sources.map(s=>({...s,link:sharedToken?'/share/'+encodeURIComponent(byId.get(s.id)!.shareToken!):'/scans/'+encodeURIComponent(s.id)})),sharedOnly:Boolean(sharedToken)},notices:[...market.notices,...(captured.length!==market.sources.length?['Changed or incomplete stored scans were excluded.']:[])]};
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
    || !belongsToForecastMarket(source, freshAnchor, userId, market.merges, options, market.asOf, market.listing)
    || source.pins.length !== source.totalPins) return { status: 'not_found' as const };
  const aiSupported = source.trackAiOverviews && source.targetType !== 'mobile_maps';
  const points = source.pins.filter(pin => Number.isFinite(pin.lat) && Number.isFinite(pin.lng) && Math.abs(pin.lat)<=90 && Math.abs(pin.lng)<=180).map(pin => {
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
