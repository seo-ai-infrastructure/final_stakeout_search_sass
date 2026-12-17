import { requireServiceAccount, serviceErrorResponse, serviceResponse } from '@/lib/serviceAccess';
import { stripeConfigured } from '@/lib/stripe';
import { clientsFor, ordersFor, startService } from '@/lib/services';
import { CONSULT_BOOKING_URL, availableServices } from '@/lib/serviceCatalog';
import { assertAccountOwner, teamSession } from '@/lib/auth';
import { metaCheckoutContext } from '@/lib/metaCapi';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** GET /api/services: the services, the account's clients and its paid orders (admins: everyone's). */
export async function GET() {
  try {
    const u = await requireServiceAccount();
    const [clients, orders, team] = await Promise.all([clientsFor(u), ordersFor(u), teamSession()]);
    const canManageBilling = !team || team.paused;
    return serviceResponse({ ready: stripeConfigured(), services: availableServices(), clients, orders: orders.map(order => ({ ...order, canManageBilling: canManageBilling && order.canManageBilling })), canManageBilling, admin: u.role === 'ADMIN', bookingUrl: CONSULT_BOOKING_URL });
  } catch (e) {
    return serviceErrorResponse(e);
  }
}

/** POST /api/services { service, option?, client, intake } or { client, items: [{ service, option?, intake }] }: Stripe's checkout for the order ({ url }). */
export async function POST(req: Request) {
  try {
    const u = await requireServiceAccount();
    const body = await req.json();
    if (body?.billing === 'monthly' || Array.isArray(body?.items) && body.items.some((item: { billing?: unknown } | null) => item?.billing === 'monthly')) await assertAccountOwner();
    return serviceResponse(await startService(u, body, new URL(req.url).origin, metaCheckoutContext(req)));
  } catch (e) {
    return serviceErrorResponse(e);
  }
}
