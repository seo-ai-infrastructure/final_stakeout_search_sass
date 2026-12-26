import 'server-only';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { getAuthenticatedUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { db } from '@stakeout/db';
import { creditsPerPoint, getSettings } from '@stakeout/core/settings';
import { speedFactor } from '@stakeout/core/speed';
import { canUse } from './plan';
import type { Origin } from './geometry';

const fields = {
  id: true,
  name: true,
  centerLat: true,
  centerLng: true,
  centerLabel: true,
  keywords: true,
  domain: true,
  kgmid: true,
};
// Only the pilot owner has a historical street-origin override. Ordinary accounts
// need no pilot configuration and always use their own saved coordinates.
function override(user: { id: string; role: string; teamOf?: string | null }) {
  if (user.role === 'ADMIN' && !user.teamOf && process.env.PRIVATE_MAP_SCAN_PILOT) {
    try {
      const config = JSON.parse(process.env.PRIVATE_MAP_SCAN_PILOT);
      if (canUse(config.owner, user, false) && typeof config.site === 'string') {
        const { lat, lng, label } = JSON.parse(gunzipSync(Buffer.from(config.snapshot, 'base64')).toString());
        if (Number.isFinite(lat) && Number.isFinite(lng) && typeof label === 'string')
          return { siteId: config.site as string, snapshot: { lat, lng, label } as Origin };
      }
    } catch {
      /* Continue with the actual workspace locations. */
    }
  }
  return { siteId: '', snapshot: null };
}

export async function workspace() {
  if (isAgent()) return null;
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user || user.role === 'BLOCKED') return null;
  // Resolve the active agency or personal account in the same way as the
  // canonical saved-business and billing handlers. Never accept a user ID.
  const owner = user.id;
  const key = createHash('sha256')
    .update('map-workspace:' + owner)
    .digest('hex');
  return { owner, key, uk: user.role === 'ADMIN', balance: user.creditBalance, ...override(user) };
}
export type Workspace = NonNullable<Awaited<ReturnType<typeof workspace>>>;
export async function savedSite(data: Workspace, id: unknown) {
  if (typeof id !== 'string' || !id || id.length > 128) return null;
  return db.savedBusiness.findFirst({ where: { userId: data.owner, id }, select: fields });
}
export async function sessionPrice() {
  return creditsPerPoint('mobile', await getSettings(true)) * speedFactor('now');
}
export async function builderProps(data: Workspace) {
  const [sites, price] = await Promise.all([
    db.savedBusiness.findMany({ where: { userId: data.owner }, select: fields, orderBy: { updatedAt: 'desc' } }),
    sessionPrice(),
  ]);
  const hasOverride = !!data.siteId && sites.some((s: { id: string }) => s.id === data.siteId);
  return {
    sites,
    price,
    balance: data.balance,
    workspaceKey: data.key,
    siteId: hasOverride ? data.siteId : '',
    origin: hasOverride ? data.snapshot : null,
  };
}
