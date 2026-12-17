import { errorResponse } from '@/lib/api';
import { labCheckout, labState } from '@/lib/lab';
import { metaCheckoutContext } from '@/lib/metaCapi';

export const dynamic = 'force-dynamic';

/** GET /api/lab: whether the doors are open, which ways to pay work, and the seats left. */
export async function GET() {
  try {
    return Response.json(await labState(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/lab { tier, provider: 'paypal' | 'stripe' }: opens that payment page. No account needed. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json(await labCheckout(b.tier, 'stripe', new URL(req.url).origin, metaCheckoutContext(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
