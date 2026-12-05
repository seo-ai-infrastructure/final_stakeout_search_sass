import { isChain, prospectRows, type ProspectPoint } from './prospectCore';

export const DISCOVERY_TIME_ZONE = 'America/New_York';
export type DiscoveryRange = '7' | '30' | 'all' | 'custom';
export type DiscoveryArea = { id: string; name: string; city: string; stateCode: string; lat: number | null; lng: number | null; points: number; scans: number; keywords: number };
export type DiscoverySource = {
  scanId: string; key: string; keyword: string; completedAt: string; areaId: string; areaName: string;
  points: number; fullScanPoints: number; lsaPoints: number; adPoints: number;
  averagePosition: number | null; scanAveragePosition: number | null; list: 'contender' | 'spender';
  prospectId: string | null; status: string | null;
};
export type DiscoveryCandidate = {
  id: string; key: string; name: string; areaId: string; areaName: string;
  lsaPoints: number; adPoints: number; points: number; averagePosition: number | null;
  rating: number | null; reviews: number | null; list: 'contender' | 'spender';
  chain: boolean; chainTagged: boolean; status: string | null; prospectId: string | null;
  sourceCount: number; sources: DiscoverySource[]; primarySource: DiscoverySource;
};
export type DiscoverySourceScan = { id: string; keyword: string; business: string; place: string; completedAt: string | null; client: boolean; clientByDefault: boolean };
export type DiscoveryResponse = {
  scope: { range: DiscoveryRange; start: string | null; end: string; timeZone: string; keyword: string; scanId: string | null };
  areas: DiscoveryArea[]; keywords: { value: string; label: string; scans: number }[];
  selectedAreaId: string | null; totals: { points: number; scans: number; areas: number };
  candidates: DiscoveryCandidate[]; pagination: { page: number; pageSize: number; total: number; pages: number };
  balance: number | null; excludedClientScans: number; sourceScans: DiscoverySourceScan[];
};
export type DiscoveryOptions = { range?: string | null; start?: string | null; end?: string | null; keyword?: string | null; area?: string | null; page?: string | null; scan?: string | null };
export type DiscoveryScan = { id: string; keyword: string; targetBusiness: string; completedAt: string };
export type DiscoveryPoint = ProspectPoint & { id: string; scanId: string; city: string; stateCode: string };
export type DiscoverySaved = { id: string; scanId: string; key: string; status: string };
export type DiscoveryCoverage = { scanId: string; city: string; stateCode: string; points: number; lat: number | null; lng: number | null };

