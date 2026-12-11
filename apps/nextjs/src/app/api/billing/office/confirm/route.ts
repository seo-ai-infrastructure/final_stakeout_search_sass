import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess } from '@/lib/officeAccess';
import { confirmOfficeCheckout, getOfficeBillingStatus } from '@/lib/officeBilling';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    const body = (await req.json().catch(() => ({}))) as { sessionId?: unknown };
    if (typeof body.sessionId !== 'string' || !body.sessionId.trim()) {
      throw new InputError('Missing checkout session ID.');
    }
    await confirmOfficeCheckout(body.sessionId.trim(), user.id);
    const [access, billing] = await Promise.all([
      officeAccess(user),
      getOfficeBillingStatus(user.id),
    ]);
    return Response.json({ ok: true, access, billing }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
