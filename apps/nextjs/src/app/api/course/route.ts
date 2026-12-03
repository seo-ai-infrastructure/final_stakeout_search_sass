import { errorResponse } from '@/lib/api';
import { confirmCourse, courseCheckout, courseView, setVideo } from '@/lib/course';

export const dynamic = 'force-dynamic';

/** GET /api/course: the course as this visitor may see it. */
export async function GET() {
  try {
    return Response.json(await courseView(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/course { checkout: true } | { confirm: <checkout id> } | admin: { video: 1-10, youtube: link or '' }. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof b.confirm === 'string') return Response.json(await confirmCourse(b.confirm));
    if (b.video !== undefined) return Response.json(await setVideo(b.video, b.youtube));
    return Response.json(await courseCheckout(new URL(req.url).origin));
  } catch (e) {
    return errorResponse(e);
  }
}