const cleanArea = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ');
export const discoveryKeyword = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
export const discoveryAreaId = (city: string, stateCode: string) => `${cleanArea(stateCode).toLowerCase()}:${cleanArea(city).toLowerCase() || '__unlabeled'}`;
export function discoveryDay(date: Date): string {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: DISCOVERY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (key: string) => p.find((x) => x.type === key)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const validDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

/** Find local midnight without assuming a fixed UTC offset across DST. */
export function discoveryMidnight(day: string): Date {
  let utc = Date.parse(`${day}T00:00:00Z`);
  const wanted = utc;
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: DISCOVERY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (let i = 0; i < 3; i++) {
    const parts = formatter.formatToParts(new Date(utc));
    const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    const represented = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
    const correction = wanted - represented;
    utc += correction;
    if (!correction) break;
  }
  return new Date(utc);
}

export function discoveryWindow(options: DiscoveryOptions, now = new Date()) {
  const range = (options.range || '30') as DiscoveryRange;
  if (!['7', '30', 'all', 'custom'].includes(range)) throw new Error('Choose a valid date range.');
  const today = discoveryDay(now);
  const end = range === 'custom' ? options.end || '' : today;
  const start = range === 'all' ? null : range === 'custom' ? options.start || '' : shiftDay(today, 1 - Number(range));
  if (!validDay(end) || (start !== null && !validDay(start))) throw new Error('Choose valid start and end dates.');
  if (start !== null && start > end) throw new Error('The start date must be on or before the end date.');
  if (end > today) throw new Error('The end date cannot be in the future.');
  if (start !== null && start < '2000-01-01') throw new Error('Choose a start date in 2000 or later.');
  return { range, start, end, from: start ? discoveryMidnight(start) : null, until: discoveryMidnight(shiftDay(end, 1)) };
}

/** Merge postal-area labels while keeping counts at completed search points, not scan centers. */
export function discoveryAreas(groups: DiscoveryCoverage[], scans: DiscoveryScan[]): DiscoveryArea[] {
  const byScan = new Map(scans.map((s) => [s.id, s]));
  const byArea = new Map<string, DiscoveryArea & { scanIds: Set<string>; topics: Set<string>; coordinatePoints: number; latSum: number; lngSum: number }>();
  for (const group of groups) {
    const scan = byScan.get(group.scanId);
    if (!scan || group.points <= 0) continue;
    const id = discoveryAreaId(group.city, group.stateCode);
    let area = byArea.get(id);
    if (!area) {
      const city = cleanArea(group.city), stateCode = cleanArea(group.stateCode);
      area = { id, city, stateCode, name: [city || 'Unlabeled area', stateCode].filter(Boolean).join(', '), lat: null, lng: null, points: 0, scans: 0, keywords: 0, scanIds: new Set(), topics: new Set(), coordinatePoints: 0, latSum: 0, lngSum: 0 };
      byArea.set(id, area);
    }
    area.points += group.points;
    area.scanIds.add(group.scanId);
    area.topics.add(discoveryKeyword(scan.keyword));
    if (area.city && group.lat !== null && group.lng !== null && Number.isFinite(group.lat) && Number.isFinite(group.lng)) {
      area.coordinatePoints += group.points; area.latSum += group.lat * group.points; area.lngSum += group.lng * group.points;
    }
  }
  return [...byArea.values()].map(({ scanIds, topics, coordinatePoints, latSum, lngSum, ...area }) => ({ ...area, scans: scanIds.size, keywords: topics.size, lat: coordinatePoints ? latSum / coordinatePoints : null, lng: coordinatePoints ? lngSum / coordinatePoints : null })).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}

/**
 * A discovery group is a reading aid, never a new billing identity. Eligibility is checked on the
 * original full scan, just as unlock() does. Area observations are computed separately, and each
 * offered source remains a concrete (scanId, key) for opening/unlocking the original brief.
 */
export function discoveryCandidates(scans: DiscoveryScan[], pins: DiscoveryPoint[], area: DiscoveryArea, saved: DiscoverySaved[], tags: ReadonlyMap<string, boolean>): DiscoveryCandidate[] {
  const byScan = new Map<string, DiscoveryPoint[]>();
  const seenPins = new Set<string>();
  for (const pin of pins) {
    if (pin.status !== 'COMPLETED' || seenPins.has(pin.id)) continue;
    seenPins.add(pin.id);
    const list = byScan.get(pin.scanId) || []; list.push(pin); byScan.set(pin.scanId, list);
  }
  const unlocked = new Map(saved.map((p) => [`${p.scanId}\u0000${p.key}`, p]));
  const byName = new Map<string, DiscoveryCandidate>();
  for (const scan of [...scans].sort((a, b) => b.completedAt.localeCompare(a.completedAt) || a.id.localeCompare(b.id))) {
    const points = byScan.get(scan.id) || [];
    const scoped = points.filter((p) => discoveryAreaId(p.city, p.stateCode) === area.id);
    if (!scoped.length) continue;
    const eligible = new Map(prospectRows(points, scan.targetBusiness).filter((r) => r.list).map((r) => [r.key, r]));
    for (const row of prospectRows(scoped, scan.targetBusiness)) {
      const full = eligible.get(row.key);
      if (!full?.list || !(row.points || row.lsaPoints || row.adPoints)) continue;
      const previous = unlocked.get(`${scan.id}\u0000${row.key}`);
      const source: DiscoverySource = { scanId: scan.id, key: row.key, keyword: scan.keyword, completedAt: scan.completedAt, areaId: area.id, areaName: area.name, points: scoped.length, fullScanPoints: points.length, lsaPoints: row.lsaPoints, adPoints: row.adPoints, averagePosition: row.averagePosition, scanAveragePosition: full.averagePosition, list: full.list, prospectId: previous?.id || null, status: previous?.status || null };
      let candidate = byName.get(row.key);
      if (!candidate) {
        candidate = { id: `${area.id}|${row.key}`, key: row.key, name: row.name, areaId: area.id, areaName: area.name, lsaPoints: 0, adPoints: 0, points: 0, averagePosition: row.averagePosition, rating: row.rating, reviews: row.reviews, list: full.list, chain: isChain(row.name, tags.get(row.key)), chainTagged: tags.has(row.key), status: previous?.status || null, prospectId: previous?.id || null, sourceCount: 0, sources: [], primarySource: source };
        byName.set(row.key, candidate);
      }
      candidate.lsaPoints += row.lsaPoints; candidate.adPoints += row.adPoints; candidate.points += row.points;
      candidate.sources.push(source); candidate.sourceCount++;
      if (source.prospectId && !candidate.primarySource.prospectId) candidate.primarySource = source;
      candidate.prospectId = candidate.primarySource.prospectId; candidate.status = candidate.primarySource.status; candidate.list = candidate.primarySource.list;
      // A single source can show its position. Never pool rankings across keywords or dates.
      if (candidate.sources.length > 1) candidate.averagePosition = null;
    }
  }
  return [...byName.values()].sort((a, b) => Number(Boolean(b.prospectId)) - Number(Boolean(a.prospectId)) || b.adPoints + b.lsaPoints - a.adPoints - a.lsaPoints || b.sourceCount - a.sourceCount || a.name.localeCompare(b.name));
}
