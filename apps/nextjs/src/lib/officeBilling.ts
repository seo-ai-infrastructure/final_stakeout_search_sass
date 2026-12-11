/**
 * Stripe subscription lifecycle for Stakeout Office.
 * Mirrors apps/nextjs/src/lib/gbpBilling.ts using the repo's direct Stripe HTTP helper.
 */
import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import {
  OFFICE_ENDED_STATUSES,
  OFFICE_PLAN,
  isOfficeSubActive,
  officeLookupKey,
  officePlanCents,
  officeYearCents,
  planIncludesOffice,
  type OfficeBillingInterval,
} from '@stakeout/core/officePlan';
import { stripe, stripeConfigured } from '@/lib/stripe';

type StripeSubItem = {
  id: string;
  current_period_start?: number;
  current_period_end?: number;
  price?: { id: string; lookup_key?: string | null; recurring?: { interval?: string } | null };
};
type StripeSub = {
  id: string;
  status: string;
  customer: string;
  cancel_at_period_end?: boolean;
  current_period_start?: number;
  current_period_end?: number;
  items?: { data?: StripeSubItem[] };
  metadata?: Record<string, string>;
};
type StripeSession = {
  id: string;
  url?: string;
  mode?: string;
  status?: string;
  payment_status?: string;
  client_reference_id?: string | null;
  customer?: string | null;
  subscription?: string | null;
  metadata?: Record<string, string>;
};

export type OfficeBillingStatus = {
  active: boolean;
  status: string;
  interval: OfficeBillingInterval;
  periodEnd: string | null;
  cancelAtEnd: boolean;
  includedByPlan: boolean;
  hasSubscription: boolean;
  monthlyCents: number;
  yearlyCents: number;
  ready: boolean;
};

const intervalOf = (sub: StripeSub): OfficeBillingInterval =>
  (sub.items?.data ?? []).some((i) => i.price?.recurring?.interval === 'year') ? 'year' : 'month';

const periodOf = (sub: StripeSub) => ({
  start: sub.current_period_start ?? sub.items?.data?.[0]?.current_period_start ?? 0,
  end: sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? 0,
});

async function officeStripePrice(interval: OfficeBillingInterval): Promise<string> {
  const key = officeLookupKey(interval);
  const found = await stripe<{ data: { id: string }[] }>(
    '/prices?active=true&limit=1&lookup_keys[0]=' + encodeURIComponent(key),
  );
  if (found.data[0]) return found.data[0].id;
  const cents = officePlanCents(interval);
  const suffix = interval === 'year' ? ' (yearly)' : '';
  return (
    await stripe<{ id: string }>(
      '/prices',
      'POST',
      {
        currency: 'usd',
        unit_amount: cents,
        recurring: { interval },
        lookup_key: key,
        metadata: { product: 'office', interval },
        product_data: {
          name: `${OFFICE_PLAN.name}${suffix}`,
          unit_label: 'account',
        },
      },
      'price-' + key,
    )
  ).id;
}

async function existingCustomerId(userId: string): Promise<string | null> {
  const [officeSub, gbpSub, creditSub] = await Promise.all([
    db.officeSubscription.findUnique({ where: { userId }, select: { customerId: true } }).catch(() => null),
    db.gbpSub.findUnique({ where: { userId }, select: { customerId: true } }).catch(() => null),
    db.creditSub.findUnique({ where: { userId }, select: { customerId: true } }).catch(() => null),
  ]);
  return officeSub?.customerId ?? gbpSub?.customerId ?? creditSub?.customerId ?? null;
}

async function syncProductAccess(userId: string, active: boolean) {
  // Keep platform_product_access synchronized with paid Office subscriptions.
  await db.$executeRaw`
    INSERT INTO platform_product_access (user_id, product, granted_at, revoked_at)
    VALUES (${userId}, 'office', NOW(), ${active ? null : new Date()})
    ON CONFLICT (user_id, product)
    DO UPDATE SET
      revoked_at = ${active ? null : new Date()}
  `.catch((err) => {
    console.warn('[office-billing] platform_product_access sync skipped:', (err as Error).message);
  });
}

export async function getOfficeBillingStatus(userId: string): Promise<OfficeBillingStatus> {
  const [sub, gbp] = await Promise.all([
    db.officeSubscription.findUnique({ where: { userId } }).catch(() => null),
    db.gbpSub.findUnique({ where: { userId }, select: { accountPlan: true, status: true } }).catch(() => null),
  ]);
  const includedByPlan = Boolean(gbp && isOfficeSubActive(gbp.status) && planIncludesOffice(gbp.accountPlan));
  const subActive = Boolean(sub && isOfficeSubActive(sub.status));
  const interval: OfficeBillingInterval = sub?.billingInterval === 'year' ? 'year' : 'month';
  return {
    active: subActive || includedByPlan,
    status: sub?.status ?? (includedByPlan ? 'included_in_plan' : 'none'),
    interval,
    periodEnd: sub?.periodEnd ? sub.periodEnd.toISOString() : null,
    cancelAtEnd: Boolean(sub?.cancelAtEnd),
    includedByPlan,
    hasSubscription: Boolean(sub?.subscriptionId && subActive),
    monthlyCents: OFFICE_PLAN.monthlyCents,
    yearlyCents: officeYearCents(),
    ready: stripeConfigured(),
  };
}

