import { InputError } from './grid';
import type { OfficeEvidence } from './officeAnalysis';
import { officeSpecialistLabel } from './officeSpecialistTypes';
import { gscRequest, pageRegex, type Range } from './googleExplore';
import type { OfficeSpecialistFinding, OfficeSpecialistMetric, OfficeSpecialistReport, OfficeSpecialistSource, OfficeSpecialistTable } from './officeSpecialistTypes';

/** A report is a frozen read of chosen sources. It never forecasts, launches scans, or sends messages. */
export const OFFICE_REPORTING_SNAPSHOT_VERSION = 1 as const;
export const OFFICE_REPORTING_MAX_DAYS = 92;
const DAY = 86_400_000;
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const round = (value: number) => Math.round(value * 100) / 100;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const validDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && day(Date.parse(value + 'T00:00:00Z')) === value;
const validTime = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value));
const short = (value: unknown, max = 500): value is string => typeof value === 'string' && value.length <= max;

export type OfficeReportingPeriod = { from: string; to: string; previousFrom: string; previousTo: string; days: number };
export type OfficeReportingSnapshot = {
  schemaVersion: 1;
  specialist: 'reporting';
  userId: string;
  capturedAt: string;
  subject: string;
  scanId: string | null;
  profileId: string | null;
  locationId: string | null;
  placeId: string | null;
  website: string | null;
  period: OfficeReportingPeriod;
  sources: OfficeSpecialistSource[];
  metrics: OfficeSpecialistMetric[];
  tables: OfficeSpecialistTable[];
  limitations: string[];
};

export function officeReportingPeriod(input: { from?: unknown; to?: unknown }, now = new Date()): OfficeReportingPeriod {
  if (!validDay(input.from) || !validDay(input.to)) throw new InputError('Choose valid start and end dates as YYYY-MM-DD.');
  const from = Date.parse(input.from + 'T00:00:00Z'), to = Date.parse(input.to + 'T00:00:00Z');
  const days = (to - from) / DAY + 1;
  if (days < 1) throw new InputError('The report end date must follow its start date.');
  if (days > OFFICE_REPORTING_MAX_DAYS) throw new InputError(`Choose a reporting period of ${OFFICE_REPORTING_MAX_DAYS} days or fewer.`);
  if (input.to > day(now.getTime())) throw new InputError('The report end date cannot be in the future.');
  if (from - days * DAY < Date.parse(day(now.getTime()) + 'T00:00:00Z') - 480 * DAY)
    throw new InputError('Choose a more recent period so both date ranges fit within the connected sources’ reporting history.');
  return { from: input.from, to: input.to, previousFrom: day(from - days * DAY), previousTo: day(from - DAY), days };
}

export function defaultOfficeReportingPeriod(now = new Date()): OfficeReportingPeriod {
  const end = Date.parse(day(now.getTime()) + 'T00:00:00Z') - 3 * DAY;
  return officeReportingPeriod({ from: day(end - 27 * DAY), to: day(end) }, now);
}

/** Null, never infinity or a fabricated 100%, when the earlier value is zero or absent. */
export function officeReportingChange(value: number | null, previous: number | null) {
  if (!finite(value) || !finite(previous)) return { absolute: null, percent: null };
  return { absolute: round(value - previous), percent: previous > 0 ? round((value - previous) / previous * 100) : null };
}

/** A page-scoped report must retain its page restriction even in its page breakdown. */
export function officeReportingGscRequest(range: Range, page: string | null, dimension: 'query' | 'page' | null) {
  return { ...gscRequest(range, {}, dimension, 250),
    ...(page ? { dimensionFilterGroups: [{ groupType: 'and', filters: [{ dimension: 'page', operator: 'includingRegex', expression: pageRegex(page) }] }] } : {}) };
}

