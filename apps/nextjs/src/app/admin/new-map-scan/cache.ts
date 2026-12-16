import 'server-only';
import { reserveLookup } from './lookupLimit';
import { historyWhere, firstScanMessage, type Scope } from './businessRules';

import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { db } from '@stakeout/db';
import { generate } from './sources';
import { check, type Origin } from './geometry';
import { launchable, type Selection, type Snapshot, type Site } from './plan';

export async function hasHistory(data: Scope, site: Site) {
  return Boolean(await db.gridScan.findFirst({ where: historyWhere(data, site), select: { id: true } }));
}
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const ttl = 24 * 3600 * 1000;
const text = (s: unknown) => (typeof s === 'string' ? s.trim().slice(0, 200) : '');
export function selection(input: Selection): Selection {
  const mode = input?.mode;
  check(launchable(mode) && mode !== 'grid', 'Choose an advanced mode.');
  if (mode === 'drive') return { mode, minutes: input.minutes === 30 ? 30 : input.minutes === 20 ? 20 : 15 };
  if (mode === 'density') {
    check([0, 500, 1500, 3000, 5000, 10000].includes(input.threshold!), 'Choose a density threshold.');
    return { mode, threshold: input.threshold };
  }
  if (mode === 'boundaries') {
    const city = text(input.city);
    check(!city || /^\d{7}$/.test(city), 'Choose a city or ZIP area.');
    return { mode, city };
  }
  const width = input.width;
  check([0.5, 1, 2].includes(width!), 'Choose a buffer width.');
  if (mode === 'corridor') {
    const destination = text(input.destination);
    check(destination.length >= 3, 'Enter the destination address or town.');
    return { mode, width, destination };
  }
  const term = text(input.term),
    address = text(input.address);
  check(term || address, 'Enter a previously scanned keyword or competitor address.');
  return address ? { mode, width, address } : { mode, width, term, rival: text(input.rival) };
}
// A reviewed grid is replayed from its owner-scoped cache entry, never from
// arbitrary client coordinates. A refresh changing its revision invalidates review.
export async function resolveCoverage(
  data: { owner: string; siteId: string; snapshot: Origin | null },
  site: Site,
  input: Selection,
  action: 'read' | 'refresh' | 'launch',
  expected?: string,
) {
  const choice = selection(input);
  // Gate both fresh and cached coverage, including a manually entered address and launch.
  if (choice.mode === 'competitors') check(await hasHistory(data, site), firstScanMessage);
  const source = data.snapshot;
  const origin: Origin =
    source && site.id === data.siteId
      ? { lat: source.lat, lng: source.lng, label: source.label }
      : { lat: site.centerLat, lng: site.centerLng, label: site.centerLabel };
  const scope = 'owner-map-v1-' + hash(data.owner);
  const key = hash(JSON.stringify([site.id, site.name, site.kgmid, origin, choice]));
  const where = { scope_key: { scope, key } };
  if (action !== 'refresh') {
    const row = await db.kept.findUnique({ where });
    if (row && Date.now() - row.updatedAt.getTime() < ttl) {
      const revision = hash(row.value);
      check(
        action !== 'launch' || expected === revision,
        'This map has changed. Refresh coverage and review again.',
      );
      return {
        revision,
        snapshot: JSON.parse(gunzipSync(Buffer.from(row.value, 'base64')).toString()) as Snapshot,
      };
    }
  }
  check(action !== 'launch', 'This coverage has expired. Refresh it before launching.');
  await reserveLookup(data.owner);
  const snapshot = await generate(data.owner, site, origin, choice);
  const value = gzipSync(JSON.stringify(snapshot)).toString('base64');
  await db.kept.upsert({ where, update: { value, updatedAt: new Date() }, create: { scope, key, value } });
  await db.kept
    .deleteMany({ where: { scope, updatedAt: { lt: new Date(Date.now() - ttl) } } })
    .catch(() => undefined);
  return { revision: hash(value), snapshot };
}
