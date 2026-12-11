import { InputError } from '@stakeout/core/grid';
import { isOfficeBillingInterval } from '@stakeout/core/officePlan';
import { assertAccountOwner, getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { createOfficeCheckout, createOfficePortal, getOfficeBillingStatus } from '@/lib/officeBilling';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const safePath = (v: unknown) =>
  typeof v === 'string' && /^\/[A-Za-z0-9\-._~/?=&%]*$/.test(v) && !v.startsWith('//')
    ? v.split('?')[0]
    : '/office';

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    return Response.json(await getOfficeBillingStatus(user.id), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    await assertAccountOwner();
    const body = (await req.json().catch(() => ({}))) as {
      interval?: unknown;
      returnTo?: unknown;
      portal?: unknown;
    };
    const origin = new URL(req.url).origin;
    const returnUrl = origin + safePath(body.returnTo);

    if (body.portal === true) {
      return Response.json({ url: await createOfficePortal(user.id, returnUrl), portal: true });
    }

    const interval = body.interval === undefined ? 'month' : body.interval;
    if (!isOfficeBillingInterval(interval)) {
      throw new InputError('Choose monthly or yearly billing.');
    }

    const result = await createOfficeCheckout(user, { interval, returnUrl });
    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
