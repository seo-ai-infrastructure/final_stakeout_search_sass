import { errorResponse } from '@/lib/api';
import { getAuthenticatedUser } from '@/lib/auth';
import { manage, setWatched, videosFor } from '@/lib/learning';

export const dynamic = 'force-dynamic';

/** GET /api/learning: the Learning Center's videos, for any signed-in account. */
export async function GET() {
  try {
    return Response.json(await videosFor(await getAuthenticatedUser()), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/learning { watched: id, on? }: mark a video watched or not. { add } | { update } | { remove }: admin only. */
export async function POST(req: Request) {
  try {
    const u = await getAuthenticatedUser();
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.watched !== undefined) return Response.json(await setWatched(u, b.watched, b.on));
    return Response.json(await manage(u, b));
  } catch (e) {
    return errorResponse(e);
  }
}
