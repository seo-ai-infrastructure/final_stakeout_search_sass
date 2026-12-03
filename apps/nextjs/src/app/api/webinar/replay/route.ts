import { errorResponse } from '@/lib/api';
import { getAuthenticatedUser } from '@/lib/auth';
import { fulfilReplay, replayCheckout } from '@/lib/webinar';

export const dynamic = 'force-dynamic';

/**
 * POST /api/webinar/replay { slug }: starts the checkout for a webinar's replay and returns the
 * address of Stripe's payment page. { slug, confirm: <checkout id> }: the buyer is back from Stripe.
 * Signed-in accounts only.
 */
export async function POST(req: Request) {
  try {
    const u = await getAuthenticatedUser();
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const slug = typeof b.slug === 'string' ? b.slug : '';
    if (typeof b.confirm === 'string') return Response.json(await fulfilReplay(b.confirm, u.id));
    return Response.json(await replayCheckout(slug, u, new URL(req.url).origin));
  } catch (e) {
    return errorResponse(e);
  }
}
