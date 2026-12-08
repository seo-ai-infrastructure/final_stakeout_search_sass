import type { GbpLocation } from './gbp';
import { weekOf } from './gbp';
import { METRICS, type MetricKey } from './gbpInsights';
import type { OfficeSpecialistDraft, OfficeSpecialistReport, OfficeSpecialistSource } from './officeSpecialistTypes';

export type OfficeGbpSection<T> = { data: T | null; problem: string | null; partial?: boolean; note?: string };
export type OfficeGbpReview = { id: string; locationId: string; stars: number | null; text: string; postedAt: string | null; replyText: string | null; needsReply: boolean; deleted: boolean };
export type OfficeGbpPost = { id: string; locationId: string; text: string; state: 'waiting' | 'published' | 'failed' | 'scheduled' | 'draft'; at: string | null };
export type OfficeGbpPeriod = { from: string; to: string; previousFrom: string; previousTo: string };
export type OfficeGbpPerformance = {
  period: OfficeGbpPeriod;
  metrics: Record<MetricKey, { value: number | null; previous: number | null; daysObserved: number; previousDaysObserved: number }>;
};
export type OfficeGbpSnapshot = {
  schemaVersion: 1;
  specialist: 'gbp';
  userId: string;
  capturedAt: string;
  subject: string;
  profileId: string;
  locationId: string;
  placeId: string | null;
  listing: {
    title: string; description: string; website: string | null; phone: string | null;
    primaryCategory: string | null; additionalCategories: string[];
    locality: string | null; region: string | null; address: string[];
    hours: { day: string; text: string }[] | null; hasHours: boolean;
  };
  attributes: OfficeGbpSection<{ label: string; value: boolean | null | string[] }[]>;
  services: OfficeGbpSection<{ listed: { name: string; description: string }[]; suggested: string[]; canEdit: boolean }>;
  links: OfficeGbpSection<{ type: string; uri: string }[]>;
  reviews: OfficeGbpSection<{ items: OfficeGbpReview[]; total: number | null; hasMore: boolean }>;
  posts: OfficeGbpSection<{ items: OfficeGbpPost[]; hasMore: boolean }>;
  changes: OfficeGbpSection<{ id: string; field: string; label: string; was: string; now: string; foundAt: string }[]>;
  insights: OfficeGbpSection<OfficeGbpPerformance>;
};

const DAY = 86400000;
const str = (v: unknown, limit = 1000) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, limit) : '';
const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
const realDate = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
export const officeGbpEditorHref = (tab: 'listing' | 'reviews' | 'calendar' | 'changes' = 'listing') => '/profiles?tab=' + tab;

/** The default is a complete 28-day window ending three UTC days ago, with an equal prior window. */
export function officeGbpPeriod(now = new Date()): OfficeGbpPeriod {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 3 * DAY;
  return { from: iso(end - 27 * DAY), to: iso(end), previousFrom: iso(end - 55 * DAY), previousTo: iso(end - 28 * DAY) };
}

/** Whitelist the listing fields. Provider metadata, credentials, operational URLs and raw payloads stay out. */
export function officeGbpListing(location: GbpLocation): OfficeGbpSnapshot['listing'] {
  const week = weekOf(location);
  const url = str(location.websiteUri, 2000);
  let website: string | null = null;
  try { const parsed = new URL(url); if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) website = parsed.toString(); } catch { /* no valid public website */ }
  return {
    title: str(location.title, 240), description: str(location.profile?.description, 4000), website,
    phone: str(location.phoneNumbers?.primaryPhone, 80) || null,
    primaryCategory: str(location.categories?.primaryCategory?.displayName, 150) || null,
    additionalCategories: (location.categories?.additionalCategories ?? []).slice(0, 9).map(x => str(x.displayName, 150)).filter(Boolean),
    locality: str(location.storefrontAddress?.locality, 150) || null,
    region: str(location.storefrontAddress?.administrativeArea, 150) || null,
    address: (location.storefrontAddress?.addressLines ?? []).slice(0, 4).map(x => str(x, 240)).filter(Boolean),
    hasHours: Boolean(location.regularHours?.periods?.length),
    hours: week?.map(d => ({ day: d.day, text: d.closed ? 'Closed' : d.allDay ? 'Open 24 hours' : [d.open + '–' + d.close, ...(d.more ?? []).map(x => x.open + '–' + x.close)].join(', ') })) ?? null,
  };
}

