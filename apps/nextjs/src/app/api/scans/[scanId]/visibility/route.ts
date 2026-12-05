import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { visibilityForScan } from '@/lib/visibilityReport';
import { reportPageFromUrl } from '@/lib/visibilityHistory';
import { InputError } from '@stakeout/core/grid';

export const maxDuration = 60;

type C = { params: Promise<{ scanId: string }> };

/**
 * The data behind the visibility report (/reports/visibility.html?scan=…) for someone signed in:
 * their own scan and their other scans of the same business (an admin: any scan, with its owner's).
 */
export async function GET(req: Request, c: C) {
  try {
    const id = (await c.params).scanId;
    const me = await getAuthenticatedUser();
    let page;
    try { page = reportPageFromUrl(req.url); }
    catch (e) { throw new InputError(e instanceof Error ? e.message : 'Invalid report page.', 400); }
    return Response.json(await visibilityForScan(id, me, page), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
