import { InputError } from '@stakeout/core/grid';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { workspace, savedSite } from '@/app/admin/new-map-scan/workspace';
import { resolveCoverage } from '@/app/admin/new-map-scan/cache';
import { CoverageError } from '@/app/admin/new-map-scan/geometry';
import { loopLayout, reviewed } from '@/components/conversation/layout';
import { launchConversationScan } from '@/lib/conversationScanLaunch';
import { errorResponse } from '@/lib/api';

export const maxDuration = 300;
export async function POST(req: Request) {
  try {
    const data = await workspace();
    if (!data) throw new InputError('Sign in to your workspace.', 401);
    if (req.headers.get('x-scan-workspace') !== data.key)
      throw new InputError('Workspace changed. Reload before scanning.', 409);
    if (
      req.headers.get('origin') !== 'https://' + req.headers.get('host') ||
      req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json'
    )
      throw new InputError('Use the signed-in builder.', 403);
    const key = req.headers.get('idempotency-key');
    if (!key || !requestKeyValid(key)) throw new InputError('A valid launch key is required.');
    const body = await req.json();
    const site = await savedSite(data, body?.siteId);
    if (!site || !body.choice) throw new InputError('Choose a saved business.');
    const { choice } = body;
    const snapshot = choice.selection
      ? (await resolveCoverage(data, site, choice.selection, 'launch', body.revision)).snapshot
      : null;
    const layout = loopLayout(site, choice, snapshot);
    const coordinates = reviewed(layout, body.skip);
    // Never use client-supplied coordinates to dispatch. Compare the review to the server plan.
    if (
      body.business !== site.name ||
      JSON.stringify(coordinates) !== JSON.stringify(body.coordinates) ||
      coordinates.length !== body.sessions
    )
      throw new InputError('The business or coverage changed. Reload and review the map.', 409);
    const scanId = await launchConversationScan(
      data.owner,
      key,
      {
        prompts: body.prompts,
        credits: coordinates.length,
        pointCount: coordinates.length,
        targetBusiness: site.name,
        centerLat: layout.center[0],
        centerLng: layout.center[1],
      },
      'lab',
      {
        siteId: site.id,
        domain: site.domain,
        kgmid: site.kgmid,
        coordinates,
        miles: choice.miles,
        shape: choice.selection?.mode ?? choice.pattern,
      },
    );
    return Response.json({ scanId }, { status: 202, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return errorResponse(e instanceof CoverageError ? new InputError(e.message, 422) : e);
  }
}
