import { GOOGLE_ID_NEEDED, GOOGLE_ID_NOT_FOUND } from '@stakeout/core/businessIds';
import { giveGoogleId, missingGoogleIds } from '@stakeout/core/googleIds';
import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { getAuthenticatedUser } from '@/lib/auth';
import { resolveGoogleId } from '@/lib/googleId';
import { NO_BUSINESS } from '@/lib/pocketInput';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function adminOnly() {
  if ((await getAuthenticatedUser()).role !== 'ADMIN') throw new InputError('Admins only.', 403);
}

/** GET /api/admin/google-ids: every account's businesses that have no Google ID, the last scanned first. */
export async function GET() {
  try {
    await adminOnly();
    return Response.json({ businesses: (await missingGoogleIds()).filter((b) => b.name !== NO_BUSINESS) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/admin/google-ids { key, googleId }: puts the ID (or the one a Google link holds) on that business and its earlier scans. */
export async function POST(req: Request) {
  try {
    await adminOnly();
    const { key, googleId } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof key !== 'string' || !key || key.length > 128) throw new InputError('Choose a business from the list.');
    if (typeof googleId !== 'string' || !googleId.trim()) throw new InputError(GOOGLE_ID_NEEDED);
    const kgmid = await resolveGoogleId(googleId);
    if (!kgmid) throw new InputError(GOOGLE_ID_NOT_FOUND);
    const done = await giveGoogleId(key, kgmid);
    if (!done) throw new InputError('This business already has an ID. Reload the page.', 409);
    return Response.json({ kgmid, ...done });
  } catch (e) {
    return errorResponse(e);
  }
}
