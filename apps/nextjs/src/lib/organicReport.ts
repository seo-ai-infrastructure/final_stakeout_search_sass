import { createHash } from 'node:crypto';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { db, type Prisma } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { r2, bucket } from '@stakeout/core/r2';
import { redis } from '@stakeout/core/redis';
import { untarGz } from '@stakeout/core/serpEvidence';
import { emptyOrganic, organicDomain, organicTarget, readOrganicResults, storedOrganic, type OrganicObservation } from '@stakeout/core/organicResults';
import { readScope } from './auth';

const PAGE_SIZE = 8;
const READ_TIMEOUT_MS = 8_000;
const MAX_COMPRESSED_BYTES = 16 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 64 * 1024 * 1024;
const CACHE_TTL = 24 * 60 * 60;
type Page = { page: number; revision?: string };
type Scope = { id?: string; userId?: string; shareToken?: string };
type Me = { id: string; role: string };

const pinMetaSelect = { id: true, rowIdx: true, colIdx: true, city: true, zip: true, startedAt: true, updatedAt: true, evidenceSha256: true, dumpsTarUrl: true } as const;
const scanSelect = {
  id: true, userId: true, keyword: true, targetBusiness: true, targetDomain: true, targetPlaceId: true, targetKgmid: true,
  targetType: true, centerLat: true, centerLng: true,
  pins: { where: { status: 'COMPLETED' }, orderBy: [{ rowIdx: 'asc' as const }, { colIdx: 'asc' as const }, { id: 'asc' as const }], select: pinMetaSelect },
} satisfies Prisma.GridScanSelect;
type Pin = { id: string; rowIdx: number; colIdx: number; city: string; zip: string; startedAt: Date | null; updatedAt: Date; evidenceSha256: string | null; dumpsTarUrl: string | null; insights?: unknown };
type ScanIdentity = { id: string; userId: string; keyword: string; targetBusiness: string; targetDomain: string | null; targetPlaceId: string | null; targetKgmid: string | null; targetType: string; centerLat: number; centerLng: number };

