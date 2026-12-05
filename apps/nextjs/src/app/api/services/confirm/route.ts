import { InputError } from '@stakeout/core/grid';
import { requireServiceAccount, serviceErrorResponse, serviceResponse } from '@/lib/serviceAccess';
import { confirmService } from '@/lib/services';

export const dynamic = 'force-dynamic';

/** POST /api/services/confirm { session }: the buyer is back from Stripe; the paid order is recorded. */
export async function POST(req: Request) {
  try {
    const u = await requireServiceAccount();
    const { session } = (await req.json()) as { session?: unknown };
    if (typeof session !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(session)) throw new InputError('Unknown checkout.');
    const order = await confirmService(session, u.id);
    if (!order) throw new InputError('Unknown order.', 404);
    return serviceResponse({ status: order.status, client: order.clientName, bookingUrl: order.bookingUrl });
  } catch (e) {
    return serviceErrorResponse(e);
  }
}
