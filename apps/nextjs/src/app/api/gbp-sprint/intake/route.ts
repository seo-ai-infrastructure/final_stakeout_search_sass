import { cookies } from 'next/headers';
import { InputError } from '@stakeout/core/grid';
import { submitSprint } from '@/lib/gbpSprint';
import { limitIp } from '@/lib/limits';

export async function POST(req: Request) {
  if (req.headers.get('sec-fetch-site') === 'cross-site' || !req.headers.get('content-type')?.startsWith('application/json'))
    return new Response(null, {status: 403});
  try {
    const id = (await cookies()).get('sp_receipt')?.value;
    if (!id) return Response.json({error: 'Reopen the private link in your confirmation email.'}, {status: 401});
    await limitIp(req, 'gbp-sprint-intake', 35, 60);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return Response.json({error:'Check the form and try again.'}, {status:400});
    return Response.json(await submitSprint(id, body), {headers:{'Cache-Control':'private, no-store'}});
  } catch (err) {
    const status = err instanceof InputError ? err.status : 503;
    const error = err instanceof InputError && (status < 500 || err.message.startsWith('Order saved.'))
      ? err.message : 'We couldn’t confirm your submission. Please retry or email support@stakeoutsearch.com.';
    return Response.json({error}, {status});
  }
}
