import { randomUUID } from 'node:crypto';
import { db, Prisma } from '@stakeout/db';
import { InputError } from './grid';
import { scanClientIdentity } from './platformIdentity';

/** Platform-owned records: Search, Office and Fulfillment can reference these same IDs. */
export const PLATFORM_CLIENT_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS platform_clients (
    id text PRIMARY KEY, user_id text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    identity_key text NOT NULL, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, identity_key), UNIQUE (user_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS platform_locations (
    id text PRIMARY KEY, user_id text NOT NULL, client_id text NOT NULL,
    source_key text NOT NULL, kind text NOT NULL CHECK (kind IN ('google-place', 'search-area')),
    label text NOT NULL, latitude double precision, longitude double precision,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, client_id) REFERENCES platform_clients(user_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, source_key), UNIQUE (user_id, id), UNIQUE (user_id, client_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS platform_resource_bindings (
    user_id text NOT NULL, source_type text NOT NULL, source_id text NOT NULL,
    client_id text NOT NULL, location_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, source_type, source_id),
    FOREIGN KEY (user_id, client_id) REFERENCES platform_clients(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, client_id, location_id) REFERENCES platform_locations(user_id, client_id, id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS platform_resource_client_idx ON platform_resource_bindings(user_id, client_id)`,
  `CREATE TABLE IF NOT EXISTS platform_product_access (
    user_id text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    product text NOT NULL, granted_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
    PRIMARY KEY (user_id, product)
  )`,
] as const;

let initialized: Promise<void> | null = null;
/** Additive, idempotent bootstrap. No scan, billing, or connection records are changed. */
export function bootstrapPlatformClients(): Promise<void> {
  if (!initialized) initialized = (async () => {
    for (const sql of PLATFORM_CLIENT_SCHEMA) await db.$executeRawUnsafe(sql);
  })().catch((error) => { initialized = null; throw error; });
  return initialized;
}

export type PlatformBinding = { clientId: string; locationId: string | null };

/** Resolve from a verified source record. Never joins clients by display name. */
export async function bindPlatformScan(userId: string, scanId: string): Promise<PlatformBinding> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-platform-client'), hashtext(${userId}))`;
    const existing = await tx.$queryRaw<PlatformBinding[]>`
      SELECT client_id AS "clientId", location_id AS "locationId" FROM platform_resource_bindings
      WHERE user_id = ${userId} AND source_type = 'scan' AND source_id = ${scanId}`;
    if (existing[0]) {
      const owned = await tx.gridScan.count({ where: { id: scanId, userId } });
      if (!owned) throw new InputError('Scan unavailable.', 404);
      return existing[0];
    }
    const scan = await tx.gridScan.findFirst({ where: { id: scanId, userId }, select: {
      id: true, campaignId: true, targetPlaceId: true, targetKgmid: true, targetBusiness: true,
      centerLat: true, centerLng: true, city: true, stateCode: true,
    } });
    if (!scan) throw new InputError('Scan unavailable.', 404);
    const identityKey = scanClientIdentity(scan);
    const placeId = scan.targetPlaceId?.trim();
    const campaign = await tx.$queryRaw<{ client_id: string }[]>`
      SELECT b.client_id FROM platform_resource_bindings b
      JOIN "GridScan" s ON s.id = b.source_id AND s."userId" = b.user_id
      WHERE b.user_id = ${userId} AND b.source_type = 'scan' AND s."campaignId" = ${scan.campaignId}
      ORDER BY b.created_at LIMIT 1`;
    const knownPlace = placeId ? await tx.$queryRaw<{ client_id: string }[]>`
      SELECT client_id FROM platform_locations WHERE user_id = ${userId} AND source_key = ${'google-place:' + placeId}` : [];
    if (campaign[0] && knownPlace[0] && campaign[0].client_id !== knownPlace[0].client_id)
      throw new InputError('This campaign and Google location have different client mappings. Review the mapping before analysis.', 409);
    let actualClientId = knownPlace[0]?.client_id ?? campaign[0]?.client_id;
    if (!actualClientId) {
      const clients = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO platform_clients(id, user_id, identity_key, name)
        VALUES (${randomUUID()}, ${userId}, ${identityKey}, ${scan.targetBusiness})
        ON CONFLICT (user_id, identity_key) DO UPDATE SET identity_key = EXCLUDED.identity_key RETURNING id`;
      actualClientId = clients[0].id;
    }
    const locationKey = placeId ? 'google-place:' + placeId : 'scan-area:' + scan.campaignId;
    const locationKind = placeId ? 'google-place' : 'search-area';
    const label = placeId ? scan.targetBusiness : [scan.city, scan.stateCode, 'scan area'].filter(Boolean).join(' · ');
    // A grid center is a sampling area, not a verified street address for the business.
    const lat = placeId ? null : scan.centerLat;
    const lng = placeId ? null : scan.centerLng;
    const locations = await tx.$queryRaw<{ id: string; client_id: string }[]>`
      INSERT INTO platform_locations(id, user_id, client_id, source_key, kind, label, latitude, longitude)
      VALUES (${randomUUID()}, ${userId}, ${actualClientId}, ${locationKey}, ${locationKind}, ${label}, ${lat}, ${lng})
      ON CONFLICT (user_id, source_key) DO UPDATE SET source_key = EXCLUDED.source_key
      RETURNING id, client_id`;
    if (locations[0].client_id !== actualClientId) throw new InputError('This location needs an explicit client mapping before analysis.', 409);
    const rows = await tx.$queryRaw<PlatformBinding[]>`
      INSERT INTO platform_resource_bindings(user_id, source_type, source_id, client_id, location_id)
      VALUES (${userId}, 'scan', ${scanId}, ${actualClientId}, ${locations[0].id})
      ON CONFLICT (user_id, source_type, source_id) DO UPDATE SET source_id = EXCLUDED.source_id
      RETURNING client_id AS "clientId", location_id AS "locationId"`;
    return rows[0];
  });
}

/** Read-only projection for every product; absence is an unbound source, never a name guess. */
export async function platformScanBindings(userId: string, scanIds: string[]): Promise<Record<string, PlatformBinding>> {
  if (!scanIds.length) return {};
  const rows = await db.$queryRaw<(PlatformBinding & { sourceId: string })[]>`
    SELECT source_id AS "sourceId", client_id AS "clientId", location_id AS "locationId"
    FROM platform_resource_bindings WHERE user_id = ${userId} AND source_type = 'scan'
    AND source_id IN (${Prisma.join(scanIds)})`;
  return Object.fromEntries(rows.map(({ sourceId, ...binding }) => [sourceId, binding]));
}
