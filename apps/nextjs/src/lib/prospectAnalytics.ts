import type { PipelineFilter } from './prospectCore';

/** Browser-safe analytics contracts. Counts identify saved prospect records, never people. */
export type AnalyticsWindow = 'all' | '30' | '7';
export type AnalyticsDevice = 'phone' | 'desktop' | null;
export type RecordingRole = 'best' | 'worst' | 'other';
export type RecordingActivity = {
  pinId: string | null;
  role: RecordingRole;
  which: string;
  plays: number;
  lastPlayed: string;
  lastDevice: AnalyticsDevice;
  /** Furthest position and duration from ONE event for this pin, not independent maxima. */
  watchedSeconds: number | null;
  lengthSeconds: number | null;
  progressAt: string | null;
  progressEventId: string | null;
};
export type ProspectTimelineEvent = {
  id: string;
  pinId: string | null;
  kind: 'open' | 'read' | 'play';
  role: RecordingRole | null;
  which: string | null;
  at: string;
  device: AnalyticsDevice;
  watchedSeconds: number | null;
  lengthSeconds: number | null;
};
export type Activity = {
  opens: number;
  firstOpened: string | null;
  lastOpened: string | null;
  reads: number;
  plays: number;
  bestPlays: number;
  worstPlays: number;
  lastPlayed: string | null;
  lastActivity: string | null;
  lastDevice: AnalyticsDevice;
  recordings: RecordingActivity[];
  /** Latest 100 recorded events, returned oldest first; totals cover all recorded activity. */
  timeline: ProspectTimelineEvent[];
  timelineTotal: number;
  timelineTruncated: boolean;
  /** Historical reads used a lazy bottom marker, which is an approximate signal. */
  readApproximate: true;
};
export type OverviewProspect = {
  id: string; name: string; status: string; scanId: string; keyword: string; place: string;
  unlockedAt: string; updatedAt: string; hasEmail: boolean; email: string | null; phone: string | null;
  localServicesAdPoints: number; googleAdPoints: number; averagePosition: number | null;
  opens: number; reads: number; plays: number; bestPlays: number; worstPlays: number;
  firstOpened: string | null; lastOpened: string | null; lastPlayed: string | null;
  lastActivity: string | null; lastDevice: AnalyticsDevice; recordings: RecordingActivity[];
  /** Legacy summary pair, now chosen from one recording event. Prefer recordings in new UI. */
  watchedSeconds: number | null; recordingSeconds: number | null;
  readApproximate: true;
};
export type ProspectTotals = {
  unlocked: number; withEmail: number; contacted: number; opened: number; read: number;
  watched: number; replied: number; won: number; skipped: number; views: number; plays: number;
};
export type CreationBucket = { date: string; unlocked: number; contacted: number };
export type CreationSeries = { unit: 'day' | 'month'; buckets: CreationBucket[] };
export type ContactedEngagementKind = 'open' | 'read' | 'worst' | 'best';
export type RecentProspectActivity = Omit<ProspectTimelineEvent, 'id'> & {
  /** Legacy id identifies the prospect; eventId identifies the recorded event. */
  id: string; eventId: string; scanId: string; keyword: string; place: string;
  phone: string | null; name: string; recordingSeconds: number | null;
};
export type ProspectOverview = {
  totals: ProspectTotals;
  prospects: OverviewProspect[];
  held: number;
  recent: RecentProspectActivity[];
  recentTotal: number;
  recentTruncated: boolean;
  scope: { window: AnalyticsWindow; from: string | null; to: string; timeZone: 'America/New_York'; generatedAt: string };
  pagination: { page: number; pageSize: number; total: number; pages: number };
  filterCounts: Record<PipelineFilter, number>;
  creation: CreationSeries;
  contactedEngagement: { contacted: number; rows: { kind: ContactedEngagementKind; prospects: number; events: number }[] };
  engaged: { total: number; prospects: OverviewProspect[] };
};
export type ProspectOverviewInput = {
  window?: unknown; filter?: unknown; query?: unknown; page?: unknown; pageSize?: unknown;
};

export const ANALYTICS_TIME_ZONE = 'America/New_York' as const;
export const recordingRole = (value: unknown): RecordingRole => value === 'best' || value === 'worst' ? value : 'other';
export const recordingLabel = (role: RecordingRole): string => role === 'best' ? 'strongest spot' : role === 'worst' ? 'weakest spot' : 'a recording';
export const analyticsDevice = (value: unknown): AnalyticsDevice => value === 'phone' || value === 'desktop' ? value : null;

/** Keep missing or inconsistent progress unknown; never combine different event rows. */
export function progressPair(pinId: string | null, seconds: number | null, duration: number | null) {
  if (!pinId) return { watchedSeconds: null, lengthSeconds: null };
  const watchedSeconds = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 && seconds <= 3600 ? seconds : null;
  const lengthSeconds = typeof duration === 'number' && Number.isFinite(duration) && duration > 0 && duration < 3600 && (watchedSeconds === null || duration >= watchedSeconds) ? duration : null;
  return { watchedSeconds, lengthSeconds };
}

const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ANALYTICS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
export function analyticsDay(date: Date): string {
  const parts = Object.fromEntries(dateFormat.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Fill empty calendar periods without dropping older records or deriving outreach dates. */
export function fillCreationBuckets(rows: CreationBucket[], from: Date | null, to: Date, unit: CreationSeries['unit']): CreationSeries {
  if (!from) return { unit, buckets: [] };
  const first = analyticsDay(from), last = analyticsDay(to);
  const start = unit === 'month' ? first.slice(0, 7) + '-01' : first;
  const end = unit === 'month' ? last.slice(0, 7) + '-01' : last;
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const buckets: CreationBucket[] = [];
  for (let key = start; key <= end;) {
    buckets.push(byDate.get(key) ?? { date: key, unlocked: 0, contacted: 0 });
    const next = new Date(key + 'T12:00:00Z');
    if (unit === 'month') next.setUTCMonth(next.getUTCMonth() + 1);
    else next.setUTCDate(next.getUTCDate() + 1);
    key = next.toISOString().slice(0, 10);
  }
  return { unit, buckets };
}