/** Periods are measured independently: a metric missing now never becomes zero because it existed before. */
export function summarizeOfficeGbpPerformance(records: unknown[], period: OfficeGbpPeriod): OfficeGbpPerformance {
  const measurements = new Map<string, Partial<Record<MetricKey, number>>>();
  const read = (row: Record<string, unknown>, names: readonly string[]): number | null => {
    for (const source of [row, obj(row.platform_stats), obj(row.stats)]) for (const name of names) if (finite(source[name])) return source[name] as number;
    return null;
  };
  for (const raw of records.slice(0, 3000)) {
    const row = obj(raw), date = str(row.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !realDate(date) || date < period.previousFrom || date > period.to) continue;
    const values = measurements.get(date) ?? {};
    for (const metric of METRICS) {
      let value = read(row, metric.from);
      if (value === null && metric.key === 'views') {
        const parts = ['business_impressions_desktop_search', 'business_impressions_desktop_maps', 'business_impressions_mobile_search', 'business_impressions_mobile_maps'].map(name => read(row, [name]));
        // A partial surface total must not be presented as complete Search + Maps views.
        if (parts.every(finite)) value = (parts as number[]).reduce((sum, item) => sum + item, 0);
      }
      // Duplicate daily records are snapshots, not extra days or additive activity.
      if (value !== null) values[metric.key] = value;
    }
    measurements.set(date, values);
  }
  const metrics = Object.fromEntries(METRICS.map(metric => {
    const recent: number[] = [], previous: number[] = [];
    for (const [date, values] of measurements) {
      const value = values[metric.key];
      if (value === undefined) continue;
      if (date >= period.from && date <= period.to) recent.push(value);
      else if (date >= period.previousFrom && date <= period.previousTo) previous.push(value);
    }
    return [metric.key, { value: recent.length ? recent.reduce((a, b) => a + b, 0) : null, previous: previous.length ? previous.reduce((a, b) => a + b, 0) : null, daysObserved: recent.length, previousDaysObserved: previous.length }];
  })) as OfficeGbpPerformance['metrics'];
  return { period, metrics };
}