export function organicPageFromUrl(url: string): Page {
  const q = new URL(url).searchParams;
  const raw = q.get('page') ?? '0', revision = q.get('revision') ?? undefined;
  if (q.getAll('page').length > 1 || q.getAll('revision').length > 1 || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new InputError('Invalid organic report page.', 400);
  const page = Number(raw);
  if ((page > 0 && !revision) || (revision !== undefined && !/^[a-f0-9]{64}$/.test(revision))) throw new InputError('A valid report revision is required for later pages.', 400);
  return { page, revision };
}

/** Only object keys inside this authorized scan's evidence directory may be read. */
export function organicEvidenceKey(raw: string | null, scanId: string): string | null {
  if (!raw) return null;
  try {
    const key = raw.startsWith('https://') ? decodeURIComponent(new URL(raw).pathname.slice(1)) : raw;
    return key.startsWith('scans/' + scanId + '/') && !key.includes('\\') && !key.includes('\0') && !key.split('/').includes('..') ? key : null;
  } catch { return null; }
}

/** Borrow only one unambiguous recorded domain for this account and the same entity/location. */
async function domainFor(scan: ScanIdentity, shared: boolean) {
  const own = organicDomain(scan.targetDomain);
  if (own) return { domain: own, domainSource: 'scan' as const };
  const identity = scan.targetPlaceId ? { targetPlaceId: scan.targetPlaceId }
    : scan.targetKgmid ? { targetKgmid: scan.targetKgmid }
      : { targetBusiness: { equals: scan.targetBusiness, mode: 'insensitive' as const }, centerLat: scan.centerLat, centerLng: scan.centerLng };
  const candidates = await db.gridScan.findMany({
    where: { userId: scan.userId, targetDomain: { not: null }, ...identity, ...(shared ? { shareToken: { not: null } } : {}) },
    select: { targetDomain: true }, distinct: ['targetDomain'],
  });
  const domains = [...new Set(candidates.map((row) => organicDomain(row.targetDomain)).filter((domain): domain is string => Boolean(domain)))];
  return domains.length === 1 ? { domain: domains[0], domainSource: 'account' as const } : { domain: null, domainSource: 'missing' as const };
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sourceIdentity = (pin: Pin) => [pin.id, pin.updatedAt.toISOString(), pin.evidenceSha256, pin.dumpsTarUrl];
const memory = new Map<string, { at: number; observation: OrganicObservation }>();

async function timed<T>(run: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([run(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Organic evidence read timed out.')), ms); })]);
  } finally { clearTimeout(timer); }
}

async function observationFor(pin: Pin, scan: ScanIdentity): Promise<OrganicObservation> {
  if (scan.targetType === 'mobile_maps' || scan.targetType === 'maps') return emptyOrganic('unsupported');
  const stored = storedOrganic((pin.insights as { organic?: unknown } | null)?.organic);
  if (stored) return stored;
  if (!pin.dumpsTarUrl) return emptyOrganic('not_captured');
  const key = organicEvidenceKey(pin.dumpsTarUrl, scan.id);
  if (!key) return emptyOrganic('unreadable');
  const cacheKey = 'stakeout:organic:v1:' + pin.id + ':' + digest([sourceIdentity(pin), scan.keyword, scan.targetType]);
  const hit = memory.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL * 1000) return hit.observation;
  if (hit) memory.delete(cacheKey);
  const cached = await timed(() => redis().get(cacheKey), 700).then((raw) => raw ? storedOrganic(JSON.parse(raw)) : null).catch(() => null);
  if (cached) {
    if (memory.size >= 500) memory.delete(memory.keys().next().value!);
    memory.set(cacheKey, { at: Date.now(), observation: cached });
    return cached;
  }
  const controller = new AbortController();
  try {
    const observation = await timed(async () => {
      const obj = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: controller.signal });
      if (!obj.Body) throw new Error('Evidence body unavailable.');
      if (obj.ContentLength !== undefined && obj.ContentLength > MAX_COMPRESSED_BYTES) throw new Error('Evidence exceeds the report size limit.');
      const bytes = await obj.Body.transformToByteArray();
      if (bytes.byteLength > MAX_COMPRESSED_BYTES) throw new Error('Evidence exceeds the report size limit.');
      const files = untarGz(bytes, { maxOutputLength: MAX_EXPANDED_BYTES });
      const entries = [...files].filter(([path]) => path === 'serp.xml' || path.endsWith('/serp.xml'));
      // Ambiguous archives cannot establish which page belongs to this point.
      if (entries.length > 1) return emptyOrganic('unreadable');
      return readOrganicResults(entries[0]?.[1].toString('utf8') ?? null, { targetType: scan.targetType, keyword: scan.keyword });
    }, READ_TIMEOUT_MS);
    if (memory.size >= 500) memory.delete(memory.keys().next().value!);
    memory.set(cacheKey, { at: Date.now(), observation });
    await timed(() => redis().set(cacheKey, JSON.stringify(observation), 'EX', CACHE_TTL), 500).catch(() => null);
    return observation;
  } catch {
    // Fetch/timeout failures are not cached: the same stored receipt may be available on retry.
    return emptyOrganic('unreadable');
  } finally { controller.abort(); }
}

async function organicPage(scope: Scope, shared: boolean, query: Page) {
  // Authorization is applied before reading any stored observation or server cache.
  const scan = await db.gridScan.findFirst({ where: scope, select: scanSelect });
  if (!scan) throw new InputError('Report unavailable.', 404);
  const target = await domainFor(scan, shared);
  const revision = digest([1, scan.id, scan.keyword, scan.targetType, target.domain, target.domainSource, scan.pins.map((pin) => [sourceIdentity(pin), pin.rowIdx, pin.colIdx])]);
  if (query.revision && query.revision !== revision) throw new InputError('Organic report data changed. Reload the report.', 409);
  const totalPoints = scan.pins.length, start = query.page * PAGE_SIZE;
  if (query.page > 0 && start >= totalPoints) throw new InputError('That organic report page is unavailable.', 400);
  const selected = scan.pins.slice(start, start + PAGE_SIZE);
  // Recheck the exact scan scope when hydrating this page, including public share revocation.
  const pins = selected.length ? await db.gridPin.findMany({
    where: { id: { in: selected.map((pin) => pin.id) }, status: 'COMPLETED', scan: { ...scope, id: scan.id, userId: scan.userId } },
    select: { ...pinMetaSelect, insights: true },
  }) : [];
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  if (pins.length !== selected.length || selected.some((pin) => { const latest = byId.get(pin.id); return !latest || JSON.stringify(sourceIdentity(pin)) !== JSON.stringify(sourceIdentity(latest)); })) throw new InputError('Organic report data changed. Reload the report.', 409);
  const output = new Array<{ id: string; r: number; c: number; area: string | null; at: string | null; organic: OrganicObservation; target: ReturnType<typeof organicTarget> }>(selected.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, selected.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= selected.length) return;
      const pin = byId.get(selected[index].id)!;
      const organic = await observationFor(pin, scan);
      const city = pin.city.trim(), area = city && city.toLowerCase() !== 'abmps' ? city : pin.zip.trim() ? 'ZIP ' + pin.zip.trim() : null;
      output[index] = { id: pin.id, r: pin.rowIdx, c: pin.colIdx, area, at: pin.startedAt?.toISOString() ?? null, organic, target: organicTarget(organic, target.domain) };
    }
  }));
  return { scanId: scan.id, keyword: scan.keyword, ...target, targetType: scan.targetType, totalPoints, page: query.page, nextPage: start + PAGE_SIZE < totalPoints ? query.page + 1 : null, revision, pins: output };
}

export const organicForScan = (id: string, me: Me, query: Page) => organicPage({ id, ...readScope(me) }, false, query);
export const organicForShare = (token: string, query: Page) => organicPage({ shareToken: token }, true, query);
