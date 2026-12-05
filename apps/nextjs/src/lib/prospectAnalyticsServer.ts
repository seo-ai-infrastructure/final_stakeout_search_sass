import { db, Prisma } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { PIPELINE_FILTERS, type PipelineFilter } from './prospectCore';
import {
  ANALYTICS_TIME_ZONE, analyticsDevice, fillCreationBuckets, progressPair, recordingLabel, recordingRole,
  type Activity, type AnalyticsWindow, type CreationBucket, type CreationSeries, type OverviewProspect,
  type ProspectOverview, type ProspectOverviewInput, type ProspectTimelineEvent, type RecordingActivity,
} from './prospectAnalytics';

type Reader = Pick<Prisma.TransactionClient, '$queryRaw'>;
type Count = bigint | number;
type DateValue = Date | string;
const count = (value: Count | null | undefined) => Number(value ?? 0);
const iso = (value: DateValue | null | undefined) => value ? new Date(value).toISOString() : null;
const CONTACTED = Prisma.sql`('contacted', 'replied', 'won')`;

export type ParsedOverviewOptions = {
  window: AnalyticsWindow; filter: PipelineFilter; query: string; page: number; pageSize: number;
  from: Date | null; now: Date;
};
/** Raw URL values are validated before any database read. Unknown filters never widen a query. */
export function parseProspectOverviewOptions(input: ProspectOverviewInput | undefined, now = new Date()): ParsedOverviewOptions {
  const o = input ?? {};
  const window = o.window == null || o.window === '' ? 'all' : o.window;
  if (window !== 'all' && window !== '30' && window !== '7') throw new InputError('Choose all time, 30 days, or 7 days.');
  const filter = o.filter == null || o.filter === '' ? 'all' : o.filter;
  if (typeof filter !== 'string' || !(PIPELINE_FILTERS as readonly string[]).includes(filter)) throw new InputError('Choose a valid prospect filter.');
  if (o.query != null && typeof o.query !== 'string') throw new InputError('Enter a text search.');
  const query = typeof o.query === 'string' ? o.query.trim() : '';
  if (query.length > 200) throw new InputError('Keep the prospect search to 200 characters.');
  const integer = (value: unknown, fallback: number, max: number, name: string) => {
    if (value == null || value === '') return fallback;
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) throw new InputError(`Choose a valid ${name}.`);
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new InputError(`Choose a valid ${name}.`);
    return n;
  };
  return {
    window, filter: filter as PipelineFilter, query,
    page: integer(o.page, 1, 1_000_000, 'page'),
    // Existing agent callers request no options, and historically consumed up to 100 rows.
    pageSize: integer(o.pageSize, input === undefined ? 100 : 10, 100, 'page size'),
    from: window === 'all' ? null : new Date(now.getTime() - Number(window) * 86400000), now,
  };
}

function cohortWhere(userId: string, o: ParsedOverviewOptions) {
  // Custom prospects timestamps are stored without a zone, in UTC. Event timestamps have a zone.
  return Prisma.sql`p.user_id = ${userId}
    AND p.created_at <= (${o.now}::timestamptz AT TIME ZONE 'UTC')
    ${o.from ? Prisma.sql`AND p.created_at >= (${o.from}::timestamptz AT TIME ZONE 'UTC')` : Prisma.empty}`;
}