export function validateOfficeGbpSnapshot(value: unknown): value is OfficeGbpSnapshot {
  try {
    const s = value as OfficeGbpSnapshot;
    if (!s || s.schemaVersion !== 1 || s.specialist !== 'gbp' || !str(s.userId, 200) || !realDate(s.capturedAt) || !s.subject?.trim() || s.subject.length > 240) return false;
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(s.profileId) || !/^accounts\/[0-9]+\/locations\/[0-9]+$/.test(s.locationId)) return false;
    if (s.placeId !== null && (typeof s.placeId !== 'string' || s.placeId.length > 300)) return false;
    if (!s.listing || s.listing.title !== s.subject || typeof s.listing.description !== 'string' || s.listing.description.length > 4000 || typeof s.listing.hasHours !== 'boolean') return false;
    for (const key of ['attributes', 'services', 'links', 'reviews', 'posts', 'changes', 'insights'] as const) {
      const section = s[key];
      if (!section || (section.problem !== null && typeof section.problem !== 'string') || (section.data === null && !section.problem)) return false;
    }
    if (!Array.isArray(s.listing.additionalCategories) || s.listing.additionalCategories.length > 9 || !Array.isArray(s.listing.address) || s.listing.address.length > 4) return false;
    if (s.attributes.data && (!Array.isArray(s.attributes.data) || s.attributes.data.length > 300)) return false;
    if (s.services.data && (!Array.isArray(s.services.data.listed) || s.services.data.listed.length > 150 || !Array.isArray(s.services.data.suggested) || s.services.data.suggested.length > 100)) return false;
    if (s.links.data && (!Array.isArray(s.links.data) || s.links.data.length > 100)) return false;
    if (s.reviews.data) {
      const reviews = s.reviews.data;
      if (!Array.isArray(reviews.items) || reviews.items.length > 100 || (reviews.total !== null && !finite(reviews.total)) || typeof reviews.hasMore !== 'boolean') return false;
      if (new Set(reviews.items.map(r => r.id)).size !== reviews.items.length) return false;
      if (reviews.items.some(r => !/^[A-Za-z0-9_-]{3,80}$/.test(r.id) || r.locationId !== s.locationId || typeof r.text !== 'string' || r.text.length > 3000 || typeof r.needsReply !== 'boolean' || typeof r.deleted !== 'boolean' || (r.stars !== null && (!Number.isInteger(r.stars) || r.stars < 1 || r.stars > 5)) || (r.replyText !== null && typeof r.replyText !== 'string'))) return false;
    }
    if (s.posts.data && (!Array.isArray(s.posts.data.items) || s.posts.data.items.length > 100 || s.posts.data.items.some(p => p.locationId !== s.locationId || typeof p.text !== 'string' || p.text.length > 1500 || !['waiting', 'published', 'failed', 'scheduled', 'draft'].includes(p.state)))) return false;
    if (s.changes.data && (!Array.isArray(s.changes.data) || s.changes.data.length > 50)) return false;
    if (s.insights.data) {
      const { period, metrics } = s.insights.data;
      if (![period.from, period.to, period.previousFrom, period.previousTo].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && realDate(d))) return false;
      if (Date.parse(period.to) - Date.parse(period.from) !== 27 * DAY || Date.parse(period.previousTo) - Date.parse(period.previousFrom) !== 27 * DAY || Date.parse(period.from) - Date.parse(period.previousTo) !== DAY) return false;
      if (METRICS.some(({ key }) => !metrics[key] || [metrics[key].value, metrics[key].previous].some(v => v !== null && !finite(v)) || ![metrics[key].daysObserved, metrics[key].previousDaysObserved].every(n => Number.isInteger(n) && n >= 0 && n <= 28))) return false;
    }
    return JSON.stringify(s).length <= 450000;
  } catch { return false; }
}

