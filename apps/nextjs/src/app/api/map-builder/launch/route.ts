import { resolveCoverage } from '@/app/admin/new-map-scan/cache';
import { CoverageError } from '@/app/admin/new-map-scan/geometry';

import { POST as createScan } from '@/app/api/scans/create/route';
import { errorResponse } from '@/lib/api';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { GOOGLE_ID_NEEDED } from '@stakeout/core/businessIds';
import { OFFERED_GRID_SIZES } from '@stakeout/core/gridSizes';
import { workspace, savedSite, sessionPrice } from '@/app/admin/new-map-scan/workspace';
import { build, placement, km, scales, launchable } from '@/app/admin/new-map-scan/plan';

export const maxDuration = 300;
const reject = (error: string, status = 400) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });
export async function POST(req: Request) {
  try {
    const data = await workspace();
    if (!data) return reject('Sign in to use the scan builder.', 401);
    if (req.headers.get('x-scan-workspace') !== data.key)
      return Response.json({ error: 'Workspace changed. Reload this page before continuing.' }, { status: 409 });
    if (
      req.headers.get('origin') !== 'https://' + req.headers.get('host') ||
      !req.headers.get('content-type')?.startsWith('application/json')
    )
      return reject('Use the scan builder.', 403);
    const key = req.headers.get('idempotency-key');
    if (!key || !requestKeyValid(key)) return reject('Reopen the review before launching.');
    const body = await req.json();
    const site = await savedSite(data, body?.id);
    const o = body?.options;
    if (
      !site ||
      !o ||
      !launchable(o.mode) ||
      ![0, 1, 2, 3, 4].includes(o.band) ||
      (o.mode !== 'drive' && o.band !== 0) ||
      !scales.includes(o.miles) ||
      !OFFERED_GRID_SIZES.includes(o.size) ||
      (o.mode !== 'grid' && (body.selection?.mode !== o.mode || !body.revision)) ||
      !Array.isArray(body.skip) ||
      body.skip.length > 15000 ||
      typeof body.keyword !== 'string' ||
      !body.keyword.trim() ||
      body.keyword.length > 200 ||
      !['now', 'queue', 'later'].includes(body.timing)
    )
      return reject('Check your business, keyword and coverage.');
    if (!site.kgmid) return reject(GOOGLE_ID_NEEDED);
    // The browser cannot specify coordinates, a scan owner, a network or a charge.
    const snap =
      o.mode === 'grid'
        ? null
        : (await resolveCoverage(data, site, body.selection, 'launch', body.revision)).snapshot;
    if (snap && (!snap.zones[o.band] || snap.mode !== o.mode)) return reject('Review this coverage again.');
    const map = build(site, snap, o);
    const pins = placement(map, o, body.skip);
    if (!pins) return reject('Select a supported pin count and keep the center included.');
    const total = (map.pins.length - body.skip.length) * (await sessionPrice());
    if (
      total !== body.quote ||
      body.name !== site.name ||
      map.center.join(',') !== body.center ||
      (site.domain || '') !== body.domain ||
      (site.kgmid || '') !== body.kgmid
    )
      return reject('Settings changed. Reload before reviewing again.', 409);
    // Reuse production billing (including its atomic balance check), fleet,
    // scheduling, retry keys, and reporting. One standard Chrome scan per term.
    const spec = {
      ...pins,
      targetBusiness: site.name,
      targetDomain: site.domain,
      targetKgmid: site.kgmid,
      centerLat: map.center[0],
      centerLng: map.center[1],
      spacingKm: km(o.miles),
      keyword: body.keyword.trim(),
      targetType: 'mobile_chrome',
      trackAiOverviews: true,
      network: 'mobile',
      ispMode: 'any',
      isps: [],
      scheduleType: 'once',
      speed: body.timing === 'now' ? 'now' : 'scheduled',
      ...(body.timing === 'queue'
        ? { when: 'asap' }
        : body.timing === 'later'
          ? { repeat: 'once', scheduleDate: body.date, scheduleAt: body.time, scheduleTimezone: body.tz }
          : {}),
    };
    return await createScan(
      new Request(new URL('/api/scans/create', req.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(spec),
      }),
    );
  } catch (e) {
    if (e instanceof CoverageError) return reject(e.message, 409);
    return errorResponse(e);
  }
}
