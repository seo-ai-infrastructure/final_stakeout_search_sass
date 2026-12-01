import { randomBytes } from 'crypto';
import { cookies } from 'next/headers';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { redis } from '@stakeout/core/redis';
import { appUrl, mailerConfigured, sendNoticeEmail } from '@/lib/mailer';

/**
 * Webinars: a public page per session (public/webinars/<slug>/index.html) with sign-up, the YouTube
 * stream, questions with voting, and the replay. What is fixed about a session is here; what changes
 * on the day (stage and the YouTube video) is a stored flag ("Kept": scope webinar, key <slug>), set
 * from the host view, so going live needs no deploy.
 */
export const WEBINARS: Record<string, { title: string; short: string; startsAt: string; when: string; minutes: number }> = {
  'green-grids-dead-phones': {
    title: 'Green Grids, Dead Phones: How to Generate Calls with AI Search',
    short: 'Green Grids, Dead Phones',
    startsAt: '2026-12-03T14:00:00-05:00',
    when: 'Thursday, December 3 · 2:00 PM ET',
    minutes: 90,
  },
};
/** Webinar emails go out from an address nobody reads, on the site's own verified domain. */
const FROM = 'Stakeout Search <no-reply@stakeoutsearch.com>';
export type Stage = 'before' | 'live' | 'replay';
export type WebinarState = { stage: Stage; youtubeId: string | null };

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
    state = { stage: v.stage === 'live' || v.stage === 'replay' ? v.stage : 'before', youtubeId: youtubeIdOf(v.youtubeId) };
  } catch {}
  seen.set(slug, { at: Date.now(), state });
  return state;
}
export async function setState(slug: string, patch: { stage?: unknown; youtube?: unknown }) {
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
  return { slug, title: w.title, startsAt: w.startsAt, when: w.when, minutes: w.minutes, stage: state.stage, youtubeId: state.stage === 'before' ? null : state.youtubeId, saved, questions: await questionsOf(slug, voter) };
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
  const people = await db.$queryRaw<{ email: string; name: string | null; url: string | null; question: string | null; created_at: Date; confirm_sent_at: Date | null; reminder_sent_at: Date | null; live_sent_at: Date | null; replay_sent_at: Date | null; seen_live_at: Date | null; seen_replay_at: Date | null }[]>`
    SELECT email, name, url, question, created_at, confirm_sent_at, reminder_sent_at, live_sent_at, replay_sent_at, seen_live_at, seen_replay_at FROM webinar_signups WHERE slug = ${slug} ORDER BY created_at DESC LIMIT 2000`.catch(() => []);
  const n = (f: (p: (typeof people)[number]) => unknown) => people.filter(f).length;
  return {
    slug, title: w.title, when: w.when, stage: state.stage, youtubeId: state.youtubeId, page: pageUrl(slug), mailer: mailerConfigured(),
    totals: { signups: people.length, confirmed: n((p) => p.confirm_sent_at), reminded: n((p) => p.reminder_sent_at), toldLive: n((p) => p.live_sent_at), sentReplay: n((p) => p.replay_sent_at), watchedLive: n((p) => p.seen_live_at), watchedReplay: n((p) => p.seen_replay_at), urls: n((p) => p.url) },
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

const MAILS = {
  reminder: { col: 'reminder_sent_at', subject: (w: { short: string }) => `Today at 2 PM ET: ${w.short}`, lines: (w: { when: string }) => ['We go live today at 2:00 PM ET. The page opens ten minutes early.', 'Have a question ready. The most wanted ones get answered first.'], label: 'Join at 2 PM' },
  live: { col: 'live_sent_at', subject: () => 'We’re live now', lines: () => ['The stream has started. Join on the page and ask your question beside the video.'], label: 'Watch live' },
  replay: { col: 'replay_sent_at', subject: (w: { short: string }) => `The replay: ${w.short}`, lines: () => ['Here is the full session, plus every question we answered.'], label: 'Watch the replay' },
} as const;
export type MailKind = keyof typeof MAILS;

/** Sends one kind of email to the next people who have not had it (60 at most a call); says how many are left. */
export async function sendBatch(slug: string, kind: unknown) {
  const w = webinarOf(slug);
  if (kind !== 'reminder' && kind !== 'live' && kind !== 'replay') throw new InputError('Choose reminder, live or replay.');
  if (!mailerConfigured()) throw new InputError('Email is not set up on the site.', 503);
  const m = MAILS[kind];
  const next = kind === 'reminder'
    ? await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND reminder_sent_at IS NULL ORDER BY id LIMIT 60`
    : kind === 'live'
      ? await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND live_sent_at IS NULL ORDER BY id LIMIT 60`
      : await db.$queryRaw<{ id: bigint; email: string; name: string | null }[]>`SELECT id, email, name FROM webinar_signups WHERE slug = ${slug} AND replay_sent_at IS NULL ORDER BY id LIMIT 60`;
  let sent = 0, failed = 0;
  for (const p of next) {
    try {
      await sendNoticeEmail(p.email, m.subject(w), [`Hi${p.name ? ' ' + p.name : ''},`, ...m.lines(w), 'You are getting this because you registered for this webinar at stakeoutsearch.com.'], { label: m.label, url: pageUrl(slug) }, FROM);
      if (kind === 'reminder') await db.$executeRaw`UPDATE webinar_signups SET reminder_sent_at = now() WHERE id = ${p.id}`;
      else if (kind === 'live') await db.$executeRaw`UPDATE webinar_signups SET live_sent_at = now() WHERE id = ${p.id}`;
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
      : await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM webinar_signups WHERE slug = ${slug} AND replay_sent_at IS NULL`;
  return { sent, failed, left: Number(left[0]?.n ?? 0) };
}
