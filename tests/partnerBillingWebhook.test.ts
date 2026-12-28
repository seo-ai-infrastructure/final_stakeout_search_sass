import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import { stripeSignatureValid } from '../apps/nextjs/src/lib/stripe';

// Exercise the production webhook router with real signature verification and no payment IO.
function webhookHarness(failServiceSync = false) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string) => async (...args: unknown[]) => {
    calls.push({ name, args });
    if (failServiceSync && name === 'serviceSubEvent') throw new Error('Stripe temporarily unavailable');
    return null;
  };
  const deps: Record<string, unknown> = {
    '@stakeout/db': { db: { paymentOrder: { findUnique: record('paymentLookup') } } },
    '@stakeout/core/grid': { InputError },
    '@/lib/api': { errorResponse: (error: Error & { status?: number }) => Response.json({ error: error.message }, { status: error.status ?? 503 }) },
    '@/lib/billing': { fulfill: record('fulfill') },
    '@/lib/gbpSprint': { fulfilSprint: record('fulfilSprint') },
    '@/lib/pocket': { fulfilPocket: record('fulfilPocket') },
    '@/lib/webinar': { fulfilReplay: record('fulfilReplay') },
    '@/lib/course': { fulfilCourse: record('fulfilCourse') },
    '@/lib/lab': { fulfilStripe: record('fulfilLab') },
    '@/lib/gbpBilling': { activate: record('activate'), grantPoints: record('grantPoints'), subscriptionEvent: record('subscriptionEvent') },
    '@/lib/creditSub': { settle: record('settle') },
    '@/lib/services': { confirmService: record('confirmService'), serviceSubEvent: record('serviceSubEvent'), serviceCheckoutExpired: record('serviceCheckoutExpired') },
    '@/lib/officeBilling': { confirmOfficeCheckout: record('confirmOfficeCheckout'), officeSubscriptionEvent: record('officeSubscriptionEvent') },
    '@/lib/stripe': { stripeSignatureValid },
    '@/lib/adClick': { adClickToStripe: record('adClickToStripe') },
    '@/lib/metaCapi': { sendMetaConversion: record('sendMetaConversion'), metaPurchasePage: (kind: string) => kind === 'lab_seat' ? '/lab' : '/pricing' },
  };
  const filename = join(__dirname, '../apps/nextjs/src/app/api/webhooks/stripe/route.ts');
  const js = ts.transpileModule(readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded: { exports: any } = { exports: {} };
  new Function('require', 'module', 'exports', js)((name: string) => {
    assert.ok(Object.prototype.hasOwnProperty.call(deps, name), 'Unstubbed dependency: ' + name);
    return deps[name];
  }, loaded, loaded.exports);
  async function deliver(type: string, object: Record<string, unknown>, validSignature = true, livemode = false) {
    const previous = process.env.STRIPE_WEBHOOK_SECRET;
    const secret = 'whsec_partner_billing_test_only';
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    const raw = JSON.stringify({ id: 'evt_partner_fixture', type, livemode, data: { object } });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', validSignature ? secret : 'incorrect_test_secret').update(timestamp + '.' + raw).digest('hex');
    try {
      return await loaded.exports.POST(new Request('https://www.stakeoutsearch.com/api/webhooks/stripe', {
        method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` }, body: raw,
      })) as Response;
    } finally {
      if (previous === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = previous;
    }
  }
  return { calls, deliver };
}

test('partner billing webhook: signed paid, failed and action-required invoices reconcile both Stripe subscription shapes', async () => {
  for (const type of ['invoice.paid', 'invoice.payment_succeeded', 'invoice.payment_failed', 'invoice.payment_action_required']) {
    for (const subscription of [{ subscription: 'sub_partner' }, { parent: { subscription_details: { subscription: 'sub_partner' } } }]) {
      const h = webhookHarness();
      const response = await h.deliver(type, { id: 'in_partner', ...subscription });
      assert.equal(response.status, 200, type);
      assert.deepEqual(h.calls.filter(c => c.name === 'serviceSubEvent'), [{ name: 'serviceSubEvent', args: ['sub_partner'] }], type);
      assert.equal(h.calls.some(c => c.name === 'confirmService'), false, 'an invoice must not restart checkout fulfillment');
    }
  }
});

test('partner billing webhook: lifecycle events reconcile service orders without changing other subscription families', async () => {
  for (const type of ['customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed']) {
    const h = webhookHarness();
    assert.equal((await h.deliver(type, { id: 'sub_partner', metadata: { kind: 'service' } })).status, 200);
    assert.deepEqual(h.calls, [{ name: 'serviceSubEvent', args: ['sub_partner'] }]);
  }
  const gbp = webhookHarness();
  assert.equal((await gbp.deliver('customer.subscription.updated', { id: 'sub_gbp', metadata: { kind: 'gbp' } })).status, 200);
  assert.deepEqual(gbp.calls, [{ name: 'subscriptionEvent', args: ['sub_gbp'] }]);
  const credits = webhookHarness();
  assert.equal((await credits.deliver('customer.subscription.deleted', { id: 'sub_credit', metadata: { kind: 'credits' } })).status, 200);
  assert.deepEqual(credits.calls, [{ name: 'settle', args: ['sub_credit'] }]);
  const officeSub = webhookHarness();
  assert.equal((await officeSub.deliver('customer.subscription.updated', { id: 'sub_office', metadata: { kind: 'office' } })).status, 200);
  assert.deepEqual(officeSub.calls, [{ name: 'officeSubscriptionEvent', args: ['sub_office'] }]);
  const officeCheckout = webhookHarness();
  assert.equal((await officeCheckout.deliver('checkout.session.completed', { id: 'cs_office', mode: 'subscription', subscription: 'sub_office', metadata: { kind: 'office' } })).status, 200);
  assert.deepEqual(officeCheckout.calls.filter(c => c.name === 'confirmOfficeCheckout'), [{ name: 'confirmOfficeCheckout', args: ['cs_office'] }]);
});

test('partner billing webhook: paid service checkout confirms its order and expiration only releases service reservations', async () => {
  const paid = webhookHarness();
  assert.equal((await paid.deliver('checkout.session.completed', { id: 'cs_partner', mode: 'subscription', subscription: 'sub_partner', metadata: { kind: 'service' } })).status, 200);
  assert.deepEqual(paid.calls.filter(c => c.name === 'confirmService'), [{ name: 'confirmService', args: ['cs_partner'] }]);
  assert.equal(paid.calls.some(c => ['activate', 'fulfill', 'serviceCheckoutExpired'].includes(c.name)), false);
  const expired = webhookHarness();
  assert.equal((await expired.deliver('checkout.session.expired', { id: 'cs_partner', metadata: { kind: 'service' } })).status, 200);
  assert.deepEqual(expired.calls, [{ name: 'serviceCheckoutExpired', args: ['cs_partner'] }]);
  const other = webhookHarness();
  assert.equal((await other.deliver('checkout.session.expired', { id: 'cs_other', metadata: { kind: 'pocket' } })).status, 200);
  assert.deepEqual(other.calls, []);
});

test('partner billing webhook: forged events cannot mutate subscriptions and reconciliation failures remain retryable', async () => {
  const forged = webhookHarness();
  assert.equal((await forged.deliver('customer.subscription.deleted', { id: 'sub_partner', metadata: { kind: 'service' } }, false)).status, 401);
  assert.deepEqual(forged.calls, []);
  const failed = webhookHarness(true);
  assert.equal((await failed.deliver('invoice.payment_failed', { id: 'in_partner', subscription: 'sub_partner' })).status, 503);
  assert.deepEqual(failed.calls, [{ name: 'serviceSubEvent', args: ['sub_partner'] }]);
});

test('Meta purchase is sent only from a signed live, paid, opted-in Lab checkout', async () => {
  const object = { id: 'cs_lab', payment_status: 'paid', amount_total: 14252, currency: 'usd', metadata: { kind: 'lab_seat', meta_measurement: 'yes' }, customer_details: { email: 'buyer@example.com' } };
  const h = webhookHarness();
  assert.equal((await h.deliver('checkout.session.completed', object, true, true)).status, 200);
  const conversions = h.calls.filter(c => c.name === 'sendMetaConversion');
  assert.equal(conversions.length, 1);
  assert.equal((conversions[0].args[0] as { cents: number }).cents, 14252);
  assert.equal((conversions[0].args[0] as { id: string }).id, 'cs_lab');
  for (const [o, live] of [[object, false], [{ ...object, payment_status: 'unpaid' }, true], [{ ...object, metadata: { kind: 'lab_seat' } }, true]] as const) {
    const excluded = webhookHarness();
    await excluded.deliver('checkout.session.completed', o, true, live);
    assert.equal(excluded.calls.some(c => c.name === 'sendMetaConversion'), false);
  }
});

test('Meta paid checkout coverage across all product families, with payment and consent gates', async () => {
  for (const kind of ['lab_seat','gbp_sprint','pocket','webinar_replay','course','office','service','gbp','credits','one_time']) {
    const h = webhookHarness();
    const object = { id: 'cs_' + kind, mode: ['office','gbp','credits'].includes(kind) ? 'subscription' : 'payment', payment_status: 'paid', amount_total: 19900, currency: 'usd', metadata: { kind, meta_measurement: 'yes' }, customer_details: { email: 'example@example.com' } };
    assert.equal((await h.deliver('checkout.session.completed', object, true, true)).status, 200);
    assert.equal(h.calls.filter(c => c.name === 'sendMetaConversion').length, 1, kind);
    const zero = webhookHarness();
    await zero.deliver('checkout.session.completed', { ...object, amount_total: 0 }, true, true);
    assert.equal(zero.calls.some(c => c.name === 'sendMetaConversion'), false);
  }
});
test('Meta explicit paid upgrade invoices count once by invoice ID; initial and recurring invoices are excluded', async () => {
  const obj = { id: 'in_upgrade', status: 'paid', billing_reason: 'subscription_update', amount_paid: 9000, currency: 'usd', metadata: { meta_measurement: 'yes', meta_upgrade_kind: 'gbp' }, customer_email: 'example@example.com' };
  const h = webhookHarness();
  await h.deliver('invoice.paid', obj, true, true);
  assert.equal((h.calls.find(c => c.name === 'sendMetaConversion')?.args[0] as { id: string }).id, 'in_upgrade');
  for (const reason of ['subscription_create','subscription_cycle']) { const x = webhookHarness(); await x.deliver('invoice.paid',{...obj,billing_reason:reason},true,true); assert.equal(x.calls.some(c => c.name === 'sendMetaConversion'),false); }
});

test('paid sprint routes only to guest sprint fulfillment after signature validation', async () => {
  const session = { id: 'cs_sprint', mode: 'payment', metadata: { kind: 'gbp_sprint' } };
  for (const type of ['checkout.session.completed', 'checkout.session.async_payment_succeeded']) {
    const valid = webhookHarness();
    assert.equal((await valid.deliver(type, session)).status, 200);
    assert.deepEqual(valid.calls.filter(c => c.name !== 'adClickToStripe'), [{ name: 'fulfilSprint', args: ['cs_sprint'] }]);
    const invalid = webhookHarness();
    assert.equal((await invalid.deliver(type, session, false)).status, 401);
    assert.deepEqual(invalid.calls, []);
  }
});
