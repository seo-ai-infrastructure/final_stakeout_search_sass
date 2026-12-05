import { ANALYTICS_TIME_ZONE, analyticsDay, type CreationSeries, type ProspectOverview, type RecordingActivity } from '@/lib/prospectAnalytics';

export type CreationGroup = { key: string; start: string; end: string; label: string; unlocked: number; contacted: number };
const dayFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: ANALYTICS_TIME_ZONE });
const yearDayFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: ANALYTICS_TIME_ZONE });
const activityFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: ANALYTICS_TIME_ZONE });
const numberFormatter = new Intl.NumberFormat('en-US');

export const countLabel = (value: number) => numberFormatter.format(value);
export const pluralLabel = (value: number, single: string, plural = `${single}s`) => `${countLabel(value)} ${value === 1 ? single : plural}`;
export const windowLabel = (value: ProspectOverview['scope']['window']) => value === 'all' ? 'All time' : `Last ${value} days`;

export function shortDate(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not recorded';
  return dayFormatter.format(new Date(value));
}
export function activityDate(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not recorded';
  return `${activityFormatter.format(new Date(value))} ET`;
}
export function dateRangeLabel(start: string, end: string): string {
  const a = new Date(`${start}T12:00:00Z`), b = new Date(`${end}T12:00:00Z`);
  if (start === end) return dayFormatter.format(a);
  if (start.slice(0, 4) !== end.slice(0, 4)) return `${yearDayFormatter.format(a)}–${yearDayFormatter.format(b)}`;
  return `${dayFormatter.format(a)}–${start.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(8)) : dayFormatter.format(b)}`;
}

/** Combine complete server buckets for a compact chart; never infer a contact timestamp. */
export function compactCreationSeries(series: CreationSeries, scope: ProspectOverview['scope'], limit = 5): CreationGroup[] {
  if (!series.buckets.length) return [];
  const size = Math.max(1, Math.ceil(series.buckets.length / Math.max(1, limit)));
  const from = scope.from ? analyticsDay(new Date(scope.from)) : null;
  const to = analyticsDay(new Date(scope.to));
  const groups: CreationGroup[] = [];
  for (let end = series.buckets.length; end > 0; end -= size) {
    const rows = series.buckets.slice(Math.max(0, end - size), end);
    const first = rows[0].date;
    const last = rows[rows.length - 1].date;
    const monthEnd = new Date(`${last}T12:00:00Z`);
    if (series.unit === 'month') { monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1); monthEnd.setUTCDate(0); }
    const start = from && from > first ? from : first;
    const candidateEnd = series.unit === 'month' ? monthEnd.toISOString().slice(0, 10) : last;
    const finish = candidateEnd > to ? to : candidateEnd;
    const label = dateRangeLabel(start, finish) + (start.slice(0, 4) === finish.slice(0, 4) && start.slice(0, 4) !== to.slice(0, 4) ? `, ${start.slice(0, 4)}` : '');
    groups.unshift({ key: `${start}/${finish}`, start, end: finish, label, unlocked: rows.reduce((sum, row) => sum + row.unlocked, 0), contacted: rows.reduce((sum, row) => sum + row.contacted, 0) });
  }
  return groups;
}

export function positionLabel(recording: RecordingActivity | undefined): string {
  const position = recording?.watchedSeconds;
  const duration = recording?.lengthSeconds;
  if (position == null || !Number.isFinite(position) || position < 0) return 'Not recorded';
  if (duration == null || !Number.isFinite(duration) || duration <= 0) return `${formatSeconds(position)} · length unknown`;
  if (position > duration) return 'Not recorded';
  return `${formatSeconds(position)} / ${formatSeconds(duration)}`;
}
function formatSeconds(value: number): string {
  const seconds = Math.round(value);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A role can refer to more than one historical pin; never merge their progress maxima. */
export function rolePositionLabel(recordings: RecordingActivity[], role: 'best' | 'worst'): string {
  const sameRole = recordings.filter((recording) => recording.role === role);
  return sameRole.length > 1 ? `${sameRole.length} recordings · review details` : positionLabel(sameRole[0]);
}
