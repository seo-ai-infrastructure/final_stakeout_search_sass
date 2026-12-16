import { workspace, savedSite } from '@/app/admin/new-map-scan/workspace';
import { resolveCoverage } from '@/app/admin/new-map-scan/cache';
import { CoverageError } from '@/app/admin/new-map-scan/geometry';

export const maxDuration = 180;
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
    const input = await req.json();
    const site = await savedSite(data, input?.id);
    if (!site) return reply({ error: 'Choose your saved business.' }, 400);
    return reply(await resolveCoverage(data, site, input.selection, input.refresh === true ? 'refresh' : 'read'));
  } catch (e) {
    if (e instanceof CoverageError) return reply({ error: e.message }, 422);
    return reply({ error: 'Coverage unavailable. Refresh and try again.' }, 503);
  }
}
