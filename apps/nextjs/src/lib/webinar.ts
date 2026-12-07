import { randomBytes } from 'crypto';
import { cookies } from 'next/headers';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { redis } from '@stakeout/core/redis';
import { getAuthenticatedUser } from '@/lib/auth';
import { appUrl, mailerConfigured, sendNoticeEmail } from '@/lib/mailer';
import { stripe, stripeConfigured } from '@/lib/stripe';
import { COURSE } from '@/lib/courseOffer';

/**
 * Webinars: a public page per session (public/webinars/<slug>/index.html) with sign-up, the YouTube
 * stream, questions with voting, and the replay. What is fixed about a session is here; what changes
 * on the day (stage and the YouTube video) is a stored flag ("Kept": scope webinar, key <slug>), set
 * from the host view, so going live needs no deploy.
 */
export const WEBINARS: Record<string, { title: string; short: string; startsAt: string; when: string; minutes: number; registrationClosed?: boolean }> = {
  'green-grids-dead-phones': {
    title: 'Green Grids, Dead Phones: How to Generate Calls with AI Search',
    short: 'Green Grids, Dead Phones',
    startsAt: '2026-12-03T14:00:00-05:00',
    when: 'Thursday, December 3 · 2:00 PM ET',
    minutes: 90,
    registrationClosed: true,
  },
};
/** Webinar emails go out from an address nobody reads, on the site's own verified domain. */
const FROM = 'Stakeout Search <no-reply@stakeoutsearch.com>';
export type Stage = 'before' | 'live' | 'replay';
export type WebinarState = { stage: Stage; youtubeId: string | null; meetUrl?: string | null };

/** A Google Meet link, when the session moved there. Null for anything else. */
export function meetUrlOf(input: unknown): string | null {
  const m = typeof input === 'string' ? /^https:\/\/meet\.google\.com\/[a-z0-9-]{3,60}(\?[\w=&-]{0,80})?$/i.exec(input.trim()) : null;
  return m ? m[0] : null;
}

export function webinarOf(slug: unknown) {
  const w = typeof slug === 'string' ? WEBINARS[slug] : undefined;
  if (!w) throw new InputError('That webinar was not found.', 404);
  return { slug: slug as string, ...w };
}

/** The video id from a YouTube link of any usual shape (watch, live, youtu.be, embed), or the id itself. */
export function youtubeIdOf(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/))([\w-]{11})/);
  return m ? m[1] : null;
}

const seen = new Map<string, { at: number; state: WebinarState }>();
export async function stateOf(slug: string): Promise<WebinarState> {
  const hit = seen.get(slug);
  if (hit && Date.now() - hit.at < 5000) return hit.state;
  const raw = await db.$queryRaw<{ value: string }[]>`SELECT value FROM "Kept" WHERE scope = 'webinar' AND key = ${slug}`.then((r) => r[0]?.value).catch(() => undefined);
  let state: WebinarState = { stage: 'before', youtubeId: null };
  try {
    const v = raw ? (JSON.parse(raw) as Partial<WebinarState>) : {};
    state = { stage: v.stage === 'live' || v.stage === 'replay' ? v.stage : 'before', youtubeId: youtubeIdOf(v.youtubeId), meetUrl: meetUrlOf(v.meetUrl) };
  } catch {}
  seen.set(slug, { at: Date.now(), state });
  return state;
}
export async function setState(slug: string, patch: { stage?: unknown; youtube?: unknown; meet?: unknown }) {
  const now = await stateOf(slug);
  const next: WebinarState = { ...now };
  if (patch.stage !== undefined) {
    if (patch.stage !== 'before' && patch.stage !== 'live' && patch.stage !== 'replay') throw new InputError('Choose before, live or replay.');
    next.stage = patch.stage;
  }
  if (patch.youtube !== undefined) {
    const id = patch.youtube === '' ? null : youtubeIdOf(patch.youtube);
    if (patch.youtube !== '' && !id) throw new InputError('That does not look like a YouTube link.');
    next.youtubeId = id;
  }
  if (patch.meet !== undefined) {
    const url = patch.meet === '' ? null : meetUrlOf(patch.meet);
    if (patch.meet !== '' && !url) throw new InputError('That does not look like a Google Meet link.');
    next.meetUrl = url;
  }
  if (next.stage !== 'before' && !next.youtubeId) throw new InputError('Add the YouTube link before switching to live or replay.');
  const value = JSON.stringify(next);
  await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") VALUES ('webinar', ${slug}, ${value}, now()) ON CONFLICT (scope, key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`;
  seen.delete(slug);
  return next;
}