export async function applyOfficeSub(sub: StripeSub, fallbackUserId?: string) {
  const mine =
    (await db.officeSubscription.findUnique({ where: { subscriptionId: sub.id } }).catch(() => null)) ??
    (fallbackUserId ? await db.officeSubscription.findUnique({ where: { userId: fallbackUserId } }).catch(() => null) : null);
  const owner = mine?.userId ?? fallbackUserId ?? sub.metadata?.userId;
  if (!owner || sub.metadata?.kind !== 'office') return null;
  if (mine && mine.subscriptionId && mine.subscriptionId !== sub.id) return null;

  const ended = OFFICE_ENDED_STATUSES.has(sub.status);
  const active = !ended && isOfficeSubActive(sub.status);
  const period = periodOf(sub);
  const data = {
    customerId: sub.customer,
    subscriptionId: ended ? null : sub.id,
    status: ended ? 'canceled' : sub.status,
    billingInterval: intervalOf(sub),
    periodStart: period.start ? new Date(period.start * 1000) : null,
    periodEnd: period.end ? new Date(period.end * 1000) : null,
    cancelAtEnd: Boolean(sub.cancel_at_period_end),
    updatedAt: new Date(),
  };

  await db.officeSubscription.upsert({
    where: { userId: owner },
    create: { userId: owner, ...data },
    update: data,
  });

  // Never revoke if Agency Max still includes Office.
  if (!active) {
    const gbp = await db.gbpSub.findUnique({ where: { userId: owner }, select: { accountPlan: true, status: true } }).catch(() => null);
    if (gbp && isOfficeSubActive(gbp.status) && planIncludesOffice(gbp.accountPlan)) {
      return { userId: owner, active: true, status: data.status };
    }
  }
  await syncProductAccess(owner, active);
  return { userId: owner, active, status: data.status };
}

export async function officeSubscriptionEvent(subscriptionId: string) {
  const sub = await stripe<StripeSub>('/subscriptions/' + encodeURIComponent(subscriptionId));
  if (sub.metadata?.kind !== 'office') return null;
  return applyOfficeSub(sub);
}

export async function confirmOfficeCheckout(sessionId: string, expectedUserId?: string) {
  const session = await stripe<StripeSession>('/checkout/sessions/' + encodeURIComponent(sessionId));
  if (session.metadata?.kind !== 'office') throw new InputError('That checkout session is not for Stakeout Office.', 400);
  const owner = session.metadata?.userId ?? session.client_reference_id ?? undefined;
  if (!owner) throw new InputError('Account reference missing on checkout session.', 400);
  if (expectedUserId && owner !== expectedUserId) throw new InputError('That checkout belongs to a different account.', 403);
  if (session.status !== 'complete' && session.payment_status !== 'paid') {
    throw new InputError('Checkout has not completed payment yet.', 409);
  }
  if (!session.subscription || typeof session.subscription !== 'string') {
    throw new InputError('Subscription is still finalizing. Refresh in a moment.', 409);
  }
  const sub = await stripe<StripeSub>('/subscriptions/' + encodeURIComponent(session.subscription));
  return applyOfficeSub(sub, owner);
}

export async function createOfficePortal(userId: string, returnUrl: string): Promise<string> {
  const customerId = await existingCustomerId(userId);
  if (!customerId) throw new InputError('No Stakeout Office billing record found for this account.', 404);
  const portal = await stripe<{ url: string }>('/billing_portal/sessions', 'POST', {
    customer: customerId,
    return_url: returnUrl,
  });
  return portal.url;
}

export async function createOfficeCheckout(
  user: { id: string; email: string },
  options: { interval: OfficeBillingInterval; returnUrl: string },
): Promise<{ url: string; portal?: boolean }> {
  const current = await getOfficeBillingStatus(user.id);
  if (current.includedByPlan) {
    throw new InputError('Stakeout Office is already included with your Agency Max plan.', 409);
  }
  if (current.hasSubscription) {
    return { url: await createOfficePortal(user.id, options.returnUrl), portal: true };
  }

  const priceId = await officeStripePrice(options.interval);
  const customerId = await existingCustomerId(user.id);
  const sep = options.returnUrl.includes('?') ? '&' : '?';

  const session = await stripe<{ id: string; url: string }>(
    '/checkout/sessions',
    'POST',
    {
      mode: 'subscription',
      allow_promotion_codes: true,
      client_reference_id: user.id,
      ...(customerId ? { customer: customerId } : { customer_email: user.email }),
      metadata: { kind: 'office', userId: user.id, interval: options.interval },
      subscription_data: {
        metadata: { kind: 'office', userId: user.id, interval: options.interval },
      },
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${options.returnUrl}${sep}office_paid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${options.returnUrl}${sep}office_paid=cancelled`,
    },
    randomUUID(),
  );

  return { url: session.url };
}
