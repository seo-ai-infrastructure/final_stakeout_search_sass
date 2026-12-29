import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import * as offer from '../apps/nextjs/src/lib/gbpSprintOffer';

// Exercise the real module with isolated server dependencies. No credentials,
// production database, outbound email or Next.js path aliases are needed.
const source = readFileSync('apps/nextjs/src/lib/gbpSprint.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function fixture(count = 5, live = true) {
  const id = (live ? 'cs_live_' : 'cs_test_') + 'fixture0000000000000000000000';
  const charge = { paid: true, disputed: false, refunded: false, amount_refunded: 0 };
  const session = {
    id, mode: 'payment', currency: 'usd', status: 'complete', payment_status: 'paid', livemode: live,
    metadata: { kind: 'gbp_sprint', count: String(count) }, amount_total: offer.sprintPack(count)!.cents,
    payment_intent: { id: 'pi_fixture', status: 'succeeded', latest_charge: charge }, customer_details: { email: 'customer@example.com' },
    url: 'https://checkout.stripe.com/c/pay/' + id,
  };
  const rows = new Map<string, { scope: string; key: string; value: string }>();
  const sent = new Map<string, { to: string; lines: string[]; link?: { url: string } }>();
  const requests: any[] = [];
  const config = { VERCEL_ENV: live ? 'production' : 'preview', failBuyer: false };
  const deps: Record<string, unknown> = {
    'node:crypto': crypto, './gbpSprintOffer': offer,
    '@stakeout/core/grid': { InputError: class extends Error { status: number; constructor(msg: string, status = 400) { super(msg); this.status = status; } } },
    '@stakeout/db': { db: { kept: {
      createMany: async ({ data: [row] }: any) => {
        const key = row.scope + row.key;
        if (rows.has(key)) return { count: 0 };
        rows.set(key, row);
        return { count: 1 };
      },
      findMany: async ({ where }: any) => [...rows.values()].filter(row => row.scope === where.scope),
      findUnique: async ({ where: { scope_key: { scope, key } } }: any) => rows.get(scope + key),
    } } },
    './billing': { paymentAlertRecipients: async () => ['operator@example.com'] },
    './stripe': { stripeConfigured: () => true, stripeTestMode: () => !live,
      stripe: async (path: string, method: string, body: unknown, key: string) => {
        if (method === 'POST') requests.push({ path, body, key });
        else assert.equal(path, '/checkout/sessions/' + id + '?expand[]=payment_intent.latest_charge');
        return session;
      } },
    './mailer': { sendNoticeEmail: async (to: string, _subject: string, lines: string[], link: { url: string }, _from: unknown, key: string) => {
      if (config.failBuyer && to === 'customer@example.com') throw new Error('Simulated email failure');
      assert.ok(key);
      sent.set(key, { to, lines, link });
    } },
  };
  const api = {} as typeof import('../apps/nextjs/src/lib/gbpSprint');
  new Function('require', 'exports', 'process', compiled)((name: string) => deps[name], api, { env: config });
  return { id, charge, session, requests, rows, sent, config, ...api };
}

const brief = { slot: 1, business: 'Example Plumbing', query: 'plumber', services: 'Drain cleaning', proof: 'Camera', areas: 'Tampa', access: true };

test('sprint: all four fixed totals, one-time Stripe redirect and manual eligibility', async () => {
  for (const [n, cents] of [[1, 49700], [5, 199700], [10, 349700], [25, 750000]]) {
    const f = fixture(n);
    assert.equal(await f.createSprintCheckout(String(n), 'unique'), f.session.url);
    const [{ path, body, key }] = f.requests;
    assert.equal(path, '/checkout/sessions');
    assert.equal(key, 'gbp-sprint-unique');
    assert.equal(body.mode, 'payment');
    assert.equal(body.line_items.length, 1);
    assert.equal(body.line_items[0].price_data.unit_amount, cents);
    assert.equal(body.line_items[0].price_data.currency, 'usd');
    assert.equal(body.line_items[0].quantity, 1);
    assert.equal(body.adaptive_pricing.enabled, false);
    assert.equal(body.metadata.item, 'gbp_sprint_' + n);
    assert.equal(body.metadata.eligibility, 'manual_review');
    assert.deepEqual(body.payment_intent_data.metadata, body.metadata);
    assert.equal(body.cancel_url, 'https://www.stakeoutsearch.com/gbp-sprint#pricing');
    assert.equal(body.success_url, 'https://www.stakeoutsearch.com/api/gbp-sprint/return?session_id={CHECKOUT_SESSION_ID}');
  }
});

test('sprint: fail closed on invalid packs, environment, checkout URL or amount', async () => {
  const f = fixture(1);
  await assert.rejects(f.createSprintCheckout(2, 'id'), { status: 400 });
  f.config.VERCEL_ENV = 'preview';
  await assert.rejects(f.createSprintCheckout(1, 'id'), { status: 503 });
  assert.equal(f.requests.length, 0);
  f.config.VERCEL_ENV = 'production';
  f.session.amount_total = 100;
  await assert.rejects(f.createSprintCheckout(1, 'id'), { status: 502 });
  f.session.amount_total = 49700;
  f.session.url = 'https://checkout.stripe.com.example.com/';
  await assert.rejects(f.createSprintCheckout(1, 'id'), { status: 502 });
  const testMode = fixture(1, false);
  await testMode.fulfilSprint(testMode.id);
  assert.equal(testMode.sent.size, 0);
  testMode.config.VERCEL_ENV = 'production';
  await assert.rejects(testMode.createSprintCheckout(1, 'id'), { status: 503 });
});

