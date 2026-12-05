import { db, Prisma } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { sameBusiness } from '@stakeout/core/businessSite';
import { balanceOf } from './prospects';
import {
  DISCOVERY_TIME_ZONE, discoveryAreaId, discoveryAreas, discoveryCandidates, discoveryKeyword, discoveryWindow,
  type DiscoveryOptions, type DiscoveryPoint, type DiscoveryResponse, type DiscoveryScan, type DiscoverySaved,
} from './prospectDiscoveryCore';

const PAGE_SIZE = 6;
const MAX_SOURCE_POINTS = 50000;
type User = { id: string; role: string };

function cleanOptions(options: DiscoveryOptions) {
  for (const [key, length] of [['area', 400], ['keyword', 200], ['scan', 100]] as const) {
    if (options[key] && options[key]!.length > length) throw new InputError(`The ${key} filter is too long.`);
  }
  const page = options.page ? Number(options.page) : 1;
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) throw new InputError('Choose a valid results page.');
  return { page, keyword: discoveryKeyword(options.keyword || ''), scanId: options.scan?.trim() || null };
}

function pointOf(p: { id: string; scanId: string; city: string; stateCode: string; status: string; topCompetitors: unknown; insights: unknown }): DiscoveryPoint {
  const i = p.insights && typeof p.insights === 'object' && !Array.isArray(p.insights) ? p.insights as Record<string, unknown> : {};
  const named = (value: unknown): value is { name: string; [key: string]: unknown } => Boolean(value && typeof value === 'object' && typeof (value as { name?: unknown }).name === 'string');
  return {
    id: p.id, scanId: p.scanId, city: p.city, stateCode: p.stateCode, status: p.status,
    businesses: Array.isArray(p.topCompetitors) ? p.topCompetitors.filter((x): x is string => typeof x === 'string') : [],
    finder: Array.isArray(i.finder) ? i.finder.filter(named).map((x) => ({ name: x.name, ad: x.ad === true, rating: typeof x.rating === 'number' ? x.rating : null, reviews: typeof x.reviews === 'number' ? x.reviews : null })) : [],
    ads: Array.isArray(i.ads) ? i.ads.filter(named).filter((x) => typeof x.where === 'string').map((x) => ({ name: x.name, where: x.where as string })) : [],
  };
}