/** A saved factual brief and editable drafts. This function never performs provider or model calls. */
export function buildOfficeGbpReport(snapshot: OfficeGbpSnapshot): OfficeSpecialistReport {
  if (!validateOfficeGbpSnapshot(snapshot)) throw new Error('The GBP snapshot is invalid or belongs to a different listing.');
  const s = snapshot, listing = s.listing;
  const sources: OfficeSpecialistSource[] = [{ id: 'gbp:listing', kind: 'listing', label: 'Connected Google listing', status: 'available', capturedAt: s.capturedAt, scope: s.subject, note: 'Listing fields read from the selected connected Google profile.', href: officeGbpEditorHref() }];
  const source = (key: 'attributes' | 'services' | 'links' | 'reviews' | 'posts' | 'changes' | 'insights', label: string, kind: OfficeSpecialistSource['kind'], note: string) => {
    const section = s[key];
    sources.push({ id: 'gbp:' + key, kind, label, status: section.data === null ? 'unavailable' : section.partial ? 'partial' : 'available', capturedAt: s.capturedAt, scope: s.subject, note: section.problem ?? section.note ?? note, href: officeGbpEditorHref(key === 'reviews' ? 'reviews' : key === 'posts' ? 'calendar' : key === 'changes' ? 'changes' : 'listing') });
  };
  source('attributes', 'Listing attributes', 'listing', 'Only attributes Google returned for this listing. Unanswered attributes require business confirmation.');
  source('services', 'Listed services', 'listing', 'Listed services and category suggestions are separate. A suggestion does not establish that the business offers it.');
  source('links', 'Listing action links', 'listing', 'Booking, ordering and other action links returned by Google.');
  source('reviews', 'Google reviews', 'reviews', 'Up to 100 recent reviews. The review provider synchronizes with Google twice daily.');
  source('posts', 'Google posts', 'posts', 'Google copies of posts sent through Stakeout, from up to 300 recent account posts.');
  source('changes', 'Listing change watchdog', 'changes', 'Open changes recorded by the existing watchdog; an empty list is not a fresh Google comparison.');
  source('insights', 'Google Business Profile performance', 'gbp', '28 days ending three days before collection, compared with the preceding 28 days.');
  const findings: OfficeSpecialistReport['findings'] = [];
  const tables: OfficeSpecialistReport['tables'] = [];
  const metrics: OfficeSpecialistReport['metrics'] = [];
  const drafts: OfficeSpecialistDraft[] = [];
  const limitations = ['Drafts use only the captured listing and review facts. Review and edit every draft before publishing.', 'This audit identifies observed fields and follow-up work; it does not establish the cause of search rankings.', 'Google review synchronization can lag by several hours. Review and post counts describe the records loaded, not lifetime totals.'];
  const add = (id: string, title: string, text: string, priority: OfficeSpecialistReport['findings'][number]['priority'], sourceIds: string[], nextStep?: string) => findings.push({ id, title, text, priority, sourceIds, ...(nextStep ? { nextStep } : {}) });
  const destination = { profileId: s.profileId, locationId: s.locationId, label: s.subject };
  const missing = [!listing.description && 'description', !listing.website && 'website', !listing.phone && 'primary phone', !listing.primaryCategory && 'primary category', !listing.hasHours && 'regular opening hours'].filter((x): x is string => Boolean(x));
  if (missing.length) add('listing-completeness', 'Review incomplete listing fields', `The connected listing did not return: ${missing.join(', ')}.`, 'medium', ['gbp:listing'], 'Confirm the accurate business information before editing. Hours and fields can legitimately vary by business type.');
  else add('listing-baseline', 'Core listing fields are present', 'The listing includes a description, website, primary phone, primary category and regular hours.', 'info', ['gbp:listing']);
  tables.push({ id: 'listing-facts', title: 'Captured listing facts', columns: [{ key: 'field', label: 'Field' }, { key: 'value', label: 'Observed value' }], rows: [
    { field: 'Business', value: listing.title }, { field: 'Primary category', value: listing.primaryCategory },
    { field: 'Additional categories', value: listing.additionalCategories.join(', ') || 'None returned' },
    { field: 'Website', value: listing.website }, { field: 'Primary phone', value: listing.phone },
    { field: 'Description', value: listing.description || 'None returned' },
  ], sourceIds: ['gbp:listing'] });
  if (listing.hasHours && listing.hours) tables.push({ id: 'hours', title: 'Regular opening hours', columns: [{ key: 'day', label: 'Day' }, { key: 'text', label: 'Hours' }], rows: listing.hours, sourceIds: ['gbp:listing'] });

  const reviews = s.reviews.data?.items.filter(r => !r.deleted) ?? [];
  const unanswered = reviews.filter(r => r.needsReply), low = unanswered.filter(r => r.stars === null || r.stars <= 3);
  metrics.push({ id: 'unanswered-reviews', label: 'Unanswered reviews loaded', value: s.reviews.data ? unanswered.length : null, previous: null, unit: 'count', note: s.reviews.data?.hasMore ? 'A bounded sample; additional reviews remain.' : 'Reviews in this source snapshot.', sourceIds: ['gbp:reviews'] });
  metrics.push({ id: 'review-priority', label: 'Low or unrated reviews to review', value: s.reviews.data ? low.length : null, previous: null, unit: 'count', note: 'Unanswered reviews with at most 3 stars, or no reported rating.', sourceIds: ['gbp:reviews'] });
  if (unanswered.length) {
    add('unanswered-reviews', 'Review unanswered customer feedback', `${unanswered.length} loaded reviews need a reply; ${low.length} are low-rated or have no reported rating.`, low.length ? 'high' : 'medium', ['gbp:reviews'], 'Review the original review and edit the proposed reply. Do not disclose a customer relationship or private case details.');
    tables.push({ id: 'unanswered-reviews', title: 'Reviews needing a reply', note: 'Up to 20 loaded reviews; full coverage is recorded in Sources.', columns: [{ key: 'rating', label: 'Stars' }, { key: 'date', label: 'Posted' }, { key: 'review', label: 'Review excerpt' }], rows: unanswered.slice(0, 20).map(r => ({ rating: r.stars, date: r.postedAt?.slice(0, 10) ?? null, review: r.text.slice(0, 500) || 'No written review returned' })), sourceIds: ['gbp:reviews'] });
    const prioritized = [...unanswered].sort((a, b) => Number(b.stars === null || b.stars <= 3) - Number(a.stars === null || a.stars <= 3));
    for (const review of prioritized.slice(0, 5)) drafts.push({ id: 'reply-' + review.id, kind: 'review_reply', title: `${review.stars === null ? 'Unrated' : review.stars + '-star'} review reply`, text: review.stars === null || review.stars <= 3 ? 'Thank you for sharing your feedback. We would welcome an opportunity to discuss your concerns directly. Please contact our team using the contact details on our profile.' : `Thank you for taking the time to leave ${review.stars === 5 ? 'a five-star review' : 'your review'}. We appreciate your feedback.`, note: 'Suggested response for review. It makes no claim about the reviewer’s identity, services received, or any private matter.', sourceIds: ['gbp:reviews'], destination: { ...destination, reviewId: review.id }, originalText: review.replyText, href: officeGbpEditorHref('reviews') });
  }
  if (s.reviews.data?.hasMore) limitations.push('The review audit is limited to the loaded recent reviews; more reviews are available in the review inbox.');

  if (s.services.data) {
    const services = s.services.data;
    if (services.canEdit && !services.listed.length) add('no-services', 'Review the service list', 'Google allows this listing’s services to be edited, but no listed services were returned.', 'medium', ['gbp:services'], 'Choose only services this business actually provides. Google category suggestions require confirmation.');
    if (services.listed.length) tables.push({ id: 'services', title: 'Services currently listed', columns: [{ key: 'name', label: 'Service' }, { key: 'description', label: 'Description' }], rows: services.listed.slice(0, 30), sourceIds: ['gbp:services'] });
    if (services.suggested.length && services.canEdit) tables.push({ id: 'services-to-confirm', title: 'Category services to confirm', note: 'Google offers these choices; they are not verified services of this business.', columns: [{ key: 'name', label: 'Suggested service' }], rows: services.suggested.slice(0, 15).map(name => ({ name })), sourceIds: ['gbp:services'] });
  }
  const unset = s.attributes.data?.filter(a => a.value === null) ?? [];
  if (unset.length) add('unanswered-attributes', 'Confirm unanswered listing attributes', `${unset.length} available attributes have no recorded answer in this snapshot.`, 'low', ['gbp:attributes'], 'Confirm each attribute with the business before setting it. An empty answer does not mean the attribute is false.');
  if (s.links.data) tables.push({ id: 'action-links', title: 'Current action links', columns: [{ key: 'type', label: 'Action' }, { key: 'uri', label: 'Destination' }], rows: s.links.data, sourceIds: ['gbp:links'] });
  if (s.changes.data?.length) {
    add('open-changes', 'Decide open listing changes', `${s.changes.data.length} changes in the watchdog await review.`, 'high', ['gbp:changes'], 'Compare each recorded change with the business’s current information before accepting or reverting it.');
    tables.push({ id: 'listing-changes', title: 'Open watchdog changes', columns: [{ key: 'label', label: 'Field' }, { key: 'was', label: 'Previously recorded' }, { key: 'now', label: 'Changed to' }, { key: 'foundAt', label: 'Detected' }], rows: s.changes.data.map(({ label, was, now, foundAt }) => ({ label, was, now, foundAt })), sourceIds: ['gbp:changes'] });
  }
  if (s.posts.data) {
    const failed = s.posts.data.items.filter(p => p.state === 'failed');
    if (failed.length) add('failed-posts', 'Inspect failed Google posts', `${failed.length} loaded Google posts have a failed status.`, 'medium', ['gbp:posts'], 'Open the posting calendar to inspect the provider result before retrying.');
    tables.push({ id: 'recent-posts', title: 'Recent Google post records', note: 'These are publishing states. Google does not provide per-post views or clicks here.', columns: [{ key: 'date', label: 'Recorded date' }, { key: 'state', label: 'Google status' }, { key: 'text', label: 'Text excerpt' }], rows: s.posts.data.items.slice(0, 10).map(p => ({ date: p.at?.slice(0, 10) ?? null, state: p.state, text: p.text.slice(0, 250) })), sourceIds: ['gbp:posts'] });
  }

  const performance = s.insights.data;
  if (performance) for (const key of ['calls', 'websiteClicks', 'directions', 'views'] as const) {
    const m = performance.metrics[key], label = key === 'calls' ? 'Call button clicks' : METRICS.find(x => x.key === key)!.label;
    const comparable = m.daysObserved === 28 && m.previousDaysObserved === 28;
    metrics.push({ id: 'gbp-' + key, label, value: m.value, previous: comparable ? m.previous : null, unit: 'count', note: `${m.daysObserved}/28 current days and ${m.previousDaysObserved}/28 prior days reported this metric. Missing days are not imputed.${comparable ? '' : ' Comparison is withheld until both periods have all 28 days.'} ${key === 'calls' ? 'A call click does not establish a connected call or lead.' : 'Provider interactions are not unique customers or confirmed sales.'}`, sourceIds: ['gbp:insights'] });
  }
  const knownServiceNames = (s.services.data?.listed ?? []).map(x => x.name).filter(Boolean).slice(0, 3);
  const locationText = [listing.locality, listing.region].filter(Boolean).join(', ');
  const factParts = [`${listing.title}${listing.primaryCategory ? ' is a ' + listing.primaryCategory.toLowerCase() : ''}${locationText && listing.primaryCategory ? ' in ' + locationText : ''}.`, ...(knownServiceNames.length ? ['Services include ' + knownServiceNames.join(', ') + '.'] : [])];
  const factualText = factParts.join(' ');
  if (listing.primaryCategory) drafts.push({ id: 'listing-description', kind: 'description', title: 'Factual listing description', text: (factualText + ' Contact our team to discuss your needs.').slice(0, 750), note: 'Uses the listing’s name, category, locality and existing services only. Confirm the wording before replacing the current description.', sourceIds: ['gbp:listing', ...(knownServiceNames.length ? ['gbp:services'] : [])], destination, originalText: listing.description, href: officeGbpEditorHref() });
  drafts.push({ id: 'listing-update', kind: 'post', title: 'Informational Google update', text: knownServiceNames.length ? `Looking for information about ${knownServiceNames.join(', ')}? ${listing.title} lists these services on our Google profile. Contact our team to discuss your needs.` : `Connect with ${listing.title}. View our Google profile for current business information and contact our team to discuss your needs.`, note: 'An editable standard update. No discount, availability, result, accreditation or customer claim has been invented. Publishing requires your approval.', sourceIds: ['gbp:listing', ...(knownServiceNames.length ? ['gbp:services'] : [])], destination, href: officeGbpEditorHref('calendar') });
  for (const source of sources) if (source.status !== 'available') limitations.push(`${source.label}: ${source.note}`);
  if (!s.placeId) limitations.push('Google did not return a place ID. This listing is identified by its connected profile and location path and is not matched to scans by name.');
  const hasGaps = sources.some(source => source.status !== 'available');
  return { schemaVersion: 1, specialist: 'gbp', title: 'Google Business Profile work plan', subject: s.subject, generatedAt: s.capturedAt, summary: `Reviewed the connected listing for ${s.subject}. ${findings.filter(f => f.priority !== 'info').length} follow-up items and ${drafts.length} editable drafts are ready for review.${hasGaps ? ' Some sources have incomplete coverage; see Sources.' : ''}`, ...(performance ? { period: performance.period } : {}), metrics, findings, tables, drafts, sources, limitations, hasGaps };
}