/** One row per owned prospect. Event joins never multiply the account's record counts. */
function factsCte(userId: string, o: ParsedOverviewOptions) {
  return Prisma.sql`WITH cohort AS (
    SELECT p.id, p.scan_id, p.name, p.status, p.created_at, p.updated_at,
      COALESCE(NULLIF(p.data->'site'->'emails'->>0, ''), NULLIF(p.data->'site'->>'email', '')) AS email,
      p.data->'site'->>'phone' AS phone,
      (p.data->'row'->>'lsaPoints')::int AS lsa, (p.data->'row'->>'adPoints')::int AS ads,
      (p.data->'row'->>'averagePosition')::float AS pos,
      s.keyword, s.city, s."stateCode" AS state_code
    FROM prospects p LEFT JOIN "GridScan" s ON s.id = p.scan_id AND s."userId" = ${userId}
    WHERE ${cohortWhere(userId, o)}
  ), event_totals AS (
    SELECT e.prospect_id,
      count(*) FILTER (WHERE e.kind = 'open') AS opens,
      count(*) FILTER (WHERE e.kind = 'read') AS reads,
      count(*) FILTER (WHERE e.kind = 'play') AS plays,
      count(*) FILTER (WHERE e.kind = 'play' AND e.detail = 'best') AS best_plays,
      count(*) FILTER (WHERE e.kind = 'play' AND e.detail = 'worst') AS worst_plays,
      min(e.at) FILTER (WHERE e.kind = 'open') AS first_open,
      max(e.at) FILTER (WHERE e.kind = 'open') AS last_open,
      max(e.at) FILTER (WHERE e.kind = 'play') AS last_play,
      max(e.at) AS last_at, (array_agg(e.device ORDER BY e.at DESC, e.id DESC))[1] AS last_device
    FROM prospect_events e JOIN cohort p ON p.id = e.prospect_id
    WHERE e.kind IN ('open', 'read', 'play') GROUP BY e.prospect_id
  ), facts AS (
    SELECT p.*, COALESCE(e.opens, 0) AS opens, COALESCE(e.reads, 0) AS reads,
      COALESCE(e.plays, 0) AS plays, COALESCE(e.best_plays, 0) AS best_plays,
      COALESCE(e.worst_plays, 0) AS worst_plays,
      e.first_open, e.last_open, e.last_play, e.last_at, e.last_device
    FROM cohort p LEFT JOIN event_totals e ON e.prospect_id = p.id
  )`;
}

function pipelineWhere(o: ParsedOverviewOptions) {
  const filters: Record<PipelineFilter, Prisma.Sql> = {
    all: Prisma.sql`TRUE`,
    hot: Prisma.sql`(f.opens > 0 OR f.plays > 0) AND f.status IN ('unlocked', 'contacted')`,
    watched: Prisma.sql`f.plays > 0`,
    not_sent: Prisma.sql`f.status = 'unlocked'`,
    contacted: Prisma.sql`f.status IN ${CONTACTED}`,
    replied: Prisma.sql`f.status IN ('replied', 'won')`,
  };
  // Literal substring search: '%' and '_' are not hidden SQL wildcard operators.
  return Prisma.sql`(${filters[o.filter]}) AND (${o.query} = '' OR
    STRPOS(LOWER(CONCAT_WS(' ', f.name, f.keyword, f.city, f.state_code)), LOWER(${o.query})) > 0)`;
}

type Summary = Record<'unlocked' | 'with_email' | 'contacted' | 'opened' | 'read' | 'watched' | 'replied' | 'won' | 'skipped' | 'views' | 'plays' | 'hot' | 'not_sent' | 'matched' | 'all_events' | 'contact_open_prospects' | 'contact_open_events' | 'contact_read_prospects' | 'contact_read_events' | 'contact_best_prospects' | 'contact_best_events' | 'contact_worst_prospects' | 'contact_worst_events', Count> & { first_created: Date | null };
type FactRow = {
  id: string; scan_id: string; name: string; status: string; created_at: DateValue; updated_at: DateValue;
  email: string | null; phone: string | null; lsa: number | null; ads: number | null; pos: number | null;
  keyword: string | null; city: string | null; state_code: string | null;
  opens: Count; reads: Count; plays: Count; best_plays: Count; worst_plays: Count;
  first_open: DateValue | null; last_open: DateValue | null; last_play: DateValue | null;
  last_at: DateValue | null; last_device: string | null;
};
type RecordingRow = {
  prospect_id: string; pin_id: string | null; role: string; plays: Count;
  last_played: DateValue; last_device: string | null;
  seconds: number | null; duration: number | null; at: DateValue; id: bigint | string;
};
type EventRow = {
  id: bigint | string; pin_id: string | null; kind: ProspectTimelineEvent['kind']; detail: string | null;
  at: DateValue; device: string | null; seconds: number | null; duration: number | null;
};

