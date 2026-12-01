import { errorResponse } from '@/lib/api';
import { publicView } from '@/lib/webinar';

export const dynamic = 'force-dynamic';

/** GET /api/webinar?slug=<slug>: what the webinar page shows now: its stage, the video once live, whether this browser has a seat, and the questions. */
export async function GET(req: Request) {
  try {
    return Response.json(await publicView(new URL(req.url).searchParams.get('slug') ?? ''), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