/** A multi-host Analytics property must not mix another website's identically named landing page. */
export function officeReportingGaScope(request: { dimensionFilter?: unknown; [key: string]: unknown }, page: string | null) {
  if (!page) return request;
  const host = new URL(page).hostname.toLowerCase().replace(/^www\./, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hostname = { filter: { fieldName: 'hostName', stringFilter: { matchType: 'FULL_REGEXP', value: '^(www\\.)?' + host + '$', caseSensitive: false } } };
  // Hostnames are case-insensitive, but /Contact and /contact can be different pages.
  const exactPathCase = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(exactPathCase);
    if (!record(value)) return value;
    if (value.fieldName === 'landingPage' && record(value.stringFilter))
      return { ...value, stringFilter: { ...value.stringFilter, caseSensitive: true } };
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, exactPathCase(child)]));
  };
  return { ...request, dimensionFilter: { andGroup: { expressions: [...(request.dimensionFilter ? [exactPathCase(request.dimensionFilter)] : []), hostname] } } };
}

type GbpKey = 'calls' | 'websiteClicks' | 'directions' | 'views';
const GBP_FIELDS: { key: GbpKey; label: string; names: string[] }[] = [
  { key: 'calls', label: 'GBP call interactions', names: ['call_clicks'] },
  { key: 'websiteClicks', label: 'GBP website clicks', names: ['website_clicks'] },
  { key: 'directions', label: 'GBP direction requests', names: ['business_direction_requests', 'direction_requests'] },
  { key: 'views', label: 'GBP Search and Maps views', names: ['views'] },
];
const GBP_VIEWS = ['business_impressions_desktop_search', 'business_impressions_desktop_maps', 'business_impressions_mobile_search', 'business_impressions_mobile_maps'];

/** Preserve observed zeros, metric-level missing days, and unique dates instead of zero-filling a drop. */
export function summarizeOfficeGbpDays(records: unknown[], period: OfficeReportingPeriod) {
  const dates = new Map<string, Partial<Record<GbpKey, number>>>();
  const read = (row: Record<string, unknown>, names: string[]) => {
    for (const container of [row, row.platform_stats, row.stats]) if (record(container)) for (const name of names) {
      const value = container[name]; if (finite(value) && value >= 0) return value;
    }
    return null;
  };
  for (const row of records) {
    if (!record(row) || !validDay(row.date) || row.date < period.previousFrom || row.date > period.to) continue;
    const values = dates.get(row.date) ?? {};
    for (const metric of GBP_FIELDS) {
      let value = read(row, metric.names);
      if (metric.key === 'views' && value === null) {
        const parts = GBP_VIEWS.map(name => read(row, [name]));
        if (parts.every(finite)) value = parts.reduce((sum, next) => sum + next, 0);
      }
      if (value !== null) values[metric.key] = value;
    }
    dates.set(row.date, values);
  }
  const coverage: Record<string, { current: number; previous: number; expected: number }> = {};
  const metrics = GBP_FIELDS.map(metric => {
    const current = [...dates].filter(([date, row]) => date >= period.from && date <= period.to && finite(row[metric.key]));
    const previous = [...dates].filter(([date, row]) => date >= period.previousFrom && date <= period.previousTo && finite(row[metric.key]));
    const complete = current.length === period.days && previous.length === period.days;
    coverage[metric.key] = { current: current.length, previous: previous.length, expected: period.days };
    return {
      id: 'gbp.' + metric.key, label: metric.label, unit: 'count' as const,
      value: current.length ? round(current.reduce((sum, [, row]) => sum + row[metric.key]!, 0)) : null,
      previous: complete ? round(previous.reduce((sum, [, row]) => sum + row[metric.key]!, 0)) : null,
      sourceIds: ['gbp'],
      note: `${current.length}/${period.days} current dates and ${previous.length}/${period.days} previous dates contain this metric. ${complete ? 'Both periods have complete daily coverage.' : 'The prior-period comparison is withheld until both periods have complete daily coverage.'}`
        + (metric.key === 'calls' ? ' Call interactions are not confirmed answered calls or qualified leads.' : ''),
    };
  });
  const rows = [...dates].filter(([date]) => date >= period.from).sort(([a], [b]) => a.localeCompare(b)).map(([date, row]) => ({
    date, calls: row.calls ?? null, websiteClicks: row.websiteClicks ?? null, directions: row.directions ?? null, views: row.views ?? null,
  }));
  return { metrics, coverage, rows, complete: metrics.every(metric => metric.value !== null && metric.previous !== null), hasData: metrics.some(metric => metric.value !== null) };
}