async function recordingsFor(reader: Reader, userId: string, ids: string[]): Promise<Map<string, RecordingActivity[]>> {
  const out = new Map<string, RecordingActivity[]>();
  if (!ids.length) return out;
  const rows = await reader.$queryRaw<RecordingRow[]>(Prisma.sql`/* prospect-analytics:recordings */
    WITH owned_plays AS (
      SELECT e.*, CASE WHEN e.detail IN ('best', 'worst') THEN e.detail ELSE 'other' END AS role
      FROM prospect_events e JOIN prospects p ON p.id = e.prospect_id
      WHERE p.user_id = ${userId} AND p.id IN (${Prisma.join(ids)}) AND e.kind = 'play'
    ), ranked AS (
      SELECT *, count(*) OVER asset AS plays, max(at) OVER asset AS last_played,
        first_value(device) OVER (PARTITION BY prospect_id, pin_id, role ORDER BY at DESC, id DESC) AS last_device,
        row_number() OVER (PARTITION BY prospect_id, pin_id, role ORDER BY
          CASE WHEN seconds > 0 AND seconds <= 3600 THEN seconds END DESC NULLS LAST, at DESC, id DESC) AS position_row
      FROM owned_plays WINDOW asset AS (PARTITION BY prospect_id, pin_id, role)
    ) SELECT prospect_id, pin_id, role, plays, last_played, last_device, seconds, duration, at, id
      FROM ranked WHERE position_row = 1 ORDER BY prospect_id, role, pin_id NULLS LAST`);
  for (const row of rows) {
    const role = recordingRole(row.role);
    const progress = progressPair(row.pin_id, row.seconds, row.duration);
    const recording: RecordingActivity = {
      pinId: row.pin_id, role, which: recordingLabel(role), plays: count(row.plays),
      lastPlayed: iso(row.last_played)!, lastDevice: analyticsDevice(row.last_device), ...progress,
      progressAt: progress.watchedSeconds === null ? null : iso(row.at),
      progressEventId: progress.watchedSeconds === null ? null : String(row.id),
    };
    const list = out.get(row.prospect_id) ?? [];
    list.push(recording);
    out.set(row.prospect_id, list);
  }
  return out;
}

function eventView(row: EventRow): ProspectTimelineEvent {
  const role = row.kind === 'play' ? recordingRole(row.detail) : null;
  const progress = row.kind === 'play' ? progressPair(row.pin_id, row.seconds, row.duration) : { watchedSeconds: null, lengthSeconds: null };
  return {
    id: String(row.id), pinId: row.pin_id, kind: row.kind, role,
    which: role ? recordingLabel(role) : null, at: iso(row.at)!, device: analyticsDevice(row.device), ...progress,
  };
}

function prospectView(row: FactRow, recordings: RecordingActivity[]): OverviewProspect {
  const progress = recordings.filter((r) => r.watchedSeconds !== null).sort((a, b) => b.watchedSeconds! - a.watchedSeconds!)[0];
  return {
    id: row.id, name: row.name, status: row.status, scanId: row.scan_id,
    keyword: row.keyword ?? '', place: [row.city, row.state_code].filter(Boolean).join(', '),
    unlockedAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!,
    hasEmail: Boolean(row.email), email: row.email, phone: row.phone,
    localServicesAdPoints: row.lsa ?? 0, googleAdPoints: row.ads ?? 0, averagePosition: row.pos,
    opens: count(row.opens), reads: count(row.reads), plays: count(row.plays),
    bestPlays: count(row.best_plays), worstPlays: count(row.worst_plays),
    firstOpened: iso(row.first_open), lastOpened: iso(row.last_open), lastPlayed: iso(row.last_play),
    lastActivity: iso(row.last_at), lastDevice: analyticsDevice(row.last_device), recordings,
    watchedSeconds: progress?.watchedSeconds ?? null, recordingSeconds: progress?.lengthSeconds ?? null,
    readApproximate: true,
  };
}

