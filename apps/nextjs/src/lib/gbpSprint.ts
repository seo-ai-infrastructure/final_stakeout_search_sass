import { createHash } from 'node:crypto';
import { InputError } from '@stakeout/core/grid';
import { db } from '@stakeout/db';
import { paymentAlertRecipients } from './billing';
import { sendNoticeEmail } from './mailer';
import { stripe, stripeConfigured, stripeTestMode } from './stripe';
import { sprintPack, price, sprintGuarantee, sprintPages, type Pack } from './gbpSprintOffer';

const site = 'https://www.stakeoutsearch.com';
const resume = site + '/api/gbp-sprint/return?session_id=';
const support = 'support@stakeoutsearch.com';
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const label = (n: number) => n === 1 ? '1 profile' : n + ' profiles';

function liveMode() {
  const live = process.env.VERCEL_ENV === 'production';
  if (!stripeConfigured() || stripeTestMode() === live)
    throw new InputError('Card checkout is temporarily unavailable. Please contact ' + support + '.', 503);
  return live;
}

export async function createSprintCheckout(count: unknown, requestId: string): Promise<string> {
  const pack = sprintPack(count);
  if (!pack) throw new InputError('Choose a listed package.');
  const live = liveMode();
  const name = 'GBP Entity & AI Visibility Sprint · ' + label(pack.count);
  const metadata = { kind: 'gbp_sprint', item: 'gbp_sprint_' + pack.count, count: String(pack.count), guarantee: '14d-v1', eligibility: 'manual_review' };
  const s = await stripe<Session & { url?: string }>('/checkout/sessions', 'POST', {
    mode: 'payment', payment_method_types: ['card'], adaptive_pricing: { enabled: false },
    metadata, payment_intent_data: { metadata, description: 'Stakeout Search · ' + name },
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: pack.cents, product_data: {
      name, description: 'One-time Google Business Profile optimization, including service area and supported product pages. Per profile, get two 27-location scans and complete HTML files for one city hub and 3–5 service pages for you or your developer to publish. No recurring charges.',
    } } }],
    success_url: resume + '{CHECKOUT_SESSION_ID}', cancel_url: site + '/gbp-sprint#pricing',
  }, 'gbp-sprint-' + requestId);
  if (s.livemode !== live || s.amount_total !== pack.cents || s.currency !== 'usd' || s.mode !== 'payment' || !s.url?.startsWith('https://checkout.stripe.com/'))
    throw new InputError('Stripe could not open checkout. Please try again.', 502);
  return s.url;
}

type Session = {
  id: string; livemode: boolean; mode: string; status: string; payment_status: string;
  currency: string; amount_total: number; metadata?: Record<string, string>;
  customer_details?: { email?: string };
  payment_intent?: { id: string; status: string; latest_charge?: { paid: boolean; refunded: boolean; amount_refunded: number; disputed: boolean } };
};
type Brief = { business: string; query: string; services: string; proof: string; areas: string; city?: string; website?: string; pageNotes?: string; access: true };
type Order = Pack & { scope: string; reference: string; email: string; live: boolean; payment: string; refunded: number };

async function verify(id: string): Promise<Order> {
  const live = liveMode();
  if (!/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(id) || !id.startsWith(live ? 'cs_live_' : 'cs_test_'))
    throw new InputError('Unknown checkout.', 404);
  const s = await stripe<Session>('/checkout/sessions/' + id + '?expand[]=payment_intent.latest_charge');
  const pack = sprintPack(s.metadata?.count);
  if (s.id !== id || s.livemode !== live || s.metadata?.kind !== 'gbp_sprint' || !pack || s.mode !== 'payment')
    throw new InputError('Unknown checkout.', 404);
  const email = s.customer_details?.email?.trim();
  const payment = s.payment_intent, charge = payment?.latest_charge;
  if (s.status !== 'complete' || s.payment_status !== 'paid' || s.currency !== 'usd' || s.amount_total !== pack.cents ||
      !email || payment?.status !== 'succeeded' || !charge?.paid || charge.refunded || charge.disputed ||
      !Number.isSafeInteger(charge.amount_refunded) || charge.amount_refunded < 0 || charge.amount_refunded >= pack.cents)
    throw new InputError('A completed sprint payment could not be verified.', 409);
  const refunded = charge.amount_refunded / (pack.cents / pack.count);
  const hash = digest(id);
  return { ...pack, live, email, payment: payment.id, refunded, scope: 'gbp-sprint:' + hash, reference: 'GBP-' + hash.slice(0, 16).toUpperCase() };
}

