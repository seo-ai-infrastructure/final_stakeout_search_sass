import { randomBytes } from 'crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { stripe, stripeConfigured } from '@/lib/stripe';
import { youtubeIdOf } from '@/lib/webinar';
import { COURSE, LESSONS } from '@/lib/courseOffer';

/**
 * The makeup course: nine videos, free for everyone who registered for the December 3 webinar
 * before that list closed, and a one-time payment for anyone else. The admin pastes each
 * video's YouTube link; a video with no link yet shows as coming soon.
 */

type Me = { id: string; email: string; role: string };
type Session = { id: string; url?: string; status?: string; payment_status?: string; currency?: string; amount_total?: number; client_reference_id?: string; payment_intent?: string | { id: string } | null; metadata?: Record<string, string> };

async function me(): Promise<Me | null> {
  try {
    const u = await getAuthenticatedUser();
    return { id: u.id, email: u.email, role: u.role };
  } catch {
    return null;
  }
}

async function videoIds(): Promise<(string | null)[]> {
  const raw = await db.$queryRaw<{ value: string }[]>`SELECT value FROM "Kept" WHERE scope = 'course' AND key = ${COURSE.slug}`.then((r) => r[0]?.value).catch(() => undefined);
  let saved: unknown[] = [];
  try {
    const v = raw ? JSON.parse(raw) : [];
    if (Array.isArray(v)) saved = v;
  } catch {}
  return LESSONS.map((_, i) => youtubeIdOf(saved[i]));
}

/** free: registered for the webinar in time. paid: bought it. admin: the site's admin. */
async function accessOf(u: Me): Promise<'admin' | 'free' | 'paid' | null> {
  if (u.role === 'ADMIN') return 'admin';
  const rows = await db.$queryRaw<{ free: boolean; paid: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM webinar_signups s WHERE s.slug = ${COURSE.webinar} AND s.email = ${u.email.toLowerCase()} AND s.created_at <= ${new Date(COURSE.freeUntil)}) AS free,
           EXISTS (SELECT 1 FROM course_access a WHERE a.course = ${COURSE.slug} AND a.user_id = ${u.id} AND a.paid_at IS NOT NULL) AS paid`.catch(() => []);
  return rows[0]?.free ? 'free' : rows[0]?.paid ? 'paid' : null;
}

/** What the page shows this visitor. Video links only ever leave the server for someone with access. */
export async function courseView() {
  const u = await me();
  const access = u ? await accessOf(u) : null;
  const ids = access ? await videoIds() : LESSONS.map(() => null);
  return {
    state: access ? ('open' as const) : u ? ('pay' as const) : ('signin' as const),
    access,
    admin: access === 'admin',
    price: COURSE.cents / 100,
    lessons: LESSONS.map((l, i) => ({ n: i + 1, title: l.title, blurb: l.blurb, youtubeId: ids[i] })),
  };
}

/** Admin: save or clear one video's YouTube link. */
export async function setVideo(n: unknown, youtube: unknown) {
  const u = await me();
  if (u?.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  const i = Number(n) - 1;
  if (!Number.isInteger(i) || i < 0 || i >= LESSONS.length) throw new InputError('Unknown video.');
  const id = youtube === '' ? null : youtubeIdOf(youtube);
  if (youtube !== '' && !id) throw new InputError('That does not look like a YouTube link.');
  const ids = await videoIds();
  ids[i] = id;
  const value = JSON.stringify(ids);
  await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") VALUES ('course', ${COURSE.slug}, ${value}, now()) ON CONFLICT (scope, key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`;
  return courseView();
}

/** Starts the checkout for someone who did not register. The price comes from here, never the browser. */
export async function courseCheckout(origin: string) {
  const u = await me();
  if (!u) throw new InputError('Sign in first.', 401);
  if (await accessOf(u)) return { open: true };
  if (!stripeConfigured()) throw new InputError('Checkout is not switched on yet.', 503);
  const meta = { kind: 'course', course: COURSE.slug, userId: u.id };
  const page = origin + COURSE.path;
  const session = await stripe<Session>('/checkout/sessions', 'POST', {
    mode: 'payment',
    client_reference_id: u.id,
    customer_email: u.email,
    metadata: meta,
    payment_intent_data: { description: 'Stakeout course: ' + COURSE.title, metadata: meta },
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: COURSE.cents, product_data: { name: 'Stakeout Search · ' + COURSE.title, description: 'Nine videos on local AI Overviews and the Map Pack, to watch on stakeoutsearch.com with your account.' } } }],
    success_url: page + '?paid={CHECKOUT_SESSION_ID}',
    cancel_url: page,
  }, randomBytes(16).toString('hex'));
  if (!session.url) throw new InputError('Stripe did not open a checkout page. Try again.', 502);
  await db.$executeRaw`INSERT INTO course_access (course, user_id, checkout_id) VALUES (${COURSE.slug}, ${u.id}, ${session.id})
    ON CONFLICT (course, user_id) DO UPDATE SET checkout_id = EXCLUDED.checkout_id WHERE course_access.paid_at IS NULL`;
  return { url: session.url };
}

/** A paid checkout opens the course for its account, once. Called when the buyer comes back and by Stripe's webhook; safe to repeat. */
export async function fulfilCourse(sessionId: string, onlyUser?: string) {
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) throw new InputError('Unknown checkout.', 404);
  const s = await stripe<Session>('/checkout/sessions/' + encodeURIComponent(sessionId));
  const userId = s.metadata?.userId ?? '';
  if (s.metadata?.kind !== 'course' || s.metadata?.course !== COURSE.slug || !userId || s.client_reference_id !== userId || (onlyUser && onlyUser !== userId)) throw new InputError('Unknown checkout.', 404);
  if (s.status !== 'complete' || s.payment_status !== 'paid' || s.currency !== 'usd' || s.amount_total !== COURSE.cents) throw new InputError('Payment is still pending.', 409);
  const pay = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null;
  await db.$executeRaw`INSERT INTO course_access (course, user_id, checkout_id, payment_id, paid_at) VALUES (${COURSE.slug}, ${userId}, ${sessionId}, ${pay}, now())
    ON CONFLICT (course, user_id) DO UPDATE SET checkout_id = EXCLUDED.checkout_id, payment_id = EXCLUDED.payment_id, paid_at = coalesce(course_access.paid_at, now())`;
  return { open: true, cents: COURSE.cents };
}

/** The buyer is back from Stripe: only their own checkout counts. */
export async function confirmCourse(sessionId: string) {
  const u = await me();
  if (!u) throw new InputError('Sign in first.', 401);
  return fulfilCourse(sessionId, u.id);
}
