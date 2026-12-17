import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { fulfill } from '@/lib/billing';
import { fulfilPocket } from '@/lib/pocket';
import { fulfilReplay } from '@/lib/webinar';
import { fulfilCourse } from '@/lib/course';
import { fulfilStripe as fulfilLab } from '@/lib/lab';
import { activate, grantPoints, subscriptionEvent } from '@/lib/gbpBilling';
import { settle } from '@/lib/creditSub';
import { confirmService, serviceSubEvent, serviceCheckoutExpired } from '@/lib/services';
import { confirmOfficeCheckout, officeSubscriptionEvent } from '@/lib/officeBilling';
import { stripeSignatureValid } from '@/lib/stripe';
import { adClickToStripe } from '@/lib/adClick';
import { sendMetaConversion } from '@/lib/metaCapi';

export const dynamic = 'force-dynamic';

/**
 * Stripe's own report that a checkout was paid: the safety net for a buyer who closes the tab
 * before coming back. Only messages signed with STRIPE_WEBHOOK_SECRET are acted on.
 */
export async function POST(req: Request) {
  try {
    const secret = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
    if (!secret) throw new InputError('Webhook is awaiting configuration.', 503);
    const raw = await req.text();
    if (!stripeSignatureValid(raw, req.headers.get('stripe-signature'), secret)) throw new InputError('Invalid webhook signature.', 401);
    const e = JSON.parse(raw) as { created?: number; livemode?: boolean; type?: string; data?: { object?: { id?: string; mode?: string; subscription?: unknown; parent?: { subscription_details?: { subscription?: unknown } }; metadata?: Record<string, string> } } };
    // A monthly credit plan: its checkout, a renewal paid, a change or an ending. Each brings the plan in line with Stripe.
    const o = e.data?.object;
    const planSub =
      (e.type === 'checkout.session.completed' || e.type === 'checkout.session.async_payment_succeeded') && o?.mode === 'subscription' && o.metadata?.kind === 'credits' ? o.subscription
      : (e.type === 'customer.subscription.updated' || e.type === 'customer.subscription.deleted') && o?.metadata?.kind === 'credits' ? o.id
      : e.type === 'invoice.paid' || e.type === 'invoice.payment_succeeded' ? o?.subscription ?? o?.parent?.subscription_details?.subscription
      : null;
    if (typeof planSub === 'string') await settle(planSub).catch((err) => { console.error('[credit-plan] webhook could not settle:', (err as Error).message); throw err; });
    // A paid invoice of a seat subscription: its points (grantPoints ignores any other subscription).
    if ((e.type === 'invoice.paid' || e.type === 'invoice.payment_succeeded') && typeof planSub === 'string' && typeof o?.id === 'string')
      await grantPoints(planSub, o.id).catch((err) => { console.error('[seats] webhook could not add points:', (err as Error).message); throw err; });
    if (e.type === 'checkout.session.completed' || e.type === 'checkout.session.async_payment_succeeded') {
      const id = e.data?.object?.id;
      // A Google listings subscription: the listings picked for it switch on.
      if (typeof id === 'string' && e.data?.object?.mode === 'subscription' && e.data.object.metadata?.kind === 'gbp')
        await activate(id).catch((err) => {
          if (!(err instanceof InputError && err.status === 409)) throw err;
        });
      // A partner service order: verify the paid scope and billing choice before fulfillment.
      if (typeof id === 'string' && e.data?.object?.metadata?.kind === 'service')
        await confirmService(id).catch((err) => {
          if (!(err instanceof InputError && err.status === 409)) throw err;
        });
      // A $1 pocket test: its account and its one-point search (the buyer coming back does the same).
      const pocket = e.data?.object?.metadata?.kind === 'pocket';
      if (typeof id === 'string' && pocket)
        await fulfilPocket(id).catch((err) => {
          if (!(err instanceof InputError && (err.status === 409 || err.status === 404))) throw err;
        });
      // The ad click that brought this buyer goes on their Stripe customer (after a pocket test's account exists).
      {
        const c = e.data?.object as unknown as { customer?: unknown; customer_email?: string | null; customer_details?: { email?: string | null }; metadata?: Record<string, string> } | undefined;
        await adClickToStripe({ customer: c?.customer, userId: c?.metadata?.userId ?? null, email: c?.customer_details?.email ?? c?.customer_email ?? null, fallback: c?.metadata?.adclick ?? null });
      }
      // A webinar replay: it opens for the account that bought it (the buyer coming back does the same).
      const replay = e.data?.object?.metadata?.kind === 'webinar_replay';
      if (typeof id === 'string' && replay)
        await fulfilReplay(id).catch((err) => {
          if (!(err instanceof InputError && (err.status === 409 || err.status === 404))) throw err;
        });
      // The makeup course: it opens for the account that bought it.
      const course = e.data?.object?.metadata?.kind === 'course';
      if (typeof id === 'string' && course)
        await fulfilCourse(id).catch((err) => {
          if (!(err instanceof InputError && (err.status === 409 || err.status === 404))) throw err;
        });
      // A Test Lab seat paid by card (the buyer coming back does the same).
      const lab = e.data?.object?.metadata?.kind === 'lab_seat';
      if (typeof id === 'string' && lab)
        await fulfilLab(id).catch((err) => {
          if (!(err instanceof InputError && (err.status === 409 || err.status === 404))) throw err;
        });
      // Only live, paid Lab sessions with prior opt-in are sent. Stripe session ID deduplicates webhook retries.
      if (lab && e.livemode === true && typeof id === 'string') {
        const paid = o as unknown as { payment_status?: string; amount_total?: number; currency?: string; metadata?: Record<string, string>; customer_details?: { email?: string | null } };
        if (paid.payment_status === 'paid' && paid.metadata?.meta_measurement === 'yes') await sendMetaConversion({ name: 'Purchase', id, page: '/lab', email: paid.customer_details?.email ?? null, context: paid.metadata ?? {}, timestamp: e.created, cents: paid.amount_total, currency: paid.currency?.toUpperCase() });
      }
      // A Stakeout Office subscription checkout: unlock Office access immediately.
      const office = e.data?.object?.mode === 'subscription' && e.data?.object?.metadata?.kind === 'office';
      if (typeof id === 'string' && office)
        await confirmOfficeCheckout(id).catch((err) => {
          if (!(err instanceof InputError && (err.status === 409 || err.status === 404))) throw err;
        });
      // A session still waiting on a slow payment method is reported again when it is paid.
      if (typeof id === 'string' && !pocket && !replay && !course && !lab && !office && (await db.paymentOrder.findUnique({ where: { id } })))
        await fulfill(id).catch((err) => {
          if (!(err instanceof InputError && err.status === 409)) throw err;
        });
    }
    // A renewal, a failed card, a cancellation: the subscription is read back from Stripe as it is now.
    if ((e.type === 'customer.subscription.updated' || e.type === 'customer.subscription.deleted') && e.data?.object?.metadata?.kind === 'gbp' && typeof e.data.object.id === 'string')
      await subscriptionEvent(e.data.object.id);
    // A monthly service's card failed, it was cancelled, or it resumed.
    if (['customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'].includes(e.type ?? '') && e.data?.object?.metadata?.kind === 'service' && typeof e.data.object.id === 'string')
      await serviceSubEvent(e.data.object.id);
    // A Stakeout Office subscription update, renewal failure, pause, or cancellation.
    if (['customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'].includes(e.type ?? '') && e.data?.object?.metadata?.kind === 'office' && typeof e.data.object.id === 'string')
      await officeSubscriptionEvent(e.data.object.id);
    if (['invoice.paid', 'invoice.payment_succeeded', 'invoice.payment_failed', 'invoice.payment_action_required'].includes(e.type ?? '')) {
      const subscription = o?.subscription ?? o?.parent?.subscription_details?.subscription;
      if (typeof subscription === 'string') {
        await serviceSubEvent(subscription);
        await officeSubscriptionEvent(subscription).catch(() => null);
      }
    }
    if (e.type === 'checkout.session.expired' && o?.metadata?.kind === 'service' && typeof o.id === 'string') await serviceCheckoutExpired(o.id);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