/** Full aggregates and bounded detail reads share one database snapshot, without writing data. */
export async function readProspectOverview(userId: string, input?: ProspectOverviewInput): Promise<ProspectOverview> {
  const o = parseProspectOverviewOptions(input);
  return db.$transaction(async (tx): Promise<ProspectOverview> => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
    const [s] = await tx.$queryRaw<Summary[]>(Prisma.sql`/* prospect-analytics:summary */ ${factsCte(userId, o)}
      SELECT count(*) AS unlocked, count(*) FILTER (WHERE email IS NOT NULL) AS with_email,
        count(*) FILTER (WHERE status IN ${CONTACTED}) AS contacted,
        count(*) FILTER (WHERE opens > 0) AS opened, count(*) FILTER (WHERE reads > 0) AS read,
        count(*) FILTER (WHERE plays > 0) AS watched,
        count(*) FILTER (WHERE status IN ('replied', 'won')) AS replied,
        count(*) FILTER (WHERE status = 'won') AS won, count(*) FILTER (WHERE status = 'skip') AS skipped,
        COALESCE(sum(opens), 0) AS views, COALESCE(sum(plays), 0) AS plays,
        count(*) FILTER (WHERE (opens > 0 OR plays > 0) AND status IN ('unlocked', 'contacted')) AS hot,
        count(*) FILTER (WHERE status = 'unlocked') AS not_sent,
        count(*) FILTER (WHERE ${pipelineWhere(o)}) AS matched,
        COALESCE(sum(opens + reads + plays), 0) AS all_events,
        count(*) FILTER (WHERE status IN ${CONTACTED} AND opens > 0) AS contact_open_prospects,
        COALESCE(sum(opens) FILTER (WHERE status IN ${CONTACTED}), 0) AS contact_open_events,
        count(*) FILTER (WHERE status IN ${CONTACTED} AND reads > 0) AS contact_read_prospects,
        COALESCE(sum(reads) FILTER (WHERE status IN ${CONTACTED}), 0) AS contact_read_events,
        count(*) FILTER (WHERE status IN ${CONTACTED} AND best_plays > 0) AS contact_best_prospects,
        COALESCE(sum(best_plays) FILTER (WHERE status IN ${CONTACTED}), 0) AS contact_best_events,
        count(*) FILTER (WHERE status IN ${CONTACTED} AND worst_plays > 0) AS contact_worst_prospects,
        COALESCE(sum(worst_plays) FILTER (WHERE status IN ${CONTACTED}), 0) AS contact_worst_events,
        min(created_at) AS first_created FROM facts f`);
    if (!s) throw new Error('Prospect aggregate was unavailable.');
    const total = count(s.matched), pages = Math.max(1, Math.ceil(total / o.pageSize)), page = Math.min(o.page, pages);
    const createdFrom = o.from ?? (s.first_created ? new Date(s.first_created) : null);
    const unit: CreationSeries['unit'] = createdFrom && o.now.getTime() - createdFrom.getTime() > 90 * 86400000 ? 'month' : 'day';
    const [rows, engagedRows, buckets, recentRows, balances] = await Promise.all([
      tx.$queryRaw<FactRow[]>(Prisma.sql`/* prospect-analytics:pipeline */ ${factsCte(userId, o)}
        SELECT * FROM facts f WHERE ${pipelineWhere(o)}
        ORDER BY GREATEST(last_at, updated_at AT TIME ZONE 'UTC') DESC, id DESC
        LIMIT ${o.pageSize} OFFSET ${(page - 1) * o.pageSize}`),
      tx.$queryRaw<FactRow[]>(Prisma.sql`/* prospect-analytics:engaged */ ${factsCte(userId, o)}
        SELECT * FROM facts WHERE (opens > 0 OR plays > 0) AND status IN ('unlocked', 'contacted')
        ORDER BY last_at DESC NULLS LAST, id DESC LIMIT 5`),
      tx.$queryRaw<{ date: string; unlocked: Count; contacted: Count }[]>(Prisma.sql`/* prospect-analytics:creation */
        SELECT to_char(date_trunc(${unit}, (p.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/New_York'), 'YYYY-MM-DD') AS date,
          count(*) AS unlocked, count(*) FILTER (WHERE p.status IN ${CONTACTED}) AS contacted
        FROM prospects p WHERE ${cohortWhere(userId, o)} GROUP BY 1 ORDER BY 1`),
      tx.$queryRaw<(EventRow & { prospect_id: string; scan_id: string; name: string; phone: string | null; keyword: string | null; city: string | null; state_code: string | null })[]>(Prisma.sql`/* prospect-analytics:recent */
        SELECT e.id, e.prospect_id, e.pin_id, e.kind, e.detail, e.at, e.device, e.seconds, e.duration,
          p.scan_id, p.name, p.data->'site'->>'phone' AS phone, s.keyword, s.city, s."stateCode" AS state_code
        FROM prospect_events e JOIN prospects p ON p.id = e.prospect_id
        LEFT JOIN "GridScan" s ON s.id = p.scan_id AND s."userId" = ${userId}
        WHERE ${cohortWhere(userId, o)} AND e.kind IN ('open', 'read', 'play')
        ORDER BY e.at DESC, e.id DESC LIMIT 20`),
      tx.$queryRaw<{ remaining: number }[]>`/* prospect-analytics:balance */ SELECT remaining FROM prospect_balances WHERE user_id = ${userId}`,
    ]);
    const recordings = await recordingsFor(tx, userId, [...new Set([...rows, ...engagedRows].map((p) => p.id))]);
    const mapped = (row: FactRow) => prospectView(row, recordings.get(row.id) ?? []);
    const totals = {
      unlocked: count(s.unlocked), withEmail: count(s.with_email), contacted: count(s.contacted),
      opened: count(s.opened), read: count(s.read), watched: count(s.watched), replied: count(s.replied),
      won: count(s.won), skipped: count(s.skipped), views: count(s.views), plays: count(s.plays),
    };
    const creationRows: CreationBucket[] = buckets.map((b) => ({ date: b.date, unlocked: count(b.unlocked), contacted: count(b.contacted) }));
    return {
      totals, prospects: rows.map(mapped), held: balances[0]?.remaining ?? 0,
      recent: recentRows.map((row) => {
        const event = eventView(row);
        return { ...event, id: row.prospect_id, eventId: event.id, scanId: row.scan_id, name: row.name,
          phone: row.phone, keyword: row.keyword ?? '', place: [row.city, row.state_code].filter(Boolean).join(', '),
          recordingSeconds: event.lengthSeconds };
      }),
      recentTotal: count(s.all_events), recentTruncated: count(s.all_events) > recentRows.length,
      scope: { window: o.window, from: o.from?.toISOString() ?? null, to: o.now.toISOString(), generatedAt: o.now.toISOString(), timeZone: ANALYTICS_TIME_ZONE },
      pagination: { page, pageSize: o.pageSize, total, pages },
      filterCounts: { all: totals.unlocked, hot: count(s.hot), watched: totals.watched, not_sent: count(s.not_sent), contacted: totals.contacted, replied: totals.replied },
      creation: fillCreationBuckets(creationRows, createdFrom, o.now, unit),
      contactedEngagement: { contacted: totals.contacted, rows: [
        { kind: 'open', prospects: count(s.contact_open_prospects), events: count(s.contact_open_events) },
        { kind: 'read', prospects: count(s.contact_read_prospects), events: count(s.contact_read_events) },
        { kind: 'worst', prospects: count(s.contact_worst_prospects), events: count(s.contact_worst_events) },
        { kind: 'best', prospects: count(s.contact_best_prospects), events: count(s.contact_best_events) },
      ] },
      engaged: { total: count(s.hot), prospects: engagedRows.map(mapped) },
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
}

/** The owner is supplied by the verified prospect record, or by authenticated direct callers. */
export async function readProspectActivity(prospectId: string, userId: string): Promise<Activity> {
  return db.$transaction(async (tx): Promise<Activity> => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [counts, timelineRows, recordings] = await Promise.all([
      tx.$queryRaw<{ kind: string; n: Count; first: DateValue | null; last: DateValue | null }[]>(Prisma.sql`/* prospect-analytics:activity-counts */
        SELECT e.kind, count(*) AS n, min(e.at) AS first, max(e.at) AS last
        FROM prospect_events e JOIN prospects p ON p.id = e.prospect_id
        WHERE p.user_id = ${userId} AND p.id = ${prospectId} AND e.kind IN ('open', 'read', 'play') GROUP BY e.kind`),
      tx.$queryRaw<EventRow[]>(Prisma.sql`/* prospect-analytics:timeline */
        SELECT e.id, e.pin_id, e.kind, e.detail, e.at, e.device, e.seconds, e.duration
        FROM prospect_events e JOIN prospects p ON p.id = e.prospect_id
        WHERE p.user_id = ${userId} AND p.id = ${prospectId} AND e.kind IN ('open', 'read', 'play')
        ORDER BY e.at DESC, e.id DESC LIMIT 100`),
      recordingsFor(tx, userId, [prospectId]),
    ]);
    const of = (kind: string) => counts.find((row) => row.kind === kind);
    const recs = recordings.get(prospectId) ?? [];
    const timelineTotal = counts.reduce((n, row) => n + count(row.n), 0);
    return {
      opens: count(of('open')?.n), reads: count(of('read')?.n), plays: count(of('play')?.n),
      firstOpened: iso(of('open')?.first), lastOpened: iso(of('open')?.last), lastPlayed: iso(of('play')?.last),
      bestPlays: recs.filter((r) => r.role === 'best').reduce((n, r) => n + r.plays, 0),
      worstPlays: recs.filter((r) => r.role === 'worst').reduce((n, r) => n + r.plays, 0),
      lastActivity: iso(timelineRows[0]?.at), lastDevice: analyticsDevice(timelineRows[0]?.device),
      recordings: recs, timeline: timelineRows.map(eventView).reverse(), timelineTotal,
      timelineTruncated: timelineTotal > timelineRows.length, readApproximate: true,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10000 });
}
