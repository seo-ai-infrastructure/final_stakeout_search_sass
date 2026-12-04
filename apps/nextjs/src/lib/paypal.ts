import { InputError } from '@stakeout/core/grid';
import { paypalBase, paypalProblem } from './paypalBase';

/**
 * PayPal's Orders API, for the Test Lab's checkout only (everything else on the site is paid on
 * Stripe). Settings on Vercel: NEXT_PUBLIC_PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET from the same
 * PayPal app, PAYPAL_API_BASE ("live" for real payments; unset means the sandbox), and optionally
 * PAYPAL_MERCHANT_ID to pin the account that is paid.
 */
const clientId = () => (process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID || process.env.PAYPAL_CLIENT_ID || '').trim();
const secret = () => (process.env.PAYPAL_CLIENT_SECRET ?? '').trim();
export const paypalConfigured = () => Boolean(clientId() && secret());
export const paypalSandbox = () => { try { return paypalBase(process.env.PAYPAL_API_BASE).includes('sandbox'); } catch { return true; } };
/** The merchant account orders must pay, when one is pinned. */
export const merchantId = (): string => (process.env.PAYPAL_MERCHANT_ID ?? '').trim();

export async function paypal<T = Record<string, unknown>>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown, requestId?: string): Promise<T> {
  let base: string;
  try {
    base = paypalBase(process.env.PAYPAL_API_BASE);
  } catch (e) {
    throw new InputError((e as Error).message, 503);
  }
  if (!paypalConfigured()) throw new InputError('PayPal checkout is not switched on yet.', 503);
  const auth = await fetch(base + '/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(clientId() + ':' + secret()).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (!auth.ok) {
    console.error('[paypal] sign-in refused:', auth.status, 'at', base);
    throw new InputError('PayPal did not accept the client ID and secret. They must come from the same PayPal app, in the same environment as PAYPAL_API_BASE.', 503);
  }
  const token = ((await auth.json()) as { access_token?: string }).access_token;
  const response = await fetch(base + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(requestId ? { 'PayPal-Request-Id': requestId } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    // PayPal says exactly what it refused: kept in the log, and said to the buyer in plain words.
    const detail = (await response.json().catch(() => null)) as { name?: string; message?: string; debug_id?: string; details?: { issue?: string; field?: string; description?: string }[] } | null;
    const first = detail?.details?.[0];
    const issue = String(first?.issue ?? detail?.name ?? 'HTTP ' + response.status);
    console.error('[paypal]', method, path.split('?')[0], response.status, issue, first?.field ?? '', first?.description ?? detail?.message ?? '', 'debug_id=' + (detail?.debug_id ?? ''));
    const err = new InputError(paypalProblem(issue, String(first?.field ?? '')), 502);
    Object.assign(err, { issue });
    throw err;
  }
  return (await response.json()) as T;
}
