import { requireServiceAccount, serviceErrorResponse, serviceResponse } from '@/lib/serviceAccess';
import { updateOrder } from '@/lib/services';

export const dynamic = 'force-dynamic';

/** PATCH /api/services/orders/:id { status?, deliverableUrl? }: an admin moves an order along. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const u = await requireServiceAccount();
    await updateOrder(u, (await params).id, await req.json());
    return serviceResponse({ ok: true });
  } catch (e) {
    return serviceErrorResponse(e);
  }
}
