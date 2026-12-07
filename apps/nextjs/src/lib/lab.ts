import { randomBytes, randomUUID } from 'crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { stripe, stripeConfigured } from '@/lib/stripe';
import { merchantId, paypal, paypalSandbox } from '@/lib/paypal';
import { mailerConfigured, sendNoticeEmail } from '@/lib/mailer';
import { LAB, LAB_OFFICE_BETA, LAB_OPTIONS, labOpen, labOption, usd, type LabOption, type LabTier } from '@/lib/labOffer';

/**
 * Test Lab seats: a one-time payment on PayPal (first choice, so the money is on hand quickly) or
 * Stripe (the fallback, so no sale is lost). Nobody is turned away for want of a seat, except on
 * the option that takes the founder's own time. The plan itself is switched on by hand: every
 * sale emails support with who bought what.
 */
const SUPPORT = 'support@stakeoutsearch.com';
const HOLD_MINUTES = 30;

type StripeSession = { id: string; url?: string; status?: string; payment_status?: string; currency?: string; amount_total?: number; payment_intent?: string | { id: string } | null; metadata?: Record<string, string>; customer_details?: { email?: string | null; name?: string | null } | null };
type PaypalOrder = {
  id: string;
  status?: string;
  links?: { rel: string; href: string }[];
  payer?: { email_address?: string; name?: { given_name?: string; surname?: string } };
  purchase_units?: { custom_id?: string; payee?: { merchant_id?: string }; payments?: { captures?: { id?: string; status?: string; amount?: { currency_code?: string; value?: string } }[] } }[];
};

export type LabState = { open: boolean; paypal: boolean; stripe: boolean; foundingLeft: number; left: Partial<Record<LabTier, number>> };

export async function labState(): Promise<LabState> {
  const rows = await db.$queryRaw<{ tier: string | null; paid: bigint; held: bigint }[]>`
    SELECT tier, count(*) FILTER (WHERE paid_at IS NOT NULL) AS paid,
           count(*) FILTER (WHERE paid_at IS NULL AND created_at > now() - make_interval(mins => ${HOLD_MINUTES})) AS held
    FROM lab_seats GROUP BY tier`.catch(() => []);
  const paid = (t: string) => Number(rows.find((r) => r.tier === t)?.paid ?? 0), held = (t: string) => Number(rows.find((r) => r.tier === t)?.held ?? 0);
  const sold = rows.reduce((n, r) => n + Number(r.paid), 0);
  const left: LabState['left'] = {};
  for (const o of LAB_OPTIONS) if (o.cap) left[o.key] = Math.max(0, o.cap - paid(o.key) - held(o.key));
  // PayPal is off: the lab is paid by card only. The PayPal code stays, unused, in case it is wanted again.
  return { open: labOpen(), paypal: false, stripe: stripeConfigured(), foundingLeft: Math.max(0, LAB.foundingSeats - LAB.foundingTaken - sold), left };
}

const describe = (o: LabOption) => `${LAB.name}: ${o.name} (${o.plan} plan, ${o.months} months)`;

