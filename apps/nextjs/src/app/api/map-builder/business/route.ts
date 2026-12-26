import { reserveLookup } from '@/app/admin/new-map-scan/lookupLimit';
import { POST as saveBusiness } from '@/app/api/businesses/route';
import { market, InputError } from '@stakeout/core/grid';
import { isUk } from '@stakeout/core/ukPlaces';
import { GOOGLE_ID_NEEDED, GOOGLE_ID_NOT_FOUND } from '@stakeout/core/businessIds';
import { giveGoogleId } from '@stakeout/core/googleIds';
import { resolveGoogleId } from '@/lib/googleId';
import { workspace, savedSite } from '@/app/admin/new-map-scan/workspace';
import { CoverageError } from '@/app/admin/new-map-scan/geometry';
import { searchAddresses } from '@/app/admin/new-map-scan/sources';
import { hasHistory } from '@/app/admin/new-map-scan/cache';

export const maxDuration = 90;
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
export async function POST(req: Request) {
  try {
    const data = await workspace();
    if (!data) return reply({ error: 'Sign in to use the scan builder.' }, 401);
    if (req.headers.get('x-scan-workspace') !== data.key)
      return Response.json({ error: 'Workspace changed. Reload this page before continuing.' }, { status: 409 });
    if (
      req.headers.get('origin') !== 'https://' + req.headers.get('host') ||
      !req.headers.get('content-type')?.startsWith('application/json')
    )
      return reply({ error: 'Use the scan builder.' }, 403);
    const body = await req.json();
    if (body?.action === 'history') {
      const site = await savedSite(data, body.id);
      if (!site) return reply({ error: 'Choose a saved business.' }, 404);
      return reply({ eligible: await hasHistory(data, site) });
    }
    if (body?.action === 'search') {
      const text = typeof body.query === 'string' ? body.query.trim() : '';
      if (text.length < 3 || text.length > 250) return reply({ error: data.uk ? 'Enter a US or UK address, town or postcode.' : 'Enter a US address, city or ZIP.' }, 400);
      await reserveLookup(data.owner);
      return reply({ places: await searchAddresses(text, data.uk) });
    }
    if (body?.action === 'identify') {
      // A business saved before the ID was required gets it here, and so do its earlier scans.
      if (!(await savedSite(data, body.id))) return reply({ error: 'Choose a saved business.' }, 404);
      if (typeof body.kgmid !== 'string' || !body.kgmid.trim()) return reply({ error: GOOGLE_ID_NEEDED }, 400);
      const kgmid = await resolveGoogleId(body.kgmid);
      if (!kgmid) return reply({ error: GOOGLE_ID_NOT_FOUND }, 400);
      await giveGoogleId(body.id, kgmid, data.owner);
      return reply({ business: await savedSite(data, body.id) });
    }
    if (body?.action !== 'create') return reply({ error: 'Choose a business action.' }, 400);
    const { name, domain, centerLabel, centerLat, centerLng, keywords } = body;
    if (typeof body.kgmid !== 'string' || !body.kgmid.trim()) return reply({ error: GOOGLE_ID_NEEDED }, 400);
    const kgmid = await resolveGoogleId(body.kgmid);
    if (!kgmid) return reply({ error: GOOGLE_ID_NOT_FOUND }, 400);
    if (
      !Number.isFinite(centerLat) ||
      !Number.isFinite(centerLng) ||
      Math.abs(centerLat) > 85 ||
      Math.abs(centerLng) > 180 ||
      typeof centerLabel !== 'string' ||
      !centerLabel.trim()
    )
      return reply({ error: 'Choose a location for this business.' }, 400);
    if (isUk(market(centerLat, centerLng).stateCode) && !data.uk) return reply({ error: 'Scans run in the United States only for now.' }, 400);
    // Reuse canonical name, site, share-link, keyword and account-limit validation.
    return saveBusiness(
      new Request(new URL('/api/businesses', req.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          domain,
          kgmid,
          centerLabel,
          centerLat,
          centerLng,
          keywords,
          targetType: 'mobile_chrome',
          gridSize: 5,
          spacingKm: 1.60934,
          ispMode: 'any',
          isps: [],
          trackAiOverviews: true,
          scheduleType: 'once',
        }),
      }),
    );
  } catch (e) {
    if (e instanceof InputError || e instanceof CoverageError) return reply({ error: e.message }, 400);
    return reply({ error: 'Unable to finish that request. Check your saved businesses and try again.' }, 503);
  }
}
