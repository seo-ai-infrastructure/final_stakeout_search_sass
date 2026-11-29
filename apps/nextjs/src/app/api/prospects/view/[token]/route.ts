import { InputError } from '@stakeout/core/grid';
import { hostOf } from '@stakeout/core/brandHost';
import { errorResponse } from '@/lib/api';
import { brandForEmbed } from '@/lib/brandShare';
import { prospectOwner, prospectReport } from '@/lib/prospects';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** The visibility report behind a prospect's link: about that business alone, under its owner's brand. Public, never indexed, never a paid lookup. */
export async function GET(req: Request, c: { params: Promise<{ token: string }> }) {
  try {
    const token = (await c.params).token;
    const owner = await prospectOwner(token);
    if (!owner) throw new InputError('Report unavailable.', 404);
    const { brand } = await brandForEmbed(owner, hostOf(req.headers)).catch(() => ({ brand: null }));
    return Response.json(await prospectReport(token, brand, 'visibility'), { headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
  } catch (e) {
    return errorResponse(e);
  }
}
