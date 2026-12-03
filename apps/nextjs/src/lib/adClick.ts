import { db } from '@stakeout/db';
import { stripe } from '@/lib/stripe';
import { AD_CLICK_COOKIE, adClickOf } from '@/lib/ga';

/** The ad click ID a request carries in its cookie ("gclid:<id>"), or null. */
export const adClickFrom = (req: Request): string | null => {
  const m = new RegExp('(?:^|;\\s*)' + AD_CLICK_COOKIE + '=([^;]+)').exec(req.headers.get('cookie') ?? '');
  return adClickOf(m?.[1]);
};

/** Keeps the click ID on the account, once: the first ad that brought them is the one that counts. */
export async function saveAdClick(userId: string, click: string | null) {
  if (!click) return;
  await db.$executeRaw`UPDATE "User" SET "gclid" = ${click}, "gclidAt" = now() WHERE id = ${userId} AND "gclid" IS NULL`.catch((e) => console.error('[adclick] not saved:', (e as Error).message));
}

/**
 * After a paid checkout: the account's click ID goes on its Stripe customer (metadata), so a later
 * invoice paid off the site can be matched to the ad. `fallback` is a click ID the checkout itself
 * carried (a pocket test bought before the account existed). Never fails the caller.
 */
export async function adClickToStripe(o: { customer?: unknown; email?: string | null; userId?: string | null; fallback?: string | null }) {
  try {
    if (typeof o.customer !== 'string' || !o.customer.startsWith('cus_')) return;
    const rows = o.userId
      ? await db.$queryRaw<{ id: string; gclid: string | null }[]>`SELECT id, "gclid" FROM "User" WHERE id = ${o.userId} LIMIT 1`
      : o.email
        ? await db.$queryRaw<{ id: string; gclid: string | null }[]>`SELECT id, "gclid" FROM "User" WHERE lower(email) = ${o.email.toLowerCase()} LIMIT 1`
        : [];
    const u = rows[0];
    const fallback = adClickOf(o.fallback ?? null);
    if (u && !u.gclid && fallback) await saveAdClick(u.id, fallback);
    const click = u?.gclid ?? fallback;
    if (!click) return;
    const [kind, id] = click.split(':');
    await stripe('/customers/' + o.customer, 'POST', { metadata: { [kind]: id } });
  } catch (e) {
    console.error('[adclick] stripe customer not tagged:', (e as Error).message);
  }
}
