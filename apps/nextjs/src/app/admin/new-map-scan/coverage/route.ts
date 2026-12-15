import { pilot } from '../pilot';
import { resolveCoverage } from '../cache';
import { CoverageError } from '../geometry';
import type { Site } from '../plan';

export const maxDuration = 180;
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
      return reply({ error: 'Use your private builder.' }, 403);
    const input = await req.json();
    const site = data.sites.find((s: Site) => s.id === input?.id);
    if (!site) return reply({ error: 'Choose your saved business.' }, 400);
    return reply(await resolveCoverage(data, site, input.selection, input.refresh === true ? 'refresh' : 'read'));
  } catch (e) {
    if (e instanceof CoverageError) return reply({ error: e.message }, 422);
    return reply({ error: 'Coverage unavailable. Refresh and try again.' }, 503);
  }
}