export function validateOfficeReportingSnapshot(value: unknown): value is OfficeReportingSnapshot {
  try {
    if (!record(value) || value.schemaVersion !== 1 || value.specialist !== 'reporting' || !short(value.userId, 100) || !value.userId
      || !short(value.subject, 500) || !value.subject || !validTime(value.capturedAt) || !record(value.period)) return false;
    const period = officeReportingPeriod(value.period, new Date(value.capturedAt));
    if (period.days !== value.period.days || period.previousFrom !== value.period.previousFrom || period.previousTo !== value.period.previousTo) return false;
    if (!(short(value.scanId, 100) && value.scanId) && !(short(value.profileId, 100) && value.profileId && short(value.locationId, 200) && value.locationId)) return false;
    for (const key of ['scanId', 'profileId', 'locationId', 'placeId', 'website']) if (value[key] !== null && !short(value[key], key === 'website' ? 2048 : 200)) return false;
    if (!Array.isArray(value.sources) || value.sources.length > 12 || !value.sources.length) return false;
    const ids = new Set<string>();
    for (const source of value.sources) {
      if (!record(source) || !short(source.id, 80) || !source.id || ids.has(source.id) || !short(source.label, 200)
        || !['gbp', 'reviews', 'posts', 'changes', 'gsc', 'ga4', 'scans', 'listing'].includes(String(source.kind))
        || !['available', 'partial', 'not_connected', 'not_selected', 'unavailable'].includes(String(source.status))
        || !validTime(source.capturedAt) || !short(source.note, 4000) || (source.scope !== undefined && !short(source.scope, 2048))
        || (source.href !== undefined && !safeOfficeReportingHref(source.href))) return false;
      ids.add(source.id);
    }
    const refs = (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 12 && v.every(id => typeof id === 'string' && ids.has(id));
    if (!Array.isArray(value.metrics) || value.metrics.length > 100 || !Array.isArray(value.tables) || value.tables.length > 24) return false;
    const metricIds = new Set<string>();
    for (const metric of value.metrics) {
      if (!record(metric) || !short(metric.id, 100) || metricIds.has(metric.id) || !short(metric.label, 240) || !short(metric.note, 4000)
        || !['count', 'percent', 'position', 'number'].includes(String(metric.unit)) || !refs(metric.sourceIds)) return false;
      metricIds.add(metric.id);
      for (const key of ['value', 'previous']) if (metric[key] !== null && (!finite(metric[key]) || metric[key] < 0 || (metric.unit === 'percent' && metric[key] > 100))) return false;
    }
    for (const table of value.tables) {
      if (!record(table) || !short(table.id, 100) || !short(table.title, 240) || (table.note !== undefined && !short(table.note, 4000))
        || !Array.isArray(table.columns) || table.columns.length > 15 || !Array.isArray(table.rows) || table.rows.length > 100 || !refs(table.sourceIds)) return false;
      if (!table.columns.every(col => record(col) && short(col.key, 100) && short(col.label, 240))) return false;
      if (!table.rows.every(row => record(row) && Object.keys(row).length <= 20 && Object.values(row).every(cell => cell === null || finite(cell) || short(cell, 4000)))) return false;
    }
    return Array.isArray(value.limitations) && value.limitations.length <= 50 && value.limitations.every(note => short(note, 4000)) && JSON.stringify(value).length <= 750_000;
  } catch { return false; }
}

const number = (value: number | null, unit: OfficeSpecialistMetric['unit'] = 'count') => value === null ? 'Not available' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value) + (unit === 'percent' ? '%' : '');
function changeText(metric: OfficeSpecialistMetric): string {
  const delta = officeReportingChange(metric.value, metric.previous);
  if (delta.absolute === null) return 'No comparable prior value';
  if (delta.absolute === 0) return 'Unchanged';
  const signed = (delta.absolute > 0 ? '+' : '') + number(delta.absolute);
  if (metric.unit === 'percent') return signed + ' percentage points';
  if (metric.unit === 'position') return signed + ' positions (lower is better)';
  return signed + (delta.percent === null ? '; zero baseline' : ` (${delta.percent > 0 ? '+' : ''}${delta.percent}%)`);
}

