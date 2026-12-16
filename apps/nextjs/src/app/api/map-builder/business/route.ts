import { reserveLookup } from '@/app/admin/new-map-scan/lookupLimit';
import { POST as saveBusiness } from '@/app/api/businesses/route';
import { market, InputError } from '@stakeout/core/grid';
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
      if (text.length < 3 || text.length > 250) return reply({ error: 'Enter a US address, city or ZIP.' }, 400);
      await reserveLookup(data.owner);
      return reply({ places: await searchAddresses(text) });
    }
    if (body?.action !== 'create') return reply({ error: 'Choose a business action.' }, 400);
    const { name, domain, kgmid, centerLabel, centerLat, centerLng, keywords } = body;
    if (
      !Number.isFinite(centerLat) ||
      !Number.isFinite(centerLng) ||
      Math.abs(centerLat) > 85 ||
      Math.abs(centerLng) > 180 ||
      typeof centerLabel !== 'string' ||
      !centerLabel.trim()
    )
      return reply({ error: 'Choose a location for this business.' }, 400);
    market(centerLat, centerLng);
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
