import { errorResponse } from '@/lib/api';
import { InputError } from '@stakeout/core/grid';
import { confirmCourse, courseCheckout, courseView, saveCourseLesson, setVideo } from '@/lib/course';
import { assertCourseMutationRequest } from '@/lib/courseValidation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

/** GET /api/course: the course as this visitor may see it. */
export async function GET() {
  try {
    return Response.json(await courseView(), { headers: privateHeaders });
  } catch (e) {
    const response = errorResponse(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}

/** Explicit checkout, confirmation, lesson editing, or the legacy video-only action. */
export async function POST(req: Request) {
  try {
    assertCourseMutationRequest(req);
    const text = await req.text();
    if (text.length > 250_000) throw new InputError('This lesson is too large to save.', 413);
    const b = JSON.parse(text) as Record<string, unknown>;
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new InputError('Invalid request.');
    let result;
    if (b.lesson !== undefined) result = await saveCourseLesson(b);
    else if (typeof b.confirm === 'string') result = await confirmCourse(b.confirm);
    else if (b.video !== undefined) result = await setVideo(b.video, b.youtube);
    else if (b.checkout === true) result = await courseCheckout(new URL(req.url).origin);
    else throw new InputError('Choose a course action.', 400);
    return Response.json(result, { headers: privateHeaders });
  } catch (e) {
    const response = errorResponse(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