/** A browser's own id for votes and questions, and its sign-up when it has one. Set on first use. */
const VOTER = 'wb_v', SEAT = 'wb_s';
export async function visitor(create = true) {
  const jar = await cookies();
  let voter = jar.get(VOTER)?.value;
  if (!voter || !/^[a-f0-9]{24}$/.test(voter)) {
    voter = randomBytes(12).toString('hex');
    if (create) jar.set(VOTER, voter, { httpOnly: true, sameSite: 'lax', secure: true, path: '/', maxAge: 60 * 60 * 24 * 180 });
  }
  const seat = jar.get(SEAT)?.value;
  return { voter, seat: seat && /^[a-f0-9]{32}$/.test(seat) ? seat : null };
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');

/** No more than `max` of something from one address in `seconds`; when Redis is away, nothing is held back. */
async function eased(what: string, ip: string, max: number, seconds: number) {
  try {
    const key = `stakeout:webinar:${what}:${ip}`;
    const n = await redis().incr(key);
    if (n === 1) await redis().expire(key, seconds);
    if (n > max) throw new InputError('That is a lot in a short time. Try again in a few minutes.', 429);
  } catch (e) {
    if (e instanceof InputError) throw e;
  }
}
const ipOf = (req: Request) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';

const pageUrl = (slug: string) => appUrl('/webinars/' + slug);

export async function register(slug: string, body: Record<string, unknown>, req: Request) {
  const w = webinarOf(slug);
  if (w.registrationClosed) throw new InputError('Registration for this webinar is closed.', 410);
  // A field people never see: only a script fills it in.
  if (clean(body.company, 50)) return { ok: true };
  const email = clean(body.email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new InputError('Enter a valid email address.');
  const name = clean(body.name, 80), url = clean(body.url, 300), question = text(body.question, 500);
  await eased('signup', ipOf(req), 12, 3600);
  const token = randomBytes(16).toString('hex');
  const rows = await db.$queryRaw<{ id: bigint; token: string; confirm_sent_at: Date | null; fresh: boolean }[]>`
    INSERT INTO webinar_signups (slug, email, name, url, question, token) VALUES (${slug}, ${email}, ${name || null}, ${url || null}, ${question || null}, ${token})
    ON CONFLICT (slug, email) DO UPDATE SET name = coalesce(EXCLUDED.name, webinar_signups.name), url = coalesce(EXCLUDED.url, webinar_signups.url), question = coalesce(EXCLUDED.question, webinar_signups.question)
    RETURNING id, token, confirm_sent_at, (xmax = 0) AS fresh`;
  const row = rows[0];
  const { voter } = await visitor();
  (await cookies()).set(SEAT, row.token, { httpOnly: true, sameSite: 'lax', secure: true, path: '/', maxAge: 60 * 60 * 24 * 180 });
  // A question sent with the sign-up goes on the list, once.
  if (question && row.fresh) await db.$executeRaw`INSERT INTO webinar_questions (slug, signup_id, name, body, voter) VALUES (${slug}, ${row.id}, ${name || null}, ${question}, ${voter})`.catch(() => {});
  let emailed = Boolean(row.confirm_sent_at);
  if (!row.confirm_sent_at && mailerConfigured()) {
    try {
      await sendNoticeEmail(email, `You’re in: ${w.short}, ${w.when}`, [
        `Hi${name ? ' ' + name : ''},`,
        `Your seat is saved for ${w.title}.`,
        `${w.when} · ${w.minutes} minutes plus live Q&A.`,
        'It plays in your browser on the page below. No download.',
        'Because you registered, the replay is free for you afterwards (it is $97 otherwise). You will sign in with this email address to watch it.',
        ...(url ? ['We have your business or URL on the list to run live.'] : []),
        'You are getting this because you registered for this webinar at stakeoutsearch.com.',
      ], { label: 'Open the webinar page', url: pageUrl(slug) }, FROM);
      await db.$executeRaw`UPDATE webinar_signups SET confirm_sent_at = now() WHERE id = ${row.id}`;
      emailed = true;
    } catch (e) {
      console.error('[webinar] confirmation not sent:', (e as Error).message);
    }
  }
  return { ok: true, emailed };
}

export async function publicView(slug: string) {
  const w = webinarOf(slug), state = await stateOf(slug), { voter, seat } = await visitor(false);
  const saved = seat ? await db.$queryRaw<{ id: bigint }[]>`SELECT id FROM webinar_signups WHERE slug = ${slug} AND token = ${seat}`.then((r) => r.length > 0).catch(() => false) : false;
  if (saved && state.stage !== 'before') {
    if (state.stage === 'live') await db.$executeRaw`UPDATE webinar_signups SET seen_live_at = coalesce(seen_live_at, now()) WHERE slug = ${slug} AND token = ${seat}`.catch(() => {});
    else await db.$executeRaw`UPDATE webinar_signups SET seen_replay_at = coalesce(seen_replay_at, now()) WHERE slug = ${slug} AND token = ${seat}`.catch(() => {});
  }
  // A replay is for a signed-in Stakeout Search account that either registered before the live
  // session ended (free) or bought it. The recording's address is sent to nobody else. The live
  // stream stays open to everyone.
  let locked: false | 'signin' | 'pay' = false;
  if (state.stage === 'replay') {
    const u = await getAuthenticatedUser().catch(() => null);
    locked = !u ? 'signin' : (await replayOpenTo(slug, u, seat)) ? false : 'pay';
  }
  return { slug, title: w.title, startsAt: w.startsAt, when: w.when, minutes: w.minutes, stage: state.stage, youtubeId: state.stage === 'before' || locked ? null : state.youtubeId, meetUrl: state.stage === 'live' ? state.meetUrl ?? null : null, locked, replayPrice: REPLAY_CENTS / 100, saved, questions: await questionsOf(slug, voter) };
}

/** What a replay costs someone who did not register for the live session. */
export const REPLAY_CENTS = 9700;

/** This account may watch the replay: an admin, a buyer, or someone who registered before the live session ended. */
async function replayOpenTo(slug: string, u: { id: string; email: string; role: string }, seat: string | null | undefined) {
  if (u.role === 'ADMIN') return true;
  const w = webinarOf(slug), ends = new Date(Date.parse(w.startsAt) + w.minutes * 60000);
  const rows = await db.$queryRaw<{ ok: boolean }[]>`
    SELECT (EXISTS (SELECT 1 FROM webinar_replay_access a WHERE a.slug = ${slug} AND a.user_id = ${u.id} AND a.paid_at IS NOT NULL)
      OR EXISTS (SELECT 1 FROM webinar_signups s WHERE s.slug = ${slug} AND s.created_at <= ${ends} AND (s.email = ${u.email.toLowerCase()} OR s.token = ${seat ?? ''}))) AS ok`.catch(() => []);
  return Boolean(rows[0]?.ok);
}

type ReplaySession = { id: string; url?: string; status?: string; payment_status?: string; currency?: string; amount_total?: number; client_reference_id?: string; payment_intent?: string | { id: string } | null; metadata?: Record<string, string> };

/** Starts the $97 checkout for a replay. The price comes from here, never the browser. */
export async function replayCheckout(slug: string, u: { id: string; email: string; role: string }, origin: string) {
  const w = webinarOf(slug), { seat } = await visitor(false);
  if (await replayOpenTo(slug, u, seat)) return { open: true };
  if (!stripeConfigured()) throw new InputError('Checkout is not switched on yet.', 503);
  const meta = { kind: 'webinar_replay', slug, userId: u.id };
  const page = origin + '/webinars/' + slug;
  const session = await stripe<ReplaySession>('/checkout/sessions', 'POST', {
    mode: 'payment',
    client_reference_id: u.id,
    customer_email: u.email,
    metadata: meta,
    payment_intent_data: { description: 'Stakeout webinar replay: ' + w.short, metadata: meta },
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: REPLAY_CENTS, product_data: { name: 'Stakeout Search · Webinar replay', description: w.title + '. The full recorded session, to watch on stakeoutsearch.com with your account.' } } }],
    success_url: page + '?paid={CHECKOUT_SESSION_ID}',
    cancel_url: page,
  }, randomBytes(16).toString('hex'));
  if (!session.url) throw new InputError('Stripe did not open a checkout page. Try again.', 502);
  await db.$executeRaw`INSERT INTO webinar_replay_access (slug, user_id, checkout_id) VALUES (${slug}, ${u.id}, ${session.id})
    ON CONFLICT (slug, user_id) DO UPDATE SET checkout_id = EXCLUDED.checkout_id WHERE webinar_replay_access.paid_at IS NULL`;
  return { url: session.url };
}

