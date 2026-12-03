import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';

/**
 * The Learning Center: free videos (embedded from the Stakeout Search YouTube channel) on using
 * the tools, local SEO and AI SEO. Any signed-in account can watch; an admin adds, edits, orders
 * and hides them. Kept apart from webinar replays, which are their own thing.
 */

export const TOPICS = { tools: 'Using the tools', local: 'Local SEO', ai: 'AI SEO', hacks: 'Hacks' } as const;
export type Topic = keyof typeof TOPICS;
export const LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const;
/** Where a video's button takes the viewer: into the tool it teaches. */
export const CTAS: Record<string, { label: string; href: string }> = {
  'new-scan': { label: 'Start a scan', href: '/new-scan' },
  scans: { label: 'Open my scans', href: '/scans' },
  profiles: { label: 'Open Connected Accounts', href: '/profiles' },
  prospects: { label: 'Open Prospects', href: '/prospects' },
  mcp: { label: 'Connect an AI agent', href: '/mcp' },
};

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** The video's id from a YouTube link of any usual shape (watch, youtu.be, shorts, live, embed) or the bare id. */
export function youtubeIdOf(v: unknown): string | null {
  const s = line(v, 300);
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

type Row = { id: bigint; youtube_id: string; title: string; blurb: string; topic: string; level: string; minutes: string; start_order: number | null; cta: string; hidden: boolean; sort: number; created_at: Date; watched: boolean };

/** Every video this account can see (an admin sees hidden ones too), in order, with what it has watched. */
export async function videosFor(u: { id: string; role: string }) {
  const admin = u.role === 'ADMIN';
  const rows = await db.$queryRaw<Row[]>`
    SELECT v.*, EXISTS (SELECT 1 FROM learning_watched w WHERE w.video_id = v.id AND w.user_id = ${u.id}) AS watched
    FROM learning_videos v WHERE (${admin}::boolean OR NOT v.hidden) ORDER BY v.sort, v.created_at DESC LIMIT 500`;
  return {
    admin,
    topics: TOPICS,
    levels: LEVELS,
    ctas: CTAS,
    videos: rows.map((r) => ({
      id: String(r.id), youtubeId: r.youtube_id, title: r.title, blurb: r.blurb, topic: r.topic in TOPICS ? r.topic : 'tools', level: r.level, minutes: r.minutes,
      startOrder: r.start_order, cta: r.cta in CTAS ? r.cta : '', hidden: r.hidden, sort: r.sort, watched: r.watched,
      isNew: Date.now() - r.created_at.getTime() < 14 * 86400000,
    })),
  };
}

const idOf = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{1,18}$/.test(v)) throw new InputError('Say which video.');
  return BigInt(v);
};

export async function setWatched(u: { id: string }, id: unknown, watched: unknown) {
  const vid = idOf(id);
  if (watched === false) await db.$executeRaw`DELETE FROM learning_watched WHERE user_id = ${u.id} AND video_id = ${vid}`;
  else await db.$executeRaw`INSERT INTO learning_watched (user_id, video_id) SELECT ${u.id}, id FROM learning_videos WHERE id = ${vid} ON CONFLICT DO NOTHING`;
  return { ok: true };
}

/** An admin's change: { add: {...} }, { update: id, ...fields }, { remove: id }. */
export async function manage(u: { role: string }, b: Record<string, unknown>) {
  if (u.role !== 'ADMIN') throw new InputError('Not found.', 404);
  const fields = (raw: Record<string, unknown>) => {
    const youtube = youtubeIdOf(raw.youtube);
    if (!youtube) throw new InputError('Paste the video’s YouTube link.');
    const title = line(raw.title, 120);
    if (title.length < 3) throw new InputError('Give the video a title.');
    const topic = typeof raw.topic === 'string' && raw.topic in TOPICS ? raw.topic : null;
    if (!topic) throw new InputError('Pick a topic.');
    const level = (LEVELS as readonly string[]).includes(raw.level as string) ? (raw.level as string) : 'Beginner';
    const minutes = /^\d{1,3}:\d{2}$/.test(line(raw.minutes, 8)) ? line(raw.minutes, 8) : '';
    const so = Number(raw.startOrder);
    const startOrder = raw.startOrder === null || raw.startOrder === '' || raw.startOrder === undefined || !Number.isInteger(so) || so < 1 || so > 99 ? null : so;
    const sort = Number.isInteger(Number(raw.sort)) ? Math.max(0, Math.min(9999, Number(raw.sort))) : 0;
    return { youtube, title, blurb: line(raw.blurb, 240), topic, level, minutes, startOrder, cta: typeof raw.cta === 'string' && raw.cta in CTAS ? raw.cta : '', hidden: raw.hidden === true, sort };
  };
  if (b.remove !== undefined) {
    await db.$executeRaw`DELETE FROM learning_videos WHERE id = ${idOf(b.remove)}`;
    return { ok: true };
  }
  if (b.update !== undefined) {
    const f = fields(b);
    await db.$executeRaw`UPDATE learning_videos SET youtube_id = ${f.youtube}, title = ${f.title}, blurb = ${f.blurb}, topic = ${f.topic}, level = ${f.level}, minutes = ${f.minutes}, start_order = ${f.startOrder}, cta = ${f.cta}, hidden = ${f.hidden}, sort = ${f.sort} WHERE id = ${idOf(b.update)}`;
    return { ok: true };
  }
  const f = fields((b.add ?? {}) as Record<string, unknown>);
  await db.$executeRaw`INSERT INTO learning_videos (youtube_id, title, blurb, topic, level, minutes, start_order, cta, hidden, sort) VALUES (${f.youtube}, ${f.title}, ${f.blurb}, ${f.topic}, ${f.level}, ${f.minutes}, ${f.startOrder}, ${f.cta}, ${f.hidden}, ${f.sort})`;
  return { ok: true };
}