test('sprint: no fulfilment on invalid, unpaid, mismatched, disputed or refunded sessions', async () => {
  for (const patch of [{ amount_total: 1 }, { currency: 'eur' }, { payment_status: 'unpaid' }, { status: 'open' },
    { mode: 'subscription' }, { metadata: { kind: 'service', count: '5' } }, { livemode: false }, { payment_intent: null }]) {
    const f = fixture();
    Object.assign(f.session, patch);
    await assert.rejects(f.fulfilSprint(f.id));
    assert.equal(f.rows.size, 0);
    assert.equal(f.sent.size, 0);
  }
  for (const patch of [{ disputed: true }, { refunded: true }, { amount_refunded: 199700 }, { amount_refunded: 39940 }]) {
    const f = fixture();
    Object.assign(f.charge, patch);
    await assert.rejects(f.fulfilSprint(f.id), { status: 409 });
    assert.equal(f.sent.size, 0);
  }
});

test('sprint: durable receipt, private response and retriable idempotent notices', async () => {
  const f = fixture();
  f.config.failBuyer = true;
  await assert.rejects(f.fulfilSprint(f.id), { status: 503 });
  const order = await f.fulfilSprint(f.id, { allowDelayedEmail: true });
  assert.equal(f.sent.size, 1);
  assert.equal([...f.rows.values()].filter(r => r.key === 'order').length, 1);
  assert.equal(JSON.stringify([...f.rows.values()]).includes(f.id), false);
  assert.deepEqual(Object.keys(order).sort(), ['cents', 'count', 'reference', 'submitted']);
  f.config.failBuyer = false;
  await Promise.all([f.fulfilSprint(f.id), f.fulfilSprint(f.id)]);
  assert.equal(f.sent.size, 2);
  const buyer = [...f.sent.values()].find(m => m.to === 'customer@example.com')!;
  assert.ok(buyer.lines.includes(offer.sprintGuarantee));
  assert.ok(buyer.link?.url.endsWith(f.id));
});

test('sprint: concurrent briefs cannot override one another, skip or exceed slots', async () => {
  const f = fixture(1);
  const { reference } = await f.fulfilSprint(f.id);
  for (const patch of [{ slot: 2 }, { slot: 0 }, { slot: 1.5 }, { reference: 'wrong' }, { access: false }, { query: ' ' }, { services: 'x'.repeat(2001) }])
    await assert.rejects(f.submitSprint(f.id, { ...brief, reference, ...patch }));
  const results = await Promise.allSettled(['A', 'B'].map(business => f.submitSprint(f.id, { ...brief, business, reference })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await f.fulfilSprint(f.id)).submitted, 1);
  assert.equal(f.sent.size, 3);
});

test('sprint: one refunded location on a five-pack still leaves four, never five', async () => {
  const f = fixture();
  const { reference } = await f.fulfilSprint(f.id);
  await f.submitSprint(f.id, { ...brief, reference });
  f.charge.amount_refunded = 39940;
  await f.submitSprint(f.id, { ...brief, reference });
  assert.equal(f.sent.size, 3);
  await assert.rejects(f.submitSprint(f.id, { ...brief, reference, slot: 3 }), { status: 409 });
  for (let slot = 2; slot <= 5; slot++)
    assert.equal((await f.submitSprint(f.id, { ...brief, reference, slot, business: 'Location ' + slot })).submitted, slot);
  await assert.rejects(f.submitSprint(f.id, { ...brief, reference, slot: 6 }), { status: 409 });
  f.charge.amount_refunded = 39941;
  await assert.rejects(f.fulfilSprint(f.id), { status: 409 });
});

test('new briefs collect one city and 3–5 distinct core services, retaining the legacy order format', async () => {
  const f=fixture(5);
  const {reference}=await f.fulfilSprint(f.id);
  const input={...brief,reference,city:'Lakeland',website:'https://example.com',pageNotes:'Match service pages',services:['Drain repair','Sewer repair','Leak detection']};
  for (const patch of [{services:['A','B']},{services:['A','B','  a ']},{services:['A','B','C','D','E','F']},{city:''},{website:'javascript:example'}])
    await assert.rejects(f.submitSprint(f.id,{...input,...patch}),{status:400});
  await f.submitSprint(f.id,input);
  const stored=JSON.parse([...f.rows.values()].find(r=>r.key==='brief:1')!.value);
  assert.equal(stored.services,input.services.join('\n'));
  assert.equal(stored.city,input.city);
  assert.equal(stored.website,input.website);
  assert.equal(stored.pageNotes,input.pageNotes);
  assert.ok([...f.sent.values()].some(m=>m.to==='operator@example.com' && m.link?.url.endsWith('/admin/gbp-sprints')));
  assert.ok([...f.sent.values()].some(m=>m.to==='customer@example.com' && m.lines.join(' ').includes('HTML')));
});
