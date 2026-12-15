import 'server-only';
import { gunzipSync } from 'node:zlib';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { getSettings, creditsPerPoint } from '@stakeout/core/settings';
import { speedFactor } from '@stakeout/core/speed';
import { db } from '@stakeout/db';
import { canUse, type Snapshot } from './plan';

export async function pilot() {
  const user = await getSignedInUser().catch(() => null);
  if (!user || !process.env.PRIVATE_MAP_SCAN_PILOT) return null;
  const config = JSON.parse(process.env.PRIVATE_MAP_SCAN_PILOT) as {
    owner: string;
    site: string;
    snapshot: string;
  };
  if (!canUse(config.owner, user, isAgent())) return null;
  const [sites, settings] = await Promise.all([
    db.savedBusiness.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        name: true,
        centerLat: true,
        centerLng: true,
        centerLabel: true,
        keywords: true,
        domain: true,
        kgmid: true,
      },
      orderBy: { updatedAt: 'desc' },
    }),
    getSettings(true),
  ]);
  const snapshot: Snapshot = JSON.parse(gunzipSync(Buffer.from(config.snapshot, 'base64')).toString());
  return {
    owner: user.id,
    sites,
    snapshot,
    siteId: config.site,
    balance: user.creditBalance,
    price: creditsPerPoint('mobile', settings) * speedFactor('now'),
  };
}