// A row per numbered location, immutable after submission. The session URL is a bearer
// credential. Only its digest is used for storage or as a notification key.
async function save(scope: string, key: string, value: string) {
  return db.kept.createMany({ data: [{ scope, key, value }], skipDuplicates: true });
}
async function receipt(id: string) {
  const order = await verify(id);
  const { scope, live, email, count, cents, payment, reference } = order;
  await save(scope, 'order', JSON.stringify({ live, email, count, cents, payment, reference }));
  const saved = await db.kept.findMany({ where: { scope }, select: { key: true, value: true } });
  const rows = new Map(saved.map(r => [r.key, r.value] as const));
  // A refunded brief still occupies its original slot. Never unlock a replacement
  // or deduct that slot twice. Unmatched refunds require a manual reconciliation.
  if (!Number.isInteger(order.refunded) || order.refunded > submittedCount(rows))
    throw new InputError('Please contact ' + support + ' to reconcile the refund on this order.', 409);
  return { order, rows };
}
const submittedCount = (rows: Map<string, string>) => [...rows.keys()].filter(k => k.startsWith('brief:')).length;

// The return page and Stripe's signed webhook may arrive together. Resend deduplicates
// concurrent sends. Durable per-recipient sent markers cover later visits and retries.
async function notify(id: string, order: Order, rows: Map<string, string>) {
  if (!order.live) return;
  const { scope, reference, email, count, cents, payment } = order;
  const recipients = [...new Set(await paymentAlertRecipients())];
  if (!recipients.length) recipients.push(support);
  async function send(kind: string, to: string, subject: string, lines: string[], link?: { label: string; url: string }) {
    const token = digest(scope + '/' + kind + '/' + to);
    const key = 'sent:' + token;
    if (rows.has(key)) return;
    await sendNoticeEmail(to, subject, lines, link, undefined, 'gbp-sprint-' + token);
    await save(scope, key, '1');
  }
  const summary = reference + ' · ' + label(count) + ' · ' + price(cents) + ' paid once';
  const adminLink = { label: 'Manage GBP sprint orders', url: site + '/admin/gbp-sprints' };
  const jobs = [
    () => send('buyer', email, 'Your GBP Sprint is booked · ' + reference, [
      summary,
      'Use the private link below to submit one brief per business location. Keep this email to return to your order.',
      'Your sprint includes category, service, service area and business description updates. We optimize product pages directly on your Google Business Profile where available.', sprintPages,
      'Brock will check each listing before making edits. If a listing is ineligible, he will refund that profile before work begins.',
      'Brock will personally confirm the email address to invite as Manager. Keep primary ownership and never share your password.',
      count === 1 ? 'Allow 5–7 business days for GBP edits after we receive your brief and Manager access.'
        : 'Submit your locations within 90 days of purchase. We work through 1–2 profiles per week once we have the briefs and Manager access.',
      'We run the follow-up scan within 14 days of completing each profile’s GBP edits.',
      sprintGuarantee, 'Refunds apply per eligible profile at the price paid for that profile.',
      'Questions? Email ' + support + ' with your order reference.',
    ], { label: 'Submit your location details', url: resume + id }),
  ];
  for (const to of recipients) {
    jobs.push(() => send('sale', to, 'Paid GBP Sprint · ' + reference, [
      summary, 'Buyer: ' + email, 'Stripe payment: ' + payment, 'Confirm the Manager invitation address with the buyer. Review each listing and refund ineligible profiles before editing.',
    ], adminLink));
    for (const [key, value] of rows) {
      if (!key.startsWith('brief:')) continue;
      const brief: Brief = JSON.parse(value);
      jobs.push(() => send(key, to, 'GBP Sprint · ' + reference + ' · Location ' + key.slice(6) + ' of ' + count, [
        summary, 'Buyer: ' + email, 'Business: ' + brief.business, 'Query: ' + brief.query, 'Services: ' + brief.services,
        'Proof: ' + brief.proof, 'Areas and customers: ' + brief.areas,
        ...(brief.city ? ['City hub: ' + brief.city] : []), ...(brief.website ? ['Website: ' + brief.website] : []),
        ...(brief.pageNotes ? ['HTML page notes: ' + brief.pageNotes] : []),
        'Buyer agreed to provide Manager access. Before edits, check eligibility and access. Manually refund any ineligible profile at ' + price(cents / count) + '.',
      ], adminLink));
    }
  }
  // Attempt independent notices even if one address fails. A non-2xx webhook
  // response prompts Stripe to retry. Saved briefs also retry on the next visit.
  let failed = false;
  for (const job of jobs) {
    try { await job(); } catch { failed = true; }
  }
  if (failed) throw new InputError('Order saved. Email delivery is delayed. Please retry or contact ' + support + '.', 503);
}