export function officeReportingSourceHasReadings(snapshot: Pick<OfficeReportingSnapshot, 'metrics'>, source: Pick<OfficeSpecialistSource, 'id' | 'status'>): boolean {
  return (source.status === 'available' || source.status === 'partial')
    && snapshot.metrics.some(metric => metric.sourceIds.includes(source.id) && finite(metric.value));
}

export function buildOfficeReportingReport(snapshot: OfficeReportingSnapshot): OfficeSpecialistReport {
  if (!validateOfficeReportingSnapshot(snapshot)) throw new Error('The reporting snapshot is invalid or incomplete.');
  const frozen = JSON.parse(JSON.stringify(snapshot)) as OfficeReportingSnapshot;
  const findings: OfficeSpecialistFinding[] = [];
  const actions: Record<string, { title: string; step: string }> = {
    'gbp.calls': { title: 'Listing call interactions', step: 'Review the listing’s call path, business hours, and recent listing changes alongside the saved GBP figures.' },
    'gbp.websiteClicks': { title: 'Listing website activity', step: 'Inspect the listing’s website link and the matching landing page before choosing a change.' },
    'gsc.clicks': { title: 'Organic search traffic', step: 'Inspect the searches and pages in this report to see which recorded changes explain the aggregate movement.' },
    'ga4.sessions': { title: 'Analytics sessions', step: 'Compare the recorded channels and landing pages; check campaign or measurement changes before assigning a cause.' },
    'ga4.keyEvents': { title: 'Recorded key events', step: 'Review the event names and tracking configuration, then inspect the relevant landing-page conversion path.' },
  };
  const changes = frozen.metrics.filter(m => actions[m.id] && m.value !== null && m.previous !== null && m.value !== m.previous)
    .sort((a, b) => Number(b.value! < b.previous!) - Number(a.value! < a.previous!) || Math.abs(officeReportingChange(b.value, b.previous).percent ?? 0) - Math.abs(officeReportingChange(a.value, a.previous).percent ?? 0));
  for (const metric of changes.slice(0, 5)) findings.push({ id: 'change-' + metric.id, title: actions[metric.id].title,
    text: `${metric.label}: ${number(metric.value, metric.unit)} in the current period, compared with ${number(metric.previous, metric.unit)} previously. ${changeText(metric)}. This is an observed difference, not evidence of its cause.`,
    priority: metric.value! < metric.previous! ? 'high' : 'info', nextStep: actions[metric.id].step, sourceIds: metric.sourceIds });
  const scanTable = frozen.tables.find(t => t.id === 'scan-comparisons');
  const declining = scanTable?.rows.filter(row => finite(row.change) && row.change < 0) ?? [];
  if (declining.length) findings.push({ id: 'scan-declines', title: 'Comparable visibility losses', priority: 'high',
    text: `${declining.length} comparable scan series show lower local top-3 presence on matched eligible points.`,
    nextStep: 'Open the current and prior scan receipts in the source ledger, then review the competing results at the changed points.', sourceIds: ['scans'] });
  const gaps = frozen.sources.filter(source => source.status !== 'available');
  if (gaps.length) findings.push({ id: 'source-coverage', title: 'Complete the measurement picture', priority: gaps.some(s => s.status === 'unavailable') ? 'medium' : 'info',
    text: gaps.map(s => `${s.label}: ${s.status.replace(/_/g, ' ')}.`).join(' '),
    nextStep: 'Review the source ledger. Connect or select missing sources, and resolve unavailable reads before comparing a complete client scorecard.', sourceIds: gaps.map(s => s.id) });
  const unanswered = frozen.metrics.find(m => m.id === 'reviews.unanswered');
  if (unanswered?.value) findings.push({ id: 'unanswered-reviews', title: 'Review replies awaiting attention', priority: 'medium',
    text: `${number(unanswered.value)} reviews collected for this period have no recorded reply.`, nextStep: 'Open the GBP Specialist to prepare replies for human review.', sourceIds: ['reviews'] });
  if (!findings.length) findings.push({ id: 'baseline', title: 'Use this report as the saved baseline', priority: 'info',
    text: 'The available source readings show no comparable change in the headline metrics, or do not yet have a complete previous period.',
    nextStep: 'Review the scorecard and supporting tables, then use the same source selections and period length in the next report.', sourceIds: frozen.sources.map(s => s.id) });
  const available = frozen.sources.filter(source => officeReportingSourceHasReadings(frozen, source)).length;
  const headline = ['gbp.calls', 'gsc.clicks', 'ga4.sessions'].map(id => frozen.metrics.find(m => m.id === id)).filter((m): m is OfficeSpecialistMetric => Boolean(m && m.value !== null));
  const summary = `${frozen.subject}: ${frozen.period.from} through ${frozen.period.to}, compared with ${frozen.period.previousFrom} through ${frozen.period.previousTo}. `
    + `${available} of ${frozen.sources.length} source sections returned usable data. `
    + headline.map(m => `${m.label}: ${number(m.value, m.unit)}${m.previous !== null ? ' (' + changeText(m) + ')' : ''}.`).join(' ');
  return { schemaVersion: 1, specialist: 'reporting', title: 'Client performance report', subject: frozen.subject, generatedAt: frozen.capturedAt,
    summary: summary.trim(), period: frozen.period, metrics: frozen.metrics, findings, tables: frozen.tables, drafts: [], sources: frozen.sources,
    limitations: [...new Set([...frozen.limitations, 'GBP interactions, Search Console clicks, Analytics sessions, and key events are separate measurements and must not be added together as leads.',
      'Changes between periods or scan snapshots are observations, not causal attribution or predictions.'])], hasGaps: gaps.length > 0 };
}

