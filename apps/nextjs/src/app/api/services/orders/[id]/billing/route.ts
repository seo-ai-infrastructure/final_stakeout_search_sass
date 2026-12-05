import { requireServiceAccount, serviceErrorResponse, serviceResponse } from '@/lib/serviceAccess';
import { serviceBillingAction } from '@/lib/services';
import { assertAccountOwner } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** A buyer manages only their own order; cancellation takes effect at the paid period's end. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireServiceAccount();
    const body = await req.json() as { action?: unknown };
    if (body.action === 'cancel' || body.action === 'portal') await assertAccountOwner();
    return serviceResponse(await serviceBillingAction(user, (await params).id, body.action, new URL(req.url).origin));
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