/** Free discovery from stored, completed points. All metadata, observations and paid history belong to u. */
export async function prospectDiscovery(u: User, options: DiscoveryOptions = {}): Promise<DiscoveryResponse> {
  let window: ReturnType<typeof discoveryWindow>;
  try { window = discoveryWindow(options); } catch (error) { throw new InputError(error instanceof Error ? error.message : 'Choose a valid date range.'); }
  const filters = cleanOptions(options);
  const balance = await balanceOf(u);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const prefix = u.id + '|';
    const [scans, flags, savedBusinesses, plans] = await Promise.all([
      tx.gridScan.findMany({
        where: { userId: u.id, status: { in: ['COMPLETED', 'PARTIAL'] }, completedAt: { not: null, lt: window.until, ...(window.from ? { gte: window.from } : {}) }, ...(filters.scanId ? { id: filters.scanId } : {}) },
        orderBy: [{ completedAt: 'desc' }, { id: 'asc' }],
        select: { id: true, keyword: true, targetBusiness: true, city: true, stateCode: true, completedAt: true },
      }),
      tx.$queryRaw<{ scope: string; key: string; value: string }[]>`SELECT scope, key, value FROM "Kept" WHERE scope IN ('prospect-client', 'prospect-chain') AND left(key, length(${prefix})) = ${prefix}`,
      tx.savedBusiness.findMany({ where: { userId: u.id }, select: { name: true } }),
      tx.gbpPlan.findMany({ where: { userId: u.id }, select: { title: true } }),
    ]);
    const clients = new Map(flags.filter((x) => x.scope === 'prospect-client').map((x) => [x.key.slice(prefix.length), x.value === '1']));
    const chains = new Map(flags.filter((x) => x.scope === 'prospect-chain').map((x) => [x.key.slice(prefix.length), x.value === '1']));
    const managedNames = [...savedBusinesses.map((x) => x.name), ...plans.map((x) => x.title || '')].filter(Boolean);
    const sourceScans = scans.map((scan) => {
      const clientByDefault = managedNames.some((name) => sameBusiness(name, scan.targetBusiness));
      return { id: scan.id, keyword: scan.keyword, business: scan.targetBusiness, place: [scan.city, scan.stateCode].filter(Boolean).join(', '), completedAt: scan.completedAt?.toISOString() || null, client: clients.get(scan.id) ?? clientByDefault, clientByDefault };
    });
    const clientIds = new Set(sourceScans.filter((scan) => scan.client).map((scan) => scan.id));
    const eligible = scans.filter((scan) => !clientIds.has(scan.id));
    const keywordMap = new Map<string, { value: string; label: string; scans: number }>();
    for (const scan of eligible) {
      const value = discoveryKeyword(scan.keyword);
      const k = keywordMap.get(value) || { value, label: scan.keyword, scans: 0 }; k.scans++; keywordMap.set(value, k);
    }
    const selectedScans: DiscoveryScan[] = eligible.filter((scan) => !filters.keyword || discoveryKeyword(scan.keyword) === filters.keyword).map((scan) => ({ id: scan.id, keyword: scan.keyword, targetBusiness: scan.targetBusiness, completedAt: scan.completedAt!.toISOString() }));
    const response: DiscoveryResponse = {
      scope: { range: window.range, start: window.start, end: window.end, timeZone: DISCOVERY_TIME_ZONE, keyword: filters.keyword, scanId: filters.scanId },
      areas: [], keywords: [...keywordMap.values()].sort((a, b) => a.label.localeCompare(b.label)), selectedAreaId: options.area || null,
      totals: { points: 0, scans: 0, areas: 0 }, candidates: [], pagination: { page: 1, pageSize: PAGE_SIZE, total: 0, pages: 1 },
      balance, excludedClientScans: sourceScans.filter((scan) => scan.client && (!filters.keyword || discoveryKeyword(scan.keyword) === filters.keyword)).length, sourceScans,
    };
    if (!selectedScans.length) return response;
    const ids = selectedScans.map((scan) => scan.id);
    const coverage = await tx.$queryRaw<{ scanId: string; city: string; stateCode: string; points: bigint; lat: number | null; lng: number | null }[]>(Prisma.sql`
      SELECT p."scanId", p.city, p."stateCode", count(*) AS points, avg(p.lat) AS lat, avg(p.lng) AS lng
      FROM "GridPin" p JOIN "GridScan" s ON s.id = p."scanId"
      WHERE s."userId" = ${u.id} AND p."scanId" IN (${Prisma.join(ids)}) AND p.status = 'COMPLETED'
      GROUP BY p."scanId", p.city, p."stateCode"`);
    const groups = coverage.map((r) => ({ ...r, points: Number(r.points) }));
    response.areas = discoveryAreas(groups, selectedScans);
    response.totals = { points: groups.reduce((total, group) => total + group.points, 0), scans: new Set(groups.map((group) => group.scanId)).size, areas: response.areas.length };
    response.selectedAreaId = options.area || response.areas[0]?.id || null;
    const area = response.areas.find((a) => a.id === response.selectedAreaId);
    // Keep an explicitly selected area even after a filter removes its coverage.
    if (!area) return response;
    const sourceIds = new Set(groups.filter((group) => discoveryAreaId(group.city, group.stateCode) === area.id).map((group) => group.scanId));
    const selectedPointCount = groups.filter((group) => sourceIds.has(group.scanId)).reduce((total, group) => total + group.points, 0);
    if (selectedPointCount > MAX_SOURCE_POINTS) throw new InputError('This area spans more than 50,000 source points. Choose a shorter date range or a search query to explore its matches.');
    const sourceIdList = [...sourceIds];
    const [pins, saved] = await Promise.all([
      tx.gridPin.findMany({ where: { scanId: { in: sourceIdList }, status: 'COMPLETED', scan: { userId: u.id } }, select: { id: true, scanId: true, city: true, stateCode: true, status: true, topCompetitors: true, insights: true } }),
      tx.$queryRaw<{ id: string; scan_id: string; key: string; status: string }[]>(Prisma.sql`SELECT id, scan_id, key, status FROM prospects WHERE user_id = ${u.id} AND scan_id IN (${Prisma.join(sourceIdList)})`),
    ]);
    const savedRows: DiscoverySaved[] = saved.map((row) => ({ id: row.id, scanId: row.scan_id, key: row.key, status: row.status }));
    const candidates = discoveryCandidates(selectedScans.filter((scan) => sourceIds.has(scan.id)), pins.map(pointOf), area, savedRows, chains);
    const pages = Math.max(1, Math.ceil(candidates.length / PAGE_SIZE));
    const page = Math.min(filters.page, pages);
    response.candidates = candidates.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    response.pagination = { page, pageSize: PAGE_SIZE, total: candidates.length, pages };
    return response;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 45000, maxWait: 10000 });
}
