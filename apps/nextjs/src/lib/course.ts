import { randomBytes, randomUUID } from 'crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { getSignedInUser } from '@/lib/auth';
import { stripe, stripeConfigured } from '@/lib/stripe';
import { youtubeIdOf } from '@/lib/webinar';
import { COURSE, LESSONS } from '@/lib/courseOffer';
import type { CourseLesson, CourseResource, CourseView } from '@/lib/courseContent';
import { courseDescription, courseLessonNumber, courseResourceId } from '@/lib/courseValidation';
import { resolveCourseResources } from '@/lib/courseResources';

/**
 * The makeup course: nine videos, free for everyone who registered for the December 3 webinar,
 * and a one-time payment for anyone else. The admin pastes each
 * video's YouTube link; a video with no link yet shows as coming soon.
 */

export type CourseUser = { id: string; email: string; role: string };
type Me = CourseUser;
type Session = { id: string; url?: string; status?: string; payment_status?: string; currency?: string; amount_total?: number; client_reference_id?: string; payment_intent?: string | { id: string } | null; metadata?: Record<string, string> };

async function me(): Promise<Me | null> {
  try {
    // A webinar registration belongs to the person who signed in, not their agency's owner.
    const u = await getSignedInUser();
    return { id: u.id, email: u.email, role: u.role };
  } catch (e) {
    if (e instanceof Error && e.message === 'UNAUTHORIZED') return null;
    throw e;
  }
}

async function videoIds(): Promise<(string | null)[]> {
  const raw = await db.$queryRaw<{ value: string }[]>`SELECT value FROM "Kept" WHERE scope = 'course' AND key = ${COURSE.slug}`.then((r) => r[0]?.value);
  let saved: unknown[] = [];
  try {
    const v = raw ? JSON.parse(raw) : [];
    if (Array.isArray(v)) saved = v;
  } catch {}
  return LESSONS.map((_, i) => youtubeIdOf(saved[i]));
}

