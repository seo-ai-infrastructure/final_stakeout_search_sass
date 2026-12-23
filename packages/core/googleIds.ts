/**
 * Google's ID for the businesses an account scans: finding the one its own saved businesses and
 * scans already have, listing the businesses that have none, and putting one on a business and its
 * earlier scans. The rules are in googleListing.ts.
 */
import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE } from './conversationCapture';
import { areasOf, idFor, namesOf, otherListingRanks, type Bare, type IdPlace } from './googleListing';
import { businessKey, sameBusinessName } from './locations';
import { scanNumbers } from './scanNumbers';

/** Everywhere these accounts have a business: the saved ones, and the scans that carry an ID. */
async function placesOf(userIds: string[]): Promise<Map<string, IdPlace[]>> {
  const userId = { in: userIds };
  const [saved, scans] = await Promise.all([
    db.savedBusiness.findMany({ where: { userId }, select: { userId: true, name: true, kgmid: true, centerLat: true, centerLng: true } }),
    db.gridScan.findMany({
      where: { userId, targetKgmid: { not: null } },
      select: { userId: true, targetBusiness: true, targetKgmid: true, centerLat: true, centerLng: true },
      distinct: ['userId', 'targetBusiness', 'targetKgmid', 'centerLat', 'centerLng'],
    }),
  ]);
  const out = new Map<string, IdPlace[]>(userIds.map((id) => [id, []]));
  for (const b of saved) out.get(b.userId)!.push({ name: b.name, kgmid: b.kgmid, lat: b.centerLat, lng: b.centerLng, saved: true });
  for (const s of scans) out.get(s.userId)!.push({ name: s.targetBusiness, kgmid: s.targetKgmid, lat: s.centerLat, lng: s.centerLng, saved: false });
  return out;
}

/** The saved businesses and scans without an ID: one account's, or every customer's and admin's. */
async function bareOf(userId?: string): Promise<Bare[]> {
  const whose = userId ? { userId } : { user: { role: { in: ['AGENCY', 'ADMIN'] } } };
  const [saved, scans] = await Promise.all([
    db.savedBusiness.findMany({ where: { ...whose, kgmid: null }, select: { id: true, userId: true, name: true, centerLat: true, centerLng: true, centerLabel: true, domain: true, createdAt: true } }),
    db.gridScan.findMany({
      where: { ...whose, targetKgmid: null, targetType: { not: CONVERSATION_SURFACE } },
      select: { id: true, userId: true, targetBusiness: true, centerLat: true, centerLng: true, city: true, stateCode: true, targetDomain: true, createdAt: true },
    }),
  ]);
  return [
    ...saved.map((b) => ({ id: b.id, userId: b.userId, name: b.name, lat: b.centerLat, lng: b.centerLng, saved: true, at: b.createdAt.getTime(), place: b.centerLabel, website: b.domain })),
    ...scans.map((s) => ({ id: s.id, userId: s.userId, name: s.targetBusiness, lat: s.centerLat, lng: s.centerLng, saved: false, at: s.createdAt.getTime(), place: `${s.city}, ${s.stateCode}`, website: s.targetDomain })),
  ];
}

/** The ID an account already has for a business it is about to scan here, when that is certain. */
export async function knownGoogleId(userId: string, name: string, lat: number, lng: number): Promise<string | null> {
  return idFor({ name, lat, lng }, (await placesOf([userId])).get(userId)!);
}

export type MissingGoogleId = {
  /** One of its saved businesses or scans: what giveGoogleId is told. */
  key: string;
  account: string; name: string; place: string; website: string | null;
  saved: boolean; scans: number; lastScan: string | null;
  /** An ID seen for a business of exactly this name, to be checked by a person. */
  suggested: { id: string; from: 'ai_answer' | 'other_scan' } | null;
};