/**
 * A paid replay checkout opens the replay for its account, once. Called when the buyer comes back
 * from Stripe (for their own account only) and by Stripe's webhook; safe to repeat.
 */
export async function fulfilReplay(sessionId: string, onlyUser?: string) {
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) throw new InputError('Unknown checkout.', 404);
  const s = await stripe<ReplaySession>('/checkout/sessions/' + encodeURIComponent(sessionId));
  const slug = s.metadata?.slug ?? '', userId = s.metadata?.userId ?? '';
  if (s.metadata?.kind !== 'webinar_replay' || !WEBINARS[slug] || !userId || s.client_reference_id !== userId || (onlyUser && onlyUser !== userId)) throw new InputError('Unknown checkout.', 404);
  if (s.status !== 'complete' || s.payment_status !== 'paid' || s.currency !== 'usd') throw new InputError('Payment is still pending.', 409);
  const pay = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null;
  await db.$executeRaw`INSERT INTO webinar_replay_access (slug, user_id, checkout_id, payment_id, paid_at) VALUES (${slug}, ${userId}, ${sessionId}, ${pay}, now())
    ON CONFLICT (slug, user_id) DO UPDATE SET checkout_id = EXCLUDED.checkout_id, payment_id = EXCLUDED.payment_id, paid_at = coalesce(webinar_replay_access.paid_at, now())`;
  return { open: true, slug };
}

