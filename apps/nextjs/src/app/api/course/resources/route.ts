import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { requireCourseAdmin } from '@/lib/course';
import { beginCourseUpload, finishCourseUpload } from '@/lib/courseResources';
import { assertCourseMutationRequest, courseLessonNumber } from '@/lib/courseValidation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    assertCourseMutationRequest(req);
    const u = await requireCourseAdmin();
    const raw = await req.text();
    if (raw.length > 8_192) throw new InputError('Invalid upload request.', 413);
    const b = JSON.parse(raw) as Record<string, unknown>;
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new InputError('Invalid upload request.');
    const lesson = courseLessonNumber(b.lesson);
    const result = b.complete !== undefined
      ? await finishCourseUpload(u, lesson, b.complete)
      : await beginCourseUpload(u, lesson, b);
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch (e) {
    const response = errorResponse(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