export function safeOfficeReportingHref(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 4000 || /[\u0000-\u001f\\]/.test(value)) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
}
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const md = (value: unknown) => String(value ?? '').replace(/\\/g, '\\\\').replace(/[\r\n]+/g, ' ').replace(/[`*_{}\[\]()#!|]/g, c => '\\' + c).replace(/[<>]/g, c => c === '<' ? '&lt;' : '&gt;');

const exportedHref = (value: unknown): string | null => safeOfficeReportingHref(value)
  ? (value.startsWith('/') ? 'https://www.stakeoutsearch.com' + value : value) : null;
const markdownLink = (label: string, value: unknown): string | null => {
  const href = exportedHref(value);
  return href ? `[${md(label)}](${href.replace(/[()[\]<>\s]/g, character => character === '(' ? '%28' : character === ')' ? '%29' : encodeURIComponent(character))})` : null;
};
const exportBoolean = (value: boolean | null): string => value === null ? 'Unknown' : value ? 'Yes' : 'No';
function receiptScope(report: OfficeSpecialistReport, receipt: OfficeEvidence): string {
  const current = report.sources.find(source => source.id === 'scan-current');
  const baseline = report.sources.find(source => source.id === 'scan-baseline');
  return current?.href === receipt.reportUrl ? 'Current' : baseline?.href === receipt.reportUrl ? 'Baseline' : 'Saved';
}
function receiptReadings(receipt: OfficeEvidence): [string, string | number | null][] {
  return [
    ['Point ID', receipt.pinId], ['Scan ID', receipt.scanId], ['Frozen evidence ID', receipt.id],
    ['Grid row / column', `${receipt.row} / ${receipt.column}`], ['Latitude', receipt.lat], ['Longitude', receipt.lng],
    ['Capture status', receipt.status], ['Verified capture time', receipt.capturedAt], ['Capture-time source', receipt.captureTimeSource],
    ['Local rank', receipt.rank], ['Local rank state', receipt.localRankState], ['Explicit result format', receipt.resultFormat ?? 'Unknown'],
    ['Explicit OneBox ownership', receipt.oneBox ?? 'Unknown / not an identified single-business panel'], ['AI evidence state', receipt.aiState],
    ['AI Overview appeared', exportBoolean(receipt.aiOverview)], ['Business named', exportBoolean(receipt.named)],
    ['Business featured', exportBoolean(receipt.featured)], ['Google listing cited', exportBoolean(receipt.listingCited)],
    ['Verified website cited', exportBoolean(receipt.websiteCited)], ['Possible website match', receipt.possibleWebsiteCitation ? 'Unverified; excluded from verified citations' : 'None recorded'],
    ['Recording available in frozen manifest', receipt.hasRecording ? 'Yes' : 'No'], ['Raw evidence available in frozen manifest', receipt.hasRawEvidence ? 'Yes' : 'No'],
    ['Raw-evidence SHA-256', receipt.fingerprint], ['Recording SHA-256', receipt.recordingFingerprint],
  ];
}

/** A complete offline report. Only public receipt projections are exported; capture locators stay private. */
export function officeSpecialistReportHtml(report: OfficeSpecialistReport): string {
  const link = (label: string, href: unknown) => {
    const safe = exportedHref(href);
    return safe ? `<a href="${escape(safe)}" rel="noreferrer noopener">${escape(label)}</a>` : '';
  };
  const table = (columns: string[], rows: unknown[][]) => `<table><thead><tr>${columns.map(column => `<th>${escape(column)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${escape(cell === null ? 'Not available' : cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const citations = (sourceIds: string[]) => `<p class="muted">Sources: ${escape(sourceIds.join(', '))}</p>`;
  const receiptAnchors = new Map((report.evidence ?? []).map((receipt, index) => [receipt.id, 'receipt-' + index]));
  const evidenceCitations = (ids?: string[]) => ids?.length ? `<p class="muted">Frozen pin receipts: ${ids.map(id => receiptAnchors.has(id)
    ? `<a href="#${receiptAnchors.get(id)}">${escape(id)}</a>` : escape(id)).join(', ')}</p>` : '';
  const style = 'body{font:15px/1.6 system-ui,sans-serif;color:#202522;background:#fff;margin:0}main{max-width:1060px;margin:44px auto;padding:0 28px}header{border-top:5px solid #de2529;padding-top:22px}h1{font-size:36px;line-height:1.15;margin:8px 0}h2{margin-top:36px}h3{margin-bottom:6px}p{margin:8px 0;overflow-wrap:anywhere}.muted,small{color:#58625d}table{border-collapse:collapse;width:100%;margin:14px 0;font-size:13px}th,td{text-align:left;vertical-align:top;border-bottom:1px solid #dfe4df;padding:10px;overflow-wrap:anywhere}th{background:#f4f5f1}article{border-left:3px solid #de2529;padding:4px 18px;margin:18px 0}a{color:#a5191c;overflow-wrap:anywhere}section{break-inside:auto}tr{break-inside:avoid}.draft{white-space:pre-wrap}@page{margin:18mm}@media print{main{margin:0;padding:0;max-width:none}body{font-size:11px}h1{font-size:25px}table{font-size:10px}a{color:inherit}}';
  const sections = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(report.subject)} — ${escape(report.title)}</title><style>${style}</style></head><body><main>`,
    `<header><p class="muted">STAKEOUT OFFICE · ${escape(officeSpecialistLabel(report.specialist).toUpperCase())}</p><h1>${escape(report.subject)}</h1><h2>${escape(report.title)}</h2><p>${escape(report.summary)}</p><small>Saved ${escape(report.generatedAt)}${report.period ? ` · Current: ${escape(report.period.from)}–${escape(report.period.to)} · Previous: ${escape(report.period.previousFrom)}–${escape(report.period.previousTo)}` : ''}</small></header>`,
    `<section><h2>Performance scorecard</h2>${table(['Metric', 'Current', 'Previous', 'Change', 'Coverage and meaning', 'Sources'], report.metrics.map(metric => [metric.label, number(metric.value, metric.unit), number(metric.previous, metric.unit), changeText(metric), metric.note, metric.sourceIds.join(', ')]))}</section>`,
    `<section><h2>Findings and next steps</h2>${report.findings.map(finding => `<article><h3>${escape(finding.title)}</h3><p>${escape(finding.text)}</p>${finding.nextStep ? `<p><strong>Next step:</strong> ${escape(finding.nextStep)}</p>` : ''}${citations(finding.sourceIds)}${evidenceCitations(finding.evidenceIds)}</article>`).join('')}</section>`,
    ...report.tables.map(item => `<section><h2>${escape(item.title)}</h2>${item.note ? `<p class="muted">${escape(item.note)}</p>` : ''}${table(item.columns.map(column => column.label), item.rows.map(row => item.columns.map(column => row[column.key] ?? null)))}${citations(item.sourceIds)}</section>`),
  ];
  if (report.drafts.length) sections.push(`<section><h2>Drafts for review</h2>${report.drafts.map(draft => `<article><h3>${escape(draft.title)}</h3><p class="draft">${escape(draft.text)}</p><p class="muted">${escape(draft.note)}</p>${citations(draft.sourceIds)}</article>`).join('')}</section>`);
  sections.push(`<section><h2>Source ledger</h2>${report.sources.map(source => `<article><h3>${escape(source.label)} · ${escape(source.status.replace(/_/g, ' '))}</h3><p class="muted">Source ID: ${escape(source.id)}</p><p>${escape(source.note)}</p>${source.scope ? `<p class="muted">Scope: ${escape(source.scope)}</p>` : ''}<small>Collected ${escape(source.capturedAt)} · ${link('Open source', source.href)}</small></article>`).join('')}</section>`);
  if (report.evidence?.length) {
    sections.push(`<section><h2>Frozen pin receipts</h2><p>${report.evidence.length} public frozen observations are included in full. Current and baseline scans retain their own scan IDs and evidence IDs. Original scan links open the current protected scan record; they do not replace these saved values. Artifact locators are excluded.</p>`);
    for (const [index, receipt] of report.evidence.entries()) sections.push(`<article id="receipt-${index}"><h3>${escape(receiptScope(report, receipt))} · ${escape(receipt.label)}${receipt.city ? ' · ' + escape(receipt.city) : ''}</h3>${table(['Reading', 'Frozen value'], receiptReadings(receipt))}${receipt.aiExcerpt ? `<h4>Saved AI answer excerpt</h4><p class="draft">${escape(receipt.aiExcerpt)}</p>` : ''}<p><strong>Recorded cited sites:</strong> ${escape(receipt.citedSites.length ? receipt.citedSites.join(', ') : 'None recorded')}</p><p><strong>Recorded top results:</strong> ${escape(receipt.topResults.length ? receipt.topResults.join(', ') : 'None recorded')}</p>${link('Open original scan', receipt.reportUrl)}</article>`);
    sections.push('</section>');
  }
  sections.push(`<section><h2>Coverage and limitations</h2><ul>${report.limitations.map(note => `<li>${escape(note)}</li>`).join('')}</ul></section></main></body></html>`);
  return sections.join('');
}

export function officeSpecialistReportMarkdown(report: OfficeSpecialistReport): string {
  const rows = [`# ${md(report.subject)}`, '', `## ${md(report.title)}`, '', `Specialist: ${md(officeSpecialistLabel(report.specialist))}`, '', md(report.summary), '', `Saved: ${md(report.generatedAt)}`,
    ...(report.period ? ['', `Current period: ${md(report.period.from)} through ${md(report.period.to)}. Previous period: ${md(report.period.previousFrom)} through ${md(report.period.previousTo)}.`] : []),
    '', '## Performance scorecard', '', '| Metric | Current | Previous | Change | Coverage and meaning | Sources |', '| --- | ---: | ---: | --- | --- | --- |'];
  for (const metric of report.metrics) rows.push(`| ${md(metric.label)} | ${number(metric.value, metric.unit)} | ${number(metric.previous, metric.unit)} | ${md(changeText(metric))} | ${md(metric.note)} | ${md(metric.sourceIds.join(', '))} |`);
  rows.push('', '## Findings and next steps');
  for (const finding of report.findings) rows.push('', `### ${md(finding.title)}`, '', md(finding.text), ...(finding.nextStep ? ['', '**Next step:** ' + md(finding.nextStep)] : []), '', 'Sources: ' + md(finding.sourceIds.join(', ')),
    ...(finding.evidenceIds?.length ? ['', 'Frozen pin receipts: ' + finding.evidenceIds.map(id => md(id)).join(', ')] : []));
  for (const item of report.tables) rows.push('', `## ${md(item.title)}`, '', ...(item.note ? [md(item.note), ''] : []), '| ' + item.columns.map(column => md(column.label)).join(' | ') + ' |', '| ' + item.columns.map(() => '---').join(' | ') + ' |', ...item.rows.map(row => '| ' + item.columns.map(column => md(row[column.key] ?? 'Not available')).join(' | ') + ' |'), '', 'Sources: ' + md(item.sourceIds.join(', ')));
  if (report.drafts.length) { rows.push('', '## Drafts for review'); for (const draft of report.drafts) rows.push('', `### ${md(draft.title)}`, '', md(draft.text), '', md(draft.note), '', 'Sources: ' + md(draft.sourceIds.join(', '))); }
  rows.push('', '## Source ledger');
  for (const source of report.sources) rows.push('', `### ${md(source.label)} — ${source.status.replace(/_/g, ' ')}`, '', 'Source ID: ' + md(source.id), '', md(source.note), ...(source.scope ? ['', 'Scope: ' + md(source.scope)] : []), '', 'Collected: ' + md(source.capturedAt), ...(markdownLink('Open source', source.href) ? ['', markdownLink('Open source', source.href)!] : []));
  if (report.evidence?.length) {
    rows.push('', '## Frozen pin receipts', '', `${report.evidence.length} public frozen observations are included in full. Current and baseline scans retain their own scan IDs and evidence IDs. Original scan links open the current protected scan record; they do not replace these saved values. Artifact locators are excluded.`);
    for (const receipt of report.evidence) rows.push('', `### ${receiptScope(report, receipt)} · ${md(receipt.label)}${receipt.city ? ' · ' + md(receipt.city) : ''}`, '', '| Reading | Frozen value |', '| --- | --- |',
      ...receiptReadings(receipt).map(([label, value]) => `| ${md(label)} | ${md(value ?? 'Not available')} |`),
      ...(receipt.aiExcerpt ? ['', '**Saved AI answer excerpt**', '', md(receipt.aiExcerpt)] : []), '', 'Recorded cited sites: ' + md(receipt.citedSites.length ? receipt.citedSites.join(', ') : 'None recorded'),
      '', 'Recorded top results: ' + md(receipt.topResults.length ? receipt.topResults.join(', ') : 'None recorded'), ...(markdownLink('Open original scan', receipt.reportUrl) ? ['', markdownLink('Open original scan', receipt.reportUrl)!] : []));
  }
  rows.push('', '## Coverage and limitations', '', ...report.limitations.map(note => '- ' + md(note)), '');
  return rows.join('\n');
}
