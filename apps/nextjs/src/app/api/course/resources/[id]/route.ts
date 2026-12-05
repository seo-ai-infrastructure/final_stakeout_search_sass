import { errorResponse } from '@/lib/api';
import { publishedCourseResource } from '@/lib/course';
import { courseResourceDestination } from '@/lib/courseResources';
import { courseLessonNumber, courseResourceId } from '@/lib/courseValidation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const lesson = courseLessonNumber(new URL(req.url).searchParams.get('lesson'));
    const id = courseResourceId((await params).id);
    const resource = await publishedCourseResource(lesson, id);
    const destination = await courseResourceDestination(lesson, resource);
    return new Response(null, { status: 302, headers: { Location: destination, 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'Referrer-Policy': 'no-referrer' } });
  } catch (e) {
    const response = errorResponse(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