export async function questionsOf(slug: string, voter: string, all = false) {
  const rows = await db.$queryRaw<{ id: bigint; body: string; name: string | null; hidden: boolean; answered: boolean; created_at: Date; votes: bigint; mine: boolean; own: boolean }[]>`
    SELECT q.id, q.body, q.name, q.hidden, q.answered, q.created_at, (SELECT count(*) FROM webinar_votes v WHERE v.question_id = q.id) AS votes,
      EXISTS (SELECT 1 FROM webinar_votes v WHERE v.question_id = q.id AND v.voter = ${voter}) AS mine, (q.voter = ${voter}) AS own
    FROM webinar_questions q WHERE q.slug = ${slug} AND (${all}::boolean OR NOT q.hidden) ORDER BY q.answered, votes DESC, q.created_at LIMIT 200`.catch(() => []);
  return rows.map((q) => ({ id: String(q.id), body: q.body, name: q.name ? q.name.split(' ')[0] : null, votes: Number(q.votes), mine: q.mine, own: q.own, answered: q.answered, ...(all ? { hidden: q.hidden, at: q.created_at } : {}) }));
}

export async function ask(slug: string, body: Record<string, unknown>, req: Request) {
  webinarOf(slug);
  const q = text(body.body, 500);
  if (q.length < 5) throw new InputError('Type your question first.');
  await eased('ask', ipOf(req), 8, 600);
  const { voter, seat } = await visitor();
  const who = seat ? await db.$queryRaw<{ id: bigint; name: string | null }[]>`SELECT id, name FROM webinar_signups WHERE slug = ${slug} AND token = ${seat}`.then((r) => r[0]).catch(() => undefined) : undefined;
  await db.$executeRaw`INSERT INTO webinar_questions (slug, signup_id, name, body, voter) VALUES (${slug}, ${who?.id ?? null}, ${who?.name ?? null}, ${q}, ${voter})`;
  return { ok: true, questions: await questionsOf(slug, voter) };
}

