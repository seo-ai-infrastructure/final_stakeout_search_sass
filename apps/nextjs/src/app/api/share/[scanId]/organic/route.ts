import { hostOf } from '@stakeout/core/brandHost';
import { InputError } from '@stakeout/core/grid';
import { brandForShare } from '@/lib/brandShare';
import { errorResponse } from '@/lib/api';
import { organicForShare, organicPageFromUrl } from '@/lib/organicReport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request, c: { params: Promise<{ scanId: string }> }) {
  try {
    const token = (await c.params).scanId;
    if (!(await brandForShare(token, hostOf(req.headers))).allowed) throw new InputError('Report unavailable.', 404);
    const data = await organicForShare(token, organicPageFromUrl(req.url));
    return Response.json(data, { headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
  } catch (error) { return errorResponse(error); }
}
