import { POST as saveBusiness } from '@/app/api/businesses/route';
import { market, InputError } from '@stakeout/core/grid';
import { pilot } from '../pilot';
import { CoverageError } from '../geometry';
import { searchAddresses } from '../sources';
import { hasHistory } from '../cache';
import type { Site } from '../plan';

export const maxDuration = 90;
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
export async function POST(req: Request) {
  try {
    const data = await pilot();
    if (!data) return reply({ error: 'Not found' }, 404);
    if (
      req.headers.get('origin') !== 'https://' + req.headers.get('host') ||
      !req.headers.get('content-type')?.startsWith('application/json')
    )
      return reply({ error: 'Use the private builder.' }, 403);
    const body = await req.json();
    if (body?.action === 'history') {
      const site = data.sites.find((s: Site) => s.id === body.id);
      if (!site) return reply({ error: 'Choose a saved business.' }, 404);
      return reply({ eligible: await hasHistory(data, site) });
    }
    if (body?.action === 'search') {
      const text = typeof body.query === 'string' ? body.query.trim() : '';
      if (text.length < 3 || text.length > 250) return reply({ error: 'Enter a US address, city or ZIP.' }, 400);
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
