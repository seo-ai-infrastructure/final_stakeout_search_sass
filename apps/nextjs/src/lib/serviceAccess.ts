import { getAuthenticatedUser } from './auth';
import { errorResponse } from './api';
import { servicesGate } from './serviceCatalog';

/** Every signed-in account may use fulfillment. Keep the existing agency/agent account context. */
export async function requireServiceAccount() {
  const user = await getAuthenticatedUser();
  if (!user?.id) throw new Error('UNAUTHORIZED');
  servicesGate(user);
  return user;
}

/** Catalog prices, client context, orders and checkout responses are account-only data. */
const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' };

export function serviceResponse(value: unknown) {
  return Response.json(value, { headers: privateHeaders });
}

export function serviceErrorResponse(error: unknown) {
  const response = errorResponse(error);
  for (const [key, value] of Object.entries(privateHeaders)) response.headers.set(key, value);
  return response;
}