export async function fulfilSprint(id: string, options: { allowDelayedEmail?: boolean } = {}) {
  const { order, rows } = await receipt(id);
  try { await notify(id, order, rows); } catch (error) {
    if (!options.allowDelayedEmail) throw error;
    console.warn('[gbp-sprint] notice pending for', order.reference);
  }
  const { reference, count, cents } = order;
  return { reference, count, cents, submitted: submittedCount(rows) };
}

export async function submitSprint(id: string, data: Record<string, unknown>) {
  const { order, rows } = await receipt(id);
  const { count, scope } = order;
  if (data.reference !== order.reference) throw new InputError('That brief belongs to another order.', 409);
  const slot = data.slot;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 1 || slot > count || slot > submittedCount(rows) + 1)
    throw new InputError('Check the next available profile on this order.', 409);
  if (data.access !== true) throw new InputError('Please confirm you can provide Manager access.');
  function field(name: string, max: number) {
    const raw = data[name];
    if (typeof raw !== 'string' || !raw.trim() || raw.length > max || raw.includes('\0'))
      throw new InputError('Please check the ' + name + ' field (up to ' + max + ' characters).');
    return raw.trim();
  }
  // New forms send one item per page. Keep the stored brief as plain text and
  // accept the original form's string payload for in-flight orders and retries.
  const listed = data.services;
  const structured = Array.isArray(listed);
  function serviceList() {
    if (!Array.isArray(listed)) return field('services', 2000);
    if (listed.length < 3 || listed.length > 5) throw new InputError('Enter 3–5 distinct core services.');
    const items = listed.map(item => {
      if (typeof item !== 'string' || !item.trim() || item.length > 300 || item.includes('\0'))
        throw new InputError('Enter one service per field, up to 300 characters each.');
      return item.trim().replace(/\s+/g, ' ');
    });
    if (new Set(items.map(item => item.toLowerCase())).size !== items.length)
      throw new InputError('Each service needs a different name.');
    return items.join('\n');
  }
  const brief: Brief = {
    business: field('business', 1000), query: field('query', 200), services: serviceList(),
    proof: field('proof', 2000), areas: field('areas', 1000), access: true,
  };
  // Older intake forms omit the page fields. Preserve their serialized briefs on retries.
  if (structured || data.city !== undefined) brief.city = field('city', 150);
  if (data.website !== undefined && data.website !== '') {
    const website = field('website', 1000);
    try {
      const url = new URL(website);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch {
      throw new InputError('Enter a public website address beginning with https:// or leave it blank.');
    }
    brief.website = website;
  }
  if (data.pageNotes !== undefined && data.pageNotes !== '') brief.pageNotes = field('pageNotes', 2000);
  const key = 'brief:' + slot, value = JSON.stringify(brief);
  const result = await save(scope, key, value);
  if (!result.count) {
    const existing = await db.kept.findUnique({ where: { scope_key: { scope, key } } });
    if (existing?.value !== value) throw new InputError('This location has already been submitted. Refresh to see your order.', 409);
  }
  rows.set(key, value);
  await notify(id, order, rows);
  return { submitted: submittedCount(rows), count };
}