export async function vote(slug: string, id: unknown, req: Request) {
  webinarOf(slug);
  if (typeof id !== 'string' || !/^\d{1,18}$/.test(id)) throw new InputError('Say which question.');
  await eased('vote', ipOf(req), 120, 600);
  const { voter } = await visitor();
  const qid = BigInt(id);
  const gone = await db.$executeRaw`DELETE FROM webinar_votes WHERE question_id = ${qid} AND voter = ${voter}`;
  if (!gone) await db.$executeRaw`INSERT INTO webinar_votes (question_id, voter) SELECT ${qid}, ${voter} WHERE EXISTS (SELECT 1 FROM webinar_questions WHERE id = ${qid} AND slug = ${slug} AND NOT hidden) ON CONFLICT DO NOTHING`;
  return { ok: true, questions: await questionsOf(slug, voter) };
}

/* ---- the host's side (admin only; the routes check) ---- */

export async function hostView(slug: string) {
  const w = webinarOf(slug), state = await stateOf(slug);
  const people = await db.$queryRaw<{ email: string; name: string | null; url: string | null; question: string | null; created_at: Date; confirm_sent_at: Date | null; reminder_sent_at: Date | null; live_sent_at: Date | null; replay_sent_at: Date | null; inspector_sent_at: Date | null; course_sent_at: Date | null; seen_live_at: Date | null; seen_replay_at: Date | null }[]>`
    SELECT email, name, url, question, created_at, confirm_sent_at, reminder_sent_at, live_sent_at, replay_sent_at, inspector_sent_at, course_sent_at, seen_live_at, seen_replay_at FROM webinar_signups WHERE slug = ${slug} ORDER BY created_at DESC LIMIT 2000`.catch(() => []);
  const n = (f: (p: (typeof people)[number]) => unknown) => people.filter(f).length;
  return {
    slug, title: w.title, when: w.when, stage: state.stage, youtubeId: state.youtubeId, page: pageUrl(slug), mailer: mailerConfigured(),
    totals: { signups: people.length, confirmed: n((p) => p.confirm_sent_at), reminded: n((p) => p.reminder_sent_at), toldLive: n((p) => p.live_sent_at), sentReplay: n((p) => p.replay_sent_at), sentInspector: n((p) => p.inspector_sent_at), sentCourse: n((p) => p.course_sent_at), watchedLive: n((p) => p.seen_live_at), watchedReplay: n((p) => p.seen_replay_at), urls: n((p) => p.url) },
    people: people.map((p) => ({ email: p.email, name: p.name, url: p.url, question: p.question, at: p.created_at, live: Boolean(p.seen_live_at), replay: Boolean(p.seen_replay_at) })),
    questions: await questionsOf(slug, '-', true),
  };
}

export async function moderate(slug: string, id: unknown, patch: { hidden?: unknown; answered?: unknown }) {
  if (typeof id !== 'string' || !/^\d{1,18}$/.test(id)) throw new InputError('Say which question.');
  const qid = BigInt(id);
  if (typeof patch.hidden === 'boolean') await db.$executeRaw`UPDATE webinar_questions SET hidden = ${patch.hidden} WHERE id = ${qid} AND slug = ${slug}`;
  if (typeof patch.answered === 'boolean') await db.$executeRaw`UPDATE webinar_questions SET answered = ${patch.answered} WHERE id = ${qid} AND slug = ${slug}`;
  return { ok: true };
}

