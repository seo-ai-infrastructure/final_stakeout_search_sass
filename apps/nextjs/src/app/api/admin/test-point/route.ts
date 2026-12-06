import { wakeWorker } from '@stakeout/core/wake';
import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { createScan } from '@stakeout/core/scans';
import { parseSpec, market, campaignId, InputError } from '@stakeout/core/grid';
import { adminTestPins, assertAppleTestReady, assertAdminTestReplay } from '@stakeout/core/adminTest';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { listsEnabled, prepareGridProxies } from '@stakeout/core/proxyLists';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { googleIdField } from '@/lib/googleId';
import { redis } from '@stakeout/core/redis';

export const maxDuration = 300;

/**
 * POST /api/admin/test-point (admins only): a free centre point, or a bounded 3 × 3
 * Apple Maps demo, through the same capture pipeline as a real scan.
 */
export async function POST(req: Request) {
  try {
    const u = await getAuthenticatedUser();
    if (u.role !== 'ADMIN') throw new InputError('Admins only.', 403);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const requestKey = req.headers.get('Idempotency-Key') || randomUUID();
    if (!requestKeyValid(requestKey)) throw new InputError('Invalid request key.');
    const key = u.id + ':test:' + requestKey;
    const s = parseSpec({
      targetType: b.targetType ?? 'mobile_chrome',
      keyword: b.keyword,
      targetBusiness: b.targetBusiness,
      // The saved business's Google ID (or a pasted Google link, followed here) and website.
      targetKgmid: await googleIdField(b.targetKgmid),
      targetDomain: b.targetDomain,
      centerLat: b.centerLat,
      centerLng: b.centerLng,
      gridSize: 3,
      spacingKm: 1.60934,
      ispMode: 'any',
      isps: [],
      trackAiOverviews: true,
      scheduleType: 'once',
      // Like every phone scan: mobile data on the 5G lines. While the lines are switched off the
      // worker sends every mobile point out on metered mobile data, an admin's test too.
      network: 'mobile',
    });
    const phone = typeof b.imageId === 'string' && /^[A-Za-z0-9]{3,20}$/.test(b.imageId) ? b.imageId : '';
    if (phone) {
      if (!(await db.devicePool.findUnique({ where: { imageId: phone } }))) throw new InputError('That phone is not in the fleet.', 404);
      s.phoneModel = 'device:' + phone;
    }
    const pins = adminTestPins(s, b.testPoints);
    const prior = await db.gridScan.findUnique({ where: { requestKey: key } });
    if (prior) {
      if (prior.userId !== u.id || prior.campaignId !== campaignId(u.id, s))
        throw new InputError('Request key already used for a different scan.', 409);
      assertAdminTestReplay(prior, pins.length, s.phoneModel);
      return Response.json({ scanId: prior.id, totalPins: prior.totalPins }, { status: 202 });
    }
    const health = await redis().get('stakeout:health').then((h) => (h ? JSON.parse(h) : null)).catch(() => null);
    if (s.targetType === 'mobile_apple') assertAppleTestReady(health);
    // A line, or (lines off) metered mobile data with enough left: what the worker needs to run each point.
    if (!health?.mobileLanes && !health?.meteredForAll)
      throw new InputError('No mobile connection is ready on the worker right now: the 5G lines are off and the mobile data package is too low. Top it up, or try again in a few minutes.', 503);
    if (listsEnabled()) {
      const { market: m } = await prepareGridProxies(market(s.centerLat, s.centerLng), pins.map(({ city, stateCode }) => ({ city, stateCode })), s.isps);
      s.proxyRegion = m.region;
      s.proxyCity = m.city;
    }
    const scan = await createScan(u.id, s, key, undefined, pins, { free: true });
    assertAdminTestReplay(scan, pins.length, s.phoneModel);
    await wakeWorker(pins.length === 9 ? 'Apple Maps test grid' : 'test point');
    return Response.json({ scanId: scan.id, totalPins: scan.totalPins }, { status: 202 });
  } catch (e) {
    return errorResponse(e);
  }
}
