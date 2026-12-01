import { errorResponse } from '@/lib/api';
import { ask, vote } from '@/lib/webinar';

export const dynamic = 'force-dynamic';

/** POST /api/webinar/questions { slug, body }: asks a question. { slug, vote: <id> }: adds or takes back this browser's vote. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const slug = typeof b.slug === 'string' ? b.slug : '';
    return Response.json(b.vote !== undefined ? await vote(slug, b.vote, req) : await ask(slug, b, req));
  } catch (e) {
    return errorResponse(e);
  }
}