/** Where the AI Inspector email sends people. */
const SITE_INSPECTOR = 'https://www.stakeoutsearch.com/ai-inspector';

const SITE_COURSE = 'https://www.stakeoutsearch.com/webinars/green-grids-dead-phones';

const MAILS = {
  reminder: { col: 'reminder_sent_at', subject: (w: { short: string }) => `Today at 2 PM ET: ${w.short}`, lines: (w: { when: string }) => ['We go live today at 2:00 PM ET. The page opens ten minutes early.', 'Have a question ready. The most wanted ones get answered first.'], label: 'Join at 2 PM' },
  live: { col: 'live_sent_at', subject: () => 'We’re live now', lines: () => ['The stream has started. Join on the page and ask your question beside the video.'], label: 'Watch live' },
  inspector: { col: 'inspector_sent_at', subject: () => 'Your AI Inspector download', lines: () => ['Here is the Chrome extension from the webinar: the Stakeout AI Inspector.', 'Run a Google search, capture the AI answer, and it lists the URLs inside that answer that never show up in the citation list.', 'It takes about two minutes to install. The page has the four steps.', 'It works in Chrome on a desktop or laptop. Your captures stay on your computer.'], label: 'Download the extension', url: SITE_INSPECTOR },
  meet: { col: 'meet_sent_at', subject: () => 'New link: we moved to Google Meet', lines: () => ['The YouTube stream was cancelled, so the session is on Google Meet instead. We are live now.', 'Use the link below to join. The slides and the free Chrome extension are on the webinar page: https://www.stakeoutsearch.com/webinars/green-grids-dead-phones'], label: 'Join on Google Meet', url: '' },
  course: { col: 'course_sent_at', subject: () => 'Sorry about the webinar. Here’s a free course to make up for it.', lines: () => ['Today’s webinar was a mess. The stream died, we moved rooms halfway through, and I never got to show you what I planned to.', 'So I am recording it properly instead: nine videos on getting a local business named in Google’s AI Overview and other AI answers, from the listing and a tappable phone number to follow-up questions, Google Ads and checking it on a real phone.', `It’s called Green Grids, Dead Webinar. It’s $${COURSE.cents / 100} for everyone else and free for you.`, 'Sign in with this email address and it opens. Videos appear on the page as they are recorded. The slides and the free Chrome extension from the session are there too.', 'Brock Misner, Stakeout Search'], label: 'Watch the course', url: SITE_COURSE },
  replay: { col: 'replay_sent_at', subject: (w: { short: string }) => `The replay: ${w.short}`, lines: () => ['Here is the full session, plus every question we answered.', 'It is free for you because you registered. Sign in to Stakeout Search with this email address to watch it (a free account is enough; make one with this address if you have none).'], label: 'Watch the replay' },
} as const;
export type MailKind = keyof typeof MAILS;