/** Opens the payment page for one option. The price comes from here, never the browser. */
export async function labCheckout(tier: unknown, provider: unknown, origin: string): Promise<{ url: string }> {
  const o = labOption(tier);
  if (!o) throw new InputError('Choose one of the options on the page.');
  if (!labOpen()) throw new InputError('The doors closed on ' + LAB.closesLabel + '.', 409);
  if (o.cap && ((await labState()).left[o.key] ?? 0) <= 0) throw new InputError(`All ${o.cap} ${o.name} seats are taken or at checkout right now. Try again in a few minutes, or choose another option.`, 409);
  if (provider === 'stripe') {
    if (!stripeConfigured()) throw new InputError('Card checkout is not switched on yet.', 503);
    const meta = { kind: 'lab_seat', tier: o.key, office_beta: 'included', office_beta_cohort: LAB_OFFICE_BETA.cohort };
    const s = await stripe<StripeSession>('/checkout/sessions', 'POST', {
      mode: 'payment',
      metadata: meta,
      expires_at: Math.floor(Date.now() / 1000) + HOLD_MINUTES * 60,
      payment_intent_data: { description: 'Stakeout Search · ' + describe(o), metadata: meta },
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: o.cents, product_data: { name: 'Stakeout Search · ' + describe(o), description: o.line + ' ' + LAB_OFFICE_BETA.checkoutDescription } } }],
      success_url: origin + '/lab?paid={CHECKOUT_SESSION_ID}',
      cancel_url: origin + '/lab#options',
    }, randomBytes(16).toString('hex'));
    if (!s.url) throw new InputError('Stripe did not open a checkout page. Try again.', 502);
    await db.$executeRaw`INSERT INTO lab_seats (checkout_id, tier, provider, cents) VALUES (${s.id}, ${o.key}, 'stripe', ${o.cents}) ON CONFLICT (checkout_id) DO NOTHING`;
    return { url: s.url };
  }
  const order = await paypal<PaypalOrder>('/v2/checkout/orders', 'POST', {
    intent: 'CAPTURE',
    purchase_units: [{ custom_id: 'lab:' + o.key, description: describe(o).slice(0, 120), amount: { currency_code: 'USD', value: (o.cents / 100).toFixed(2) }, ...(merchantId() ? { payee: { merchant_id: merchantId() } } : {}) }],
    payment_source: { paypal: { experience_context: { brand_name: 'Stakeout Search', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', return_url: origin + '/lab?paypal=1', cancel_url: origin + '/lab#options' } } },
  }, randomUUID());
  const url = order.links?.find((l) => l.rel === 'payer-action')?.href ?? order.links?.find((l) => l.rel === 'approve')?.href;
  if (!order.id || !url) throw new InputError('PayPal did not open a checkout page. Try again, or pay by card.', 502);
  await db.$executeRaw`INSERT INTO lab_seats (checkout_id, tier, provider, cents) VALUES (${order.id}, ${o.key}, 'paypal', ${o.cents}) ON CONFLICT (checkout_id) DO NOTHING`;
  return { url };
}

export type LabReceipt = { option: string; plan: string; months: number; email: string | null };

/** A paid checkout becomes a seat, once: support is told, and so is the buyer. Safe to repeat. */
async function seat(checkoutId: string, o: LabOption, by: 'PayPal' | 'Stripe', email: string | null, name: string | null, paymentId: string | null): Promise<LabReceipt> {
  const fresh = await db.$queryRaw<{ checkout_id: string }[]>`
    UPDATE lab_seats SET email = ${email}, name = ${name}, payment_id = ${paymentId}, paid_at = now() WHERE checkout_id = ${checkoutId} AND paid_at IS NULL RETURNING checkout_id`;
  if (fresh.length && mailerConfigured()) {
    const test = by === 'PayPal' && paypalSandbox() ? ' [SANDBOX TEST]' : '';
    await sendNoticeEmail(SUPPORT, `Test Lab sale${test}: ${o.name} ${usd(o.cents)} via ${by} (${email ?? 'no email'})`, [
      `${o.name} was paid for: ${usd(o.cents)} via ${by}.`,
      'Buyer: ' + (name ?? 'no name') + ' · ' + (email ?? 'no email'),
      `To switch on by hand: the ${o.plan} plan for ${o.months} months, lab access, and their invite to the sessions.`,
      `Included bonus: ${LAB_OFFICE_BETA.name}. Send the beta invitation for ${LAB_OFFICE_BETA.receiptTiming}. Use the buyer's existing Stakeout account and shared clients.`,
      'Payment reference: ' + (paymentId ?? checkoutId),
    ]).catch((e) => console.error('[lab] sale alert not sent:', (e as Error).message));
    if (email)
      await sendNoticeEmail(email, 'You’re in: ' + LAB.name + ' (' + o.name + ')', [
        `Your payment of ${usd(o.cents)} went through. Welcome to the ${LAB.name}.`,
        `Your ${o.plan} plan for ${o.months} months and your lab access are being set up now. You’ll get a second email from us with your account details and the date of the first session.`,
        `Your prepayment also includes ${LAB_OFFICE_BETA.name}. The limited beta opens ${LAB_OFFICE_BETA.receiptTiming}; we’ll email your invitation details. You’ll use your Stakeout account and shared client setup.`,
        'Questions in the meantime: reply to this email.',
      ]).catch((e) => console.error('[lab] welcome not sent:', (e as Error).message));
  }
  return { option: o.name, plan: o.plan, months: o.months, email };
}

/** The buyer is back from PayPal with an approved order: it is captured here, checked, and becomes a seat. */
export async function fulfilPaypal(orderId: string): Promise<LabReceipt> {
  if (!/^[A-Z0-9]{10,40}$/.test(orderId)) throw new InputError('Unknown checkout.', 404);
  const row = (await db.$queryRaw<{ tier: string | null; provider: string | null }[]>`SELECT tier, provider FROM lab_seats WHERE checkout_id = ${orderId}`)[0];
  const o = labOption(row?.tier);
  if (!row || row.provider !== 'paypal' || !o) throw new InputError('Unknown checkout.', 404);
  const path = '/v2/checkout/orders/' + encodeURIComponent(orderId);
  let order = await paypal<PaypalOrder>(path);
  if (order.status === 'APPROVED') order = await paypal<PaypalOrder>(path + '/capture', 'POST', {}, 'capture-' + orderId);
  const unit = order.purchase_units?.[0], c = unit?.payments?.captures?.[0];
  if (order.status !== 'COMPLETED' || c?.status !== 'COMPLETED' || !c.id) throw new InputError('PayPal has not completed this payment yet. If you were charged, it will show here shortly; otherwise try again.', 409);
  if (unit?.custom_id !== 'lab:' + o.key || c.amount?.currency_code !== 'USD' || c.amount.value !== (o.cents / 100).toFixed(2) || (merchantId() && unit.payee?.merchant_id !== merchantId()))
    throw new InputError('This payment could not be matched to a Test Lab option. Email support@stakeoutsearch.com and we will sort it out.', 409);
  const name = [order.payer?.name?.given_name, order.payer?.name?.surname].filter(Boolean).join(' ').slice(0, 200) || null;
  return seat(orderId, o, 'PayPal', (order.payer?.email_address ?? '').toLowerCase().slice(0, 200) || null, name, c.id);
}

/** The buyer is back from Stripe, or Stripe's webhook reports the payment. */
export async function fulfilStripe(sessionId: string): Promise<LabReceipt> {
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) throw new InputError('Unknown checkout.', 404);
  const s = await stripe<StripeSession>('/checkout/sessions/' + encodeURIComponent(sessionId));
  const o = labOption(s.metadata?.tier);
  if (s.metadata?.kind !== 'lab_seat' || !o) throw new InputError('Unknown checkout.', 404);
  if (s.status !== 'complete' || s.payment_status !== 'paid' || s.currency !== 'usd' || s.amount_total !== o.cents) throw new InputError('Payment is still pending.', 409);
  await db.$executeRaw`INSERT INTO lab_seats (checkout_id, tier, provider, cents) VALUES (${sessionId}, ${o.key}, 'stripe', ${o.cents}) ON CONFLICT (checkout_id) DO NOTHING`;
  const pay = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null;
  return seat(sessionId, o, 'Stripe', (s.customer_details?.email ?? '').toLowerCase().slice(0, 200) || null, (s.customer_details?.name ?? '').slice(0, 200) || null, pay);
}
