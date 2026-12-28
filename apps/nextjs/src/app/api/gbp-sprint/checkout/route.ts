import { randomUUID } from 'node:crypto';
import { InputError } from '@stakeout/core/grid';
import { createSprintCheckout } from '@/lib/gbpSprint';
import { limitIp } from '@/lib/limits';

export async function POST(req: Request) {
  if (req.headers.get('sec-fetch-site') === 'cross-site' || !req.headers.get('content-type')?.startsWith('application/json'))
    return new Response(null, {status: 403});
  try {
    await limitIp(req, 'gbp-sprint-checkout', 12, 60);
    const body = await req.json().catch(() => null);
    const url = await createSprintCheckout(body?.count, randomUUID());
    return Response.json({url}, {headers:{'Cache-Control':'private, no-store'}});
  } catch (err) {
    const status = err instanceof InputError ? err.status : 503;
    console.warn('[gbp-sprint] checkout unavailable', status);
    return Response.json({error: 'Unable to open checkout.'}, {status});
  }
}