/** Sends one kind of email to the next people who have not had it (60 at most a call); says how many are left. */
export async function sendBatch(slug: string, kind: unknown) {
  const w = webinarOf(slug);
  if (kind !== 'reminder' && kind !== 'live' && kind !== 'replay' && kind !== 'inspector' && kind !== 'meet' && kind !== 'course') throw new InputError('Choose reminder, live, replay, inspector, meet or course.');
  const meetUrl = kind === 'meet' ? (await stateOf(slug)).meetUrl : null;
  if (kind === 'meet' && !meetUrl) throw new InputError('Save the Google Meet link first.');
  if (!mailerConfigured()) throw new InputError('Email is not set up on the site.', 503);
  const m = MAILS[kind];
  const next = kind === 'reminder'
    ? await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND reminder_sent_at IS NULL ORDER BY id LIMIT 60`
    : kind === 'live'
      ? await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND live_sent_at IS NULL ORDER BY id LIMIT 60`
      : kind === 'course'
        ? await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND course_sent_at IS NULL ORDER BY id LIMIT 60`
      : kind === 'meet'
        ? await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND meet_sent_at IS NULL ORDER BY id LIMIT 60`
      : kind === 'inspector'
        ? await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND inspector_sent_at IS NULL ORDER BY id LIMIT 60`
        : await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND replay_sent_at IS NULL ORDER BY id LIMIT 60`;
  let sent = 0, failed = 0;
  for (const p of next) {
    try {
      await sendNoticeEmail(p.email, m.subject(w), [`Hi${p.name ? ' ' + p.name : ''},`, ...m.lines(w), 'You are getting this because you registered for this webinar at stakeoutsearch.com.'], { label: m.label, url: meetUrl ?? ('url' in m && m.url ? m.url : pageUrl(slug)) }, FROM);
      if (kind === 'reminder') await db.$executeRaw`UPDATE webinar_signups SET reminder_sent_at = now() WHERE id = ${p.id}`;
      else if (kind === 'live') await db.$executeRaw`UPDATE webinar_signups SET live_sent_at = now() WHERE id = ${p.id}`;
      else if (kind === 'course') await db.$executeRaw`UPDATE webinar_signups SET course_sent_at = now() WHERE id = ${p.id}`;
      else if (kind === 'meet') await db.$executeRaw`UPDATE webinar_signups SET meet_sent_at = now() WHERE id = ${p.id}`;
      else if (kind === 'inspector') await db.$executeRaw`UPDATE webinar_signups SET inspector_sent_at = now() WHERE id = ${p.id}`;
      else await db.$executeRaw`UPDATE webinar_signups SET replay_sent_at = now() WHERE id = ${p.id}`;
      sent++;
    } catch (e) {
      failed++;
      console.error('[webinar] ' + kind + ' email not sent:', (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 550));
  }
  const left = kind === 'reminder'
    ? await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM webinar_signups WHERE slug = ${slug} AND reminder_sent_at IS NULL`
    : kind === 'live'
      ? await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM webinar_signups WHERE slug = ${slug} AND live_sent_at IS NULL`
      : kind === 'course'
        ? await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM webinar_signups WHERE slug = ${slug} AND course_sent_at IS NULL`
      : kind === 'meet'
        ? await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM webinar_signups WHERE slug = ${slug} AND meet_sent_at IS NULL`
      : kind === 'inspector'
        ? await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM webinar_signups WHERE slug = ${slug} AND inspector_sent_at IS NULL`
        : await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM webinar_signups WHERE slug = ${slug} AND replay_sent_at IS NULL`;
  return { sent, failed, left: Number(left[0]?.n ?? 0) };
}

const SUPPORT = 'support@stakeoutsearch.com';
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The invitation to account holders: text and three screenshots. Each entry is a paragraph, an image or a list. */
function inviteParts(w: ReturnType<typeof webinarOf>, slug: string): ({ p: string } | { img: string; alt: string } | { list: string[] } | { link: string })[] {
  const img = (n: string) => appUrl('/webinars/' + slug + '/email/' + n + '.jpg');
  return [
    { p: 'Hey,' },
    { p: 'Look at this.' },
    { img: img('phone-number-on-top'), alt: 'An AI answer naming a plumber to call first, with a phone number you can tap at the top.' },
    { p: 'Someone asks an AI for an emergency plumber. It doesn’t hand back ten blue links or a map with three pins. It says “I’d call this one first” and puts a clickable phone number right at the top.' },
    { p: 'One tap and that call is gone.' },
    { p: 'Then it keeps going. The AI asks a follow-up question:' },
    { img: img('ai-follow-up'), alt: 'The AI asking what type of plumbing issue it is and how fast service is needed.' },
    { p: 'What broke? How fast do you need someone? The customer answers, and a second answer comes back with a new shortlist:' },
    { img: img('turn-two'), alt: 'The AI’s second answer: a map and a short list of same-day plumbers.' },
    { p: 'That’s turn two. Turn three narrows it again. Every turn is another chance to be the business it names, or to be dropped.' },
    { p: 'Your rank grid shows none of this.' },
    { p: 'Tomorrow I’m going live to show how we optimize for it:' },
    { list: ['Getting named in the AI Overview, with your clickable phone number at the very top', 'Turn two and turn three: staying in the answer when the AI asks its follow-up questions', 'Why a green grid doesn’t mean the phone rings, shown on real phones'] },
    { p: w.title },
    { p: w.when + ' · ' + w.minutes + ' minutes plus live Q&A' },
    { link: pageUrl(slug) },
    { p: 'It plays in your browser. No download. Add your business or a client’s URL when you register and I may run it live.' },
    { p: 'See you tomorrow,' },
    { p: 'Brock' },
  ];
}

/**
 * The invitation, once each, to every account with a confirmed email that has not registered
 * (admins left out). `test` sends one copy to that address and records nothing.
 */
export async function sendInvite(slug: string, test?: string) {
  const w = webinarOf(slug);
  if (!mailerConfigured()) throw new InputError('Email is not set up on the site.', 503);
  const parts = inviteParts(w, slug);
  const foot = 'You are getting this because you have a Stakeout Search account. Don’t want webinar invitations? Reply to this email and we’ll take you off. Marketing Divine LLC d/b/a Stakeout Search.';
  const text = parts.map((x) => ('p' in x ? x.p : 'list' in x ? x.list.map((l) => '- ' + l).join('\n') : 'link' in x ? 'Save your seat: ' + x.link : '')).filter(Boolean).join('\n\n') + '\n\n' + foot;
  const html = '<div style="max-width:600px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#111">' + parts.map((x) =>
    'p' in x ? '<p>' + esc(x.p) + '</p>'
    : 'img' in x ? '<p><img src="' + esc(x.img) + '" alt="' + esc(x.alt) + '" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:1px solid #ddd;border-radius:8px"></p>'
    : 'list' in x ? '<ul>' + x.list.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>'
    : '<p><a href="' + esc(x.link) + '" style="display:inline-block;background:#E8590C;color:#fff;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:8px">Save your seat</a></p><p style="font-size:14px"><a href="' + esc(x.link) + '">' + esc(x.link) + '</a></p>').join('') +
    '<p style="font-size:12.5px;color:#666;border-top:1px solid #ddd;padding-top:12px">' + esc(foot) + '</p></div>';
  const send = async (to: string) => {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: SUPPORT, subject: 'The AI answer hands out one phone number first. Is it yours?', text, html }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error('MAIL_SEND_FAILED_' + r.status);
  };
  if (test) {
    await send(test);
    return { sent: 1, failed: 0, left: 0, test: true };
  }
  const pending = () => db.$queryRaw<{ email: string }[]>`
    SELECT lower(u.email) AS email FROM "User" u
    WHERE u."emailVerifiedAt" IS NOT NULL AND u.role <> 'ADMIN'
      AND NOT EXISTS (SELECT 1 FROM webinar_signups s WHERE s.slug = ${slug} AND s.email = lower(u.email))
      AND NOT EXISTS (SELECT 1 FROM webinar_invites i WHERE i.slug = ${slug} AND i.email = lower(u.email))
    ORDER BY u."createdAt" LIMIT 60`;
  let sent = 0, failed = 0;
  for (const p of await pending()) {
    try {
      await send(p.email);
      await db.$executeRaw`INSERT INTO webinar_invites (slug, email) VALUES (${slug}, ${p.email}) ON CONFLICT DO NOTHING`;
      sent++;
    } catch (e) {
      failed++;
      console.error('[webinar] invitation not sent:', (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 550));
  }
  return { sent, failed, left: (await pending()).length };
}