/** The businesses customers and admins have saved or scanned without a Google ID, the last scanned first. */
export async function missingGoogleIds(): Promise<MissingGoogleId[]> {
  const items = await bareOf();
  const places = await placesOf([...new Set(items.map((i) => i.userId))]);
  const groups = new Map<string, Bare[]>();
  for (const it of items) {
    if (idFor(it, places.get(it.userId)!)) continue;
    const k = it.userId + '\n' + businessKey(it.name);
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  const areas = [...groups.values()].flatMap(areasOf);
  const [users, linked] = await Promise.all([
    db.user.findMany({ where: { id: { in: [...places.keys()] } }, select: { id: true, email: true } }),
    // Google's AI answers link the businesses they name to their listings: the one of exactly this name.
    db.$queryRaw<{ scanId: string; id: string }[]>`
      SELECT DISTINCT p."scanId", p.insights#>>'{ai,presence,suggestedId}' AS id
      FROM "GridPin" p JOIN "GridScan" s ON s.id = p."scanId"
      WHERE s."targetKgmid" IS NULL AND s."targetType" = 'mobile_chrome' AND p.insights#>>'{ai,presence,suggestedId}' IS NOT NULL`,
  ]);
  const email = new Map(users.map((u) => [u.id, u.email]));
  const one = (ids: (string | null)[]) => { const s = new Set(ids.filter(Boolean)); return s.size === 1 ? [...s][0]! : null; };
  return areas
    .map((area) => {
      const scans = area.filter((i) => !i.saved), first = area[0], key = businessKey(first.name);
      const inAnswers = one(linked.filter((l) => scans.some((s) => s.id === l.scanId)).map((l) => l.id));
      const elsewhere = one(places.get(first.userId)!.filter((p) => businessKey(p.name) === key).map((p) => p.kgmid));
      const last = scans.length ? Math.max(...scans.map((s) => s.at)) : null;
      return {
        key: first.id, account: email.get(first.userId) ?? '', name: first.name,
        // Where it is scanned says more than the place it was saved with.
        place: (scans[0] ?? first).place, website: area.find((i) => i.website)?.website ?? null,
        saved: first.saved, scans: scans.length, lastScan: last === null ? null : new Date(last).toISOString(),
        suggested: inAnswers ? { id: inAnswers, from: 'ai_answer' as const } : elsewhere ? { id: elsewhere, from: 'other_scan' as const } : null,
      };
    })
    .sort((a, b) => (b.lastScan ?? '').localeCompare(a.lastScan ?? '') || a.name.localeCompare(b.name));
}

/**
 * Puts a Google ID on a business that has none (`key`: one of its saved businesses or scans), and on
 * its earlier scans: a report compares only scans that carry the same ID, so without them it would
 * lose its history. Their ranks then follow that listing. `userId`: only this account's businesses.
 */
export async function giveGoogleId(key: string, kgmid: string, userId?: string): Promise<{ saved: number; scans: number; ranks: number } | null> {
  const where = { id: key, ...(userId ? { userId } : {}) };
  const row = (await db.savedBusiness.findFirst({ where: { ...where, kgmid: null }, select: { userId: true, name: true } }))
    ?? (await db.gridScan.findFirst({ where: { ...where, targetKgmid: null }, select: { userId: true, targetBusiness: true } }).then((s) => s && { userId: s.userId, name: s.targetBusiness }));
  if (!row) return null;
  const name = businessKey(row.name), places = (await placesOf([row.userId])).get(row.userId)!;
  const items = (await bareOf(row.userId)).filter((i) => businessKey(i.name) === name && (i.id === key || !idFor(i, places)));
  const area = areasOf(items).find((a) => a.some((i) => i.id === key));
  if (!area) return null;
  const ids = (saved: boolean) => area.filter((i) => i.saved === saved).map((i) => i.id);
  const saved = await db.savedBusiness.updateMany({ where: { id: { in: ids(true) }, kgmid: null }, data: { kgmid } });
  const scans = await db.gridScan.updateMany({ where: { id: { in: ids(false) }, targetKgmid: null }, data: { targetKgmid: kgmid } });
  return { saved: saved.count, scans: scans.count, ranks: await followListing(ids(false)) };
}

/**
 * The saved businesses and scans without an ID whose account already has it for that business: scans
 * an agent started were made without it, and a business given an ID later has scans from before.
 * Nothing is guessed (see idFor). One account's, or everyone's (when the worker starts).
 */
export async function fillKnownIds(userId?: string): Promise<{ saved: number; scans: number; ranks: number }> {
  const items = await bareOf(userId), n = { saved: 0, scans: 0, ranks: 0 };
  const places = await placesOf([...new Set(items.map((i) => i.userId))]);
  const byId = new Map<string, Bare[]>();
  for (const it of items) {
    const id = idFor(it, places.get(it.userId)!);
    if (id) byId.set(id, [...(byId.get(id) ?? []), it]);
  }
  for (const [kgmid, list] of byId) {
    const ids = (saved: boolean) => list.filter((i) => i.saved === saved).map((i) => i.id);
    n.saved += (await db.savedBusiness.updateMany({ where: { id: { in: ids(true) }, kgmid: null }, data: { kgmid } })).count;
    n.scans += (await db.gridScan.updateMany({ where: { id: { in: ids(false) }, targetKgmid: null }, data: { targetKgmid: kgmid } })).count;
    n.ranks += await followListing(ids(false));
  }
  return n;
}

/** Finished scans that just got their business's ID: the ranks kept to that listing, and the scan's rank numbers worked out again. */
async function followListing(scanIds: string[]): Promise<number> {
  let moved = 0;
  // The names first (small): only a scan where another listing was ranked is read in full.
  const light = scanIds.length
    ? await db.gridPin.findMany({ where: { scanId: { in: scanIds }, status: 'COMPLETED', rankFound: { not: null } }, select: { scanId: true, rankFound: true, topCompetitors: true, scan: { select: { targetBusiness: true } } } })
    : [];
  const suspect = new Set(light.filter((p) => {
    const ranked = namesOf(p.topCompetitors)[p.rankFound! - 1], target = p.scan.targetBusiness;
    return ranked && businessKey(ranked) !== businessKey(target) && sameBusinessName(ranked, target);
  }).map((p) => p.scanId));
  for (const scanId of suspect) {
    const scan = await db.gridScan.findUnique({ where: { id: scanId }, select: { status: true, targetBusiness: true, arp: true, atrp: true, solv: true } });
    // (One still being searched is settled when its last point is in.)
    if (!scan || !['COMPLETED', 'PARTIAL'].includes(scan.status)) continue;
    const read = () => db.gridPin.findMany({
      where: { scanId, status: 'COMPLETED' },
      select: { id: true, rankFound: true, topCompetitors: true, proxyMeta: true, insights: true, hasAiOverview: true, targetCitedInAi: true, updatedAt: true },
    });
    const points = await read(), fixes = otherListingRanks(points, scan.targetBusiness);
    for (const f of fixes) {
      const { updatedAt } = points.find((p) => p.id === f.id)!;
      // Its time stays (it says when the phone searched), and a new search of the point wins.
      moved += (await db.gridPin.updateMany({ where: { id: f.id, status: 'COMPLETED', updatedAt }, data: { ...f.data, updatedAt } })).count;
    }
    if (!fixes.length) continue;
    const { arp, atrp, solv } = scanNumbers(await read()), now = { arp, atrp, solv };
    const was = { arp: scan.arp, atrp: scan.atrp, solv: scan.solv };
    await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") VALUES ('saved-repair', ${'listing:' + scanId}, ${JSON.stringify({ was, now })}, now()) ON CONFLICT (scope, key) DO NOTHING`;
    await db.gridScan.update({ where: { id: scanId }, data: now });
  }
  return moved;
}
