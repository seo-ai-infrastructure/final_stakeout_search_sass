import { requireServiceAccount, serviceErrorResponse, serviceResponse } from '@/lib/serviceAccess';
import { stripeConfigured } from '@/lib/stripe';
import { clientsFor, ordersFor, startService } from '@/lib/services';
import { CONSULT_BOOKING_URL, availableServices } from '@/lib/serviceCatalog';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** GET /api/services: the services, the account's clients and its paid orders (admins: everyone's). */
export async function GET() {
  try {
    const u = await requireServiceAccount();
    const [clients, orders] = await Promise.all([clientsFor(u), ordersFor(u)]);
    return serviceResponse({ ready: stripeConfigured(), services: availableServices(), clients, orders, admin: u.role === 'ADMIN', bookingUrl: CONSULT_BOOKING_URL });
  } catch (e) {
    return serviceErrorResponse(e);
  }
}

/** POST /api/services { service, option?, client, intake } or { client, items: [{ service, option?, intake }] }: Stripe's checkout for the order ({ url }). */
export async function POST(req: Request) {
  try {
    const u = await requireServiceAccount();
    return serviceResponse(await startService(u, await req.json(), new URL(req.url).origin));
  } catch (e) {
    return serviceErrorResponse(e);
  }
}