/** free: registered for the webinar. paid: bought it. admin: the site's admin. */
async function accessOf(u: Me): Promise<'admin' | 'free' | 'paid' | null> {
  if (u.role === 'ADMIN') return 'admin';
  const rows = await db.$queryRaw<{ free: boolean; paid: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM webinar_signups s WHERE s.slug = ${COURSE.webinar} AND s.email = ${u.email.trim().toLowerCase()}) AS free,
           EXISTS (SELECT 1 FROM course_access a WHERE a.course = ${COURSE.slug} AND a.user_id = ${u.id} AND a.paid_at IS NOT NULL) AS paid`;
  return rows[0]?.free ? 'free' : rows[0]?.paid ? 'paid' : null;
}

/** Every content mutation and upload uses the same administrator check. */
export async function requireCourseAdmin(): Promise<CourseUser> {
  const u = await me();
  if (!u) throw new InputError('Sign in first.', 401);
  if (u.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  return u;
}

/** Download access must be checked afresh, even when the page was already open. */
export async function requireCourseAccess(): Promise<CourseUser> {
  const u = await me();
  if (!u) throw new InputError('Sign in to access your lesson resources.', 401);
  if (!(await accessOf(u))) throw new InputError('Course access is required for this resource.', 403);
  return u;
}

type SavedLesson = {
  revision: string;
  youtubeId: string | null;
  description: string;
  resources: CourseResource[];
};
const lessonKey = (n: number) => COURSE.slug + ':' + n;

function parseSavedLesson(value: string): SavedLesson {
  const saved = JSON.parse(value) as Partial<SavedLesson>;
  if (typeof saved.revision !== 'string' || typeof saved.description !== 'string' || !Array.isArray(saved.resources) || (saved.youtubeId !== null && !youtubeIdOf(saved.youtubeId))) throw new Error('Invalid saved lesson content.');
  return saved as SavedLesson;
}

async function savedLessons(): Promise<Map<number, SavedLesson>> {
  const rows = await db.$queryRaw<{ key: string; value: string }[]>`SELECT key, value FROM "Kept" WHERE scope = 'course_lesson' AND key LIKE ${COURSE.slug + ':%'}`;
  const saved = new Map<number, SavedLesson>();
  for (const row of rows) {
    const n = Number(row.key.slice(COURSE.slug.length + 1));
    if (Number.isInteger(n) && n >= 1 && n <= LESSONS.length) saved.set(n, parseSavedLesson(row.value));
  }
  return saved;
}

/** Called only after authorization; public visitors receive the static course outline. */
async function availableLessons(): Promise<CourseLesson[]> {
  const [ids, saved] = await Promise.all([videoIds(), savedLessons()]);
  return LESSONS.map((l, i) => {
    const override = saved.get(i + 1);
    return { n: i + 1, title: l.title, blurb: l.blurb, youtubeId: override ? override.youtubeId : ids[i], description: override?.description ?? l.blurb, resources: override?.resources ?? [], revision: override?.revision ?? null };
  });
}

/** What the page shows this visitor. Lesson materials only leave the server for someone with access. */
export async function courseView(): Promise<CourseView> {
  const u = await me();
  const access = u ? await accessOf(u) : null;
  const lessons: CourseLesson[] = access
    ? await availableLessons()
    : LESSONS.map((l, i) => ({ n: i + 1, title: l.title, blurb: l.blurb, youtubeId: null, description: l.blurb, resources: [], revision: null }));
  return {
    state: access ? 'open' : u ? 'pay' : 'signin',
    access,
    admin: access === 'admin',
    price: COURSE.cents / 100,
    lessons,
  };
}

/** A download ID must still belong to this saved lesson, not a removed attachment or an unfinished upload. */
export async function publishedCourseResource(n: number, id: string): Promise<CourseResource> {
  await requireCourseAccess();
  const lesson = (await availableLessons()).find((l) => l.n === n);
  const resource = lesson?.resources.find((r) => r.id === id);
  if (!resource) throw new InputError('That lesson resource was not found.', 404);
  return resource;
}

/** Admin: save the complete lesson in one compare-and-swap, so simultaneous edits do not overwrite each other. */
export async function saveCourseLesson(input: Record<string, unknown>) {
  await requireCourseAdmin();
  const n = courseLessonNumber(input.lesson);
  const revision = input.revision === null ? null : courseResourceId(input.revision);
  const description = courseDescription(input.description);
  if (typeof input.youtube !== 'string') throw new InputError('Enter a YouTube link, or leave it empty to remove the video.');
  const youtube = input.youtube.trim();
  const youtubeId = youtube === '' ? null : youtubeIdOf(youtube);
  if (youtube && !youtubeId) throw new InputError('That does not look like a YouTube link.');
  const existing = (await savedLessons()).get(n);
  if ((existing?.revision ?? null) !== revision) throw new InputError('This lesson changed in another tab. Reload the course before saving again.', 409);
  const resources = await resolveCourseResources(n, input.resources);
  const saved: SavedLesson = { revision: randomUUID(), youtubeId, description, resources };
  const value = JSON.stringify(saved);
  const changed = await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt")
    VALUES ('course_lesson', ${lessonKey(n)}, ${value}, now())
    ON CONFLICT (scope, key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()
    WHERE ("Kept".value::jsonb ->> 'revision') = ${revision}`;
  if (changed !== 1) throw new InputError('This lesson changed in another tab. Reload the course before saving again.', 409);
  return courseView();
}

/** Preserve the existing video-only endpoint for already-open admin pages. */
export async function setVideo(n: unknown, youtube: unknown) {
  await requireCourseAdmin();
  const number = courseLessonNumber(n);
  const lesson = (await availableLessons()).find((l) => l.n === number)!;
  return saveCourseLesson({ lesson: number, youtube, description: lesson.description, resources: lesson.resources, revision: lesson.revision });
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
  // Honor checkouts issued at the previous $97 price; all new checkouts use COURSE.cents.
  if (s.status !== 'complete' || s.payment_status !== 'paid' || s.currency !== 'usd' || (s.amount_total !== COURSE.cents && s.amount_total !== 9700)) throw new InputError('Payment is still pending.', 409);
  const pay = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null;
  await db.$executeRaw`INSERT INTO course_access (course, user_id, checkout_id, payment_id, paid_at) VALUES (${COURSE.slug}, ${userId}, ${sessionId}, ${pay}, now())
    ON CONFLICT (course, user_id) DO UPDATE SET checkout_id = EXCLUDED.checkout_id, payment_id = EXCLUDED.payment_id, paid_at = coalesce(course_access.paid_at, now())`;
  return { open: true, cents: s.amount_total };
}

/** The buyer is back from Stripe: only their own checkout counts. */
export async function confirmCourse(sessionId: string) {
  const u = await me();
  if (!u) throw new InputError('Sign in first.', 401);
  return fulfilCourse(sessionId, u.id);
}
