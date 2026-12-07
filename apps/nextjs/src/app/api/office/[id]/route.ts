import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeRequest, officeResponse } from '@/lib/officeAccess';
import { InputError } from '@stakeout/core/grid';
import { cancelOfficeWorkOrder, getOfficeWorkOrder } from '@stakeout/core/officeRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function GET(_req: Request, context: Context) {
  try {
    const user = await getAuthenticatedUser();
    const order = await getOfficeWorkOrder(user.id, (await context.params).id);
    if (!order) throw new InputError('Assignment unavailable.', 404);
    return officeResponse({ order });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, context: Context) {
  try {
    const user = await getAuthenticatedUser();
    const body = await officeRequest(req);
    if (body.action !== 'cancel') throw new InputError('Unsupported assignment action.');
    const order = await cancelOfficeWorkOrder(user.id, (await context.params).id);
    if (!order) throw new InputError('Assignment unavailable.', 404);
    return officeResponse({ order });
  } catch (error) { return errorResponse(error); }
}
