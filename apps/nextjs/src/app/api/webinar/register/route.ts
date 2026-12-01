import { errorResponse } from '@/lib/api';
import { register } from '@/lib/webinar';

export const dynamic = 'force-dynamic';

/** POST /api/webinar/register { slug, email, name?, url?, question? }: saves a seat and sends the confirmation. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json(await register(typeof b.slug === 'string' ? b.slug : '', b, req));
  } catch (e) {
    return errorResponse(e);
  }
}
