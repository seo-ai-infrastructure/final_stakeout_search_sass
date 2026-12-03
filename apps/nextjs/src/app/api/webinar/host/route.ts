import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { getAuthenticatedUser } from '@/lib/auth';
import { hostView, moderate, sendBatch, sendInvite, setState } from '@/lib/webinar';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function host() {
  const u = await getAuthenticatedUser();
  if (u.role !== 'ADMIN') throw new InputError('Not found.', 404);
}

/** GET /api/webinar/host?slug=<slug>: sign-ups, questions and where the session stands. Admin only. */
export async function GET(req: Request) {
  try {
    await host();
    return Response.json(await hostView(new URL(req.url).searchParams.get('slug') ?? ''), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/webinar/host { slug, stage?, youtube? } | { slug, question, hidden?, answered? } | { slug, send }. Admin only. */
export async function POST(req: Request) {
  try {
    await host();
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const slug = typeof b.slug === 'string' ? b.slug : '';
    // { invite: true } sends the invitation to account holders; { invite: '<address>' } sends one test copy.
    if (b.invite !== undefined) return Response.json(await sendInvite(slug, typeof b.invite === 'string' ? b.invite : undefined));
    if (b.send !== undefined) return Response.json(await sendBatch(slug, b.send));
    if (b.question !== undefined) return Response.json(await moderate(slug, b.question, b));
    await hostView(slug);
    return Response.json(await setState(slug, { stage: b.stage, youtube: b.youtube, meet: b.meet }));
  } catch (e) {
    return errorResponse(e);
  }
}
