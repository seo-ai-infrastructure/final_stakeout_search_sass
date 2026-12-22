import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { allows } from '@stakeout/core/gbpPlans';
import { readAttributes, readLinks, readServices } from '@stakeout/core/gbpExtras';
import { needsReply, readReview } from '@stakeout/core/gbpReviews';
import { readPost } from '@stakeout/core/gbpPosts';
import { officeGbpListing, officeGbpPeriod, summarizeOfficeGbpPerformance, validateOfficeGbpSnapshot, type OfficeGbpSection, type OfficeGbpSnapshot } from '@stakeout/core/officeGbp';
import type { OfficeGbpSourceOption } from '@stakeout/core/officeSpecialistTypes';
import { allow, gbpOpen, paidLocations } from '@/lib/gbpAccess';
import { readLocation, target } from '@/lib/gbpAdmin';
import { serviceTypesOf } from '@/lib/gbpExtras';
import { gbpPath, postproxy, postproxyConfigured } from '@/lib/postproxy';

export type OfficeGbpUser = { id: string; role: string; email?: string };
type Profile = { id: string; platform: string; status?: string };
type Placement = { id: string; name?: string; metadata?: { place_id?: string; placeId?: string } };
const clean = (v: unknown, length = 1000) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, length) : '';
const place = (value: unknown) => /^[A-Za-z0-9_-]{3,300}$/.test(String(value ?? '')) ? String(value) : null;
const date = (value: unknown) => value && Number.isFinite(Date.parse(String(value))) ? new Date(String(value)).toISOString() : null;
const validProfile = (profile: Profile) => /^[A-Za-z0-9_-]{3,80}$/.test(profile.id) && profile.platform === 'google_business';
const validLocation = (value: string) => /^accounts\/[0-9]+\/locations\/[0-9]+$/.test(value);

/** Read-only inventory. It deliberately does not run the connection cleanup used by the profiles page. */
export async function listOfficeGbpSources(user: OfficeGbpUser): Promise<{ listings: OfficeGbpSourceOption[]; note?: string }> {
  if (!gbpOpen(user)) return { listings: [], note: 'Google Business Profile access is not enabled for this account.' };
  if (!postproxyConfigured()) return { listings: [], note: 'Google Business Profile connections are not configured.' };
  const admin = user.role === 'ADMIN';
  const [accounts, paid, plans, result] = await Promise.all([
    admin ? Promise.resolve([]) : db.gbpAccount.findMany({ where: { userId: user.id, profileId: { not: null } }, select: { profileId: true } }),
    admin ? Promise.resolve(null) : paidLocations(user.id),
    admin ? Promise.resolve([]) : db.gbpPlan.findMany({ where: { userId: user.id }, select: { locationId: true, profileId: true } }),
    postproxy<{ data?: Profile[] }>('/api/profiles'),
  ]);
  const owned = new Set(accounts.map(account => account.profileId));
  const planProfiles = new Map(plans.map(plan => [plan.locationId, plan.profileId]));
  const reachable = (result.data ?? []).filter(profile => validProfile(profile) && (admin || owned.has(profile.id)));
  let failed = 0;
  const listings = (await Promise.all(reachable.slice(0, 40).map(async profile => {
    try {
      const placements = await postproxy<{ data?: Placement[] }>('/api/profiles/' + encodeURIComponent(profile.id) + '/placements');
      return (placements.data ?? []).filter(item => validLocation(item.id)).slice(0, 300).map(item => {
        const connected = !profile.status || profile.status === 'active';
        const eligible = connected && (admin || (planProfiles.get(item.id) === profile.id && allows(paid?.get(item.id) ?? null, 'manage')));
        return { profileId: profile.id, locationId: item.id, name: clean(item.name, 240) || 'Connected Google listing', placeId: place(item.metadata?.place_id ?? item.metadata?.placeId), eligible, ...(!eligible ? { note: connected ? 'Put this listing on a paid plan in Google profiles to use listing workflows.' : 'Reconnect this Google account before assigning work.' } : {}) };
      });
    } catch { failed++; return []; }
  }))).flat();
  const unique = [...new Map(listings.map(item => [item.profileId + ':' + item.locationId, item])).values()];
  return { listings: unique, ...(failed || reachable.length > 40 ? { note: failed ? 'Some connected listings could not be loaded. Refresh to retry.' : 'The first 40 connected Google accounts are shown.' } : !unique.length ? { note: 'Connect a Google Business Profile and select its listing in Google profiles.' } : {}) };
}

/** Used by both specialist collectors: explicit connected profile, authorized listing, exact provider location. */
export async function readOfficeGbpLocation(user: OfficeGbpUser, selection: { profileId: string; locationId: string }) {
  if (!user.id || user.role === 'BLOCKED') throw new InputError('Google listing unavailable.', 404);
  const t = target(selection.profileId, selection.locationId);
  await allow(user, t.profile, t.location, 'manage');
  if (user.role === 'ADMIN') {
    const profiles = await postproxy<{ data?: Profile[] }>('/api/profiles');
    if (!(profiles.data ?? []).some(profile => validProfile(profile) && profile.id === t.profile)) throw new InputError('Google listing unavailable.', 404);
  }
  const location = await readLocation(t.profile, t.location);
  const shortName = t.location.split('/').slice(-2).join('/');
  if (location.name && location.name !== t.location && location.name !== shortName) throw new InputError('The provider returned a different Google listing. Refresh your connection before assigning work.', 409);
  return { profileId: t.profile, locationId: t.location, placeId: place(location.metadata?.placeId ?? location.metadata?.place_id), location };
}

/** Source failures are sanitized and isolated. No external mutations or model calls occur here. */
async function section<T>(label: string, collect: () => Promise<OfficeGbpSection<T>>): Promise<OfficeGbpSection<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([collect(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Source timed out')), 32000); timer.unref?.(); })]);
  } catch { return { data: null, problem: `${label} could not be read from the selected connection. Refresh the connection or try a new assignment.` }; }
  finally { if (timer) clearTimeout(timer); }
}

/** Read listing details only after readOfficeGbpLocation has authorized this exact profile and location. */
export async function readOfficeListingDetails(authorized: Awaited<ReturnType<typeof readOfficeGbpLocation>>) {
  const t = { profile: authorized.profileId, location: authorized.locationId };
  const get = <T>(what: string, query: Record<string, string> = {}) => postproxy<T>(gbpPath(t.profile, what), { query: { location_id: t.location, ...query } });
  const [attributes, services, links] = await Promise.all([
    section('Attributes', async () => {
      const [available, current] = await Promise.all([get<{ attributeMetadata?: unknown[]; nextPageToken?: string }>('available_attributes', { page_size: '200' }), get<{ attributes?: unknown[] }>('attributes')]);
      const rows = readAttributes(available.attributeMetadata ?? [], current.attributes ?? []);
      return { data: rows.slice(0, 300).map(a => ({ label: clean(a.label, 200), value: Array.isArray(a.value) ? a.value.slice(0, 30).map(v => clean(v, 200)) : a.value })), problem: null, partial: Boolean(available.nextPageToken) || rows.length > 300, note: available.nextPageToken ? 'Only the first page of available attributes is included; more may be available in Google profiles.' : 'Available attributes and current answers returned by Google.' };
    }),
    section('Services', async () => {
      // Primary-category suggestions keep this read bounded. Existing services remain complete up to the explicit cap.
      const [raw, types] = await Promise.all([get<{ serviceItems?: unknown[] }>('service_list'), serviceTypesOf(t, { ...authorized.location, categories: { primaryCategory: authorized.location.categories?.primaryCategory } })]);
      const rows = readServices(raw.serviceItems ?? [], Object.fromEntries(types.map(item => [item.typeId, item.name])));
      return { data: { listed: rows.slice(0, 150).map(item => ({ name: clean(item.name, 120), description: clean(item.description, 300) })), suggested: types.filter(item => !rows.some(row => row.key === 's:' + item.typeId)).slice(0, 100).map(item => clean(item.name, 120)), canEdit: authorized.location.metadata?.canModifyServiceList === true }, problem: null, partial: rows.length > 150, note: 'Existing listed services, plus primary-category suggestions. A category suggestion is not a verified service of this business.' };
    }),
    section('Action links', async () => {
      const raw = await get<{ placeActionLinks?: unknown[]; nextPageToken?: string }>('place_action_links', { page_size: '100' });
      const rows = readLinks(raw.placeActionLinks ?? []);
      return { data: rows.slice(0, 100).map(item => ({ type: clean(item.type, 100), uri: clean(item.uri, 2000) })), problem: null, partial: Boolean(raw.nextPageToken) || rows.length > 100 };
    }),
  ]);
  return { attributes, services, links };
}

export async function collectOfficeGbpSnapshot(user: OfficeGbpUser, selection: { profileId: string; locationId: string }): Promise<OfficeGbpSnapshot> {
  const authorized = await readOfficeGbpLocation(user, selection);
  const t = { profile: authorized.profileId, location: authorized.locationId };
  const listing = officeGbpListing(authorized.location);
  if (!listing.title) throw new InputError('Google did not return a business name for this listing. Reconnect the profile before assigning work.', 409);
  const capturedAt = new Date().toISOString(), period = officeGbpPeriod(new Date(capturedAt));
  const [{ attributes, services, links }, reviews, posts, changes, insights] = await Promise.all([
    readOfficeListingDetails(authorized),
    section('Reviews', async () => {
      const items: NonNullable<OfficeGbpSnapshot['reviews']['data']>['items'] = [];
      let total: number | null = null, hasMore = false, excluded = 0;
      for (let page = 1; page <= 2; page++) {
        const response = await postproxy<{ total?: number; data?: unknown[] }>('/api/profiles/' + encodeURIComponent(t.profile) + '/comments', { query: { placement_id: t.location, page: String(page), per_page: '50' } });
        const raw = response.data ?? [];
        if (typeof response.total === 'number' && Number.isFinite(response.total) && response.total >= 0) total = response.total;
        for (const value of raw) {
          const review = readReview(value);
          if (!review) continue;
          if (review.location !== t.location) { excluded++; continue; }
          if (!/^[A-Za-z0-9_-]{3,80}$/.test(review.id) || items.some(item => item.id === review.id)) continue;
          items.push({ id: review.id, locationId: t.location, stars: review.stars, text: clean(review.text, 3000), postedAt: date(review.postedAt), replyText: review.reply ? clean(review.reply.text, 5000) : null, needsReply: needsReply(review), deleted: review.deleted });
        }
        hasMore = raw.length === 50 && (total === null || page * 50 < total);
        if (!hasMore) break;
      }
      return { data: { items: items.slice(0, 100), total, hasMore }, problem: null, partial: hasMore || excluded > 0, note: `${items.length} reviews loaded for this listing.${hasMore ? ' Additional reviews remain.' : ''}${excluded ? ' Provider records for other listings were excluded.' : ''} Reviews synchronize with Google twice daily.` };
    }),
    section('Posts', async () => {
      const items: NonNullable<OfficeGbpSnapshot['posts']['data']>['items'] = [];
      let hasMore = false;
      for (let page = 1; page <= 3; page++) {
        const response = await postproxy<{ total?: number; data?: unknown[] }>('/api/posts', { query: { profile_id: t.profile, 'platforms[]': 'google_business', per_page: '100', page: String(page) } });
        const raw = response.data ?? [];
        for (const value of raw) {
          const post = readPost(value);
          if (!post || post.location !== t.location || !post.google || items.some(item => item.id === post.id)) continue;
          items.push({ id: clean(post.id, 100), locationId: t.location, text: clean(post.body, 1500), state: post.google.state === 'failed' ? 'failed' : post.google.state === 'published' ? 'published' : post.state === 'scheduled' || post.state === 'draft' ? post.state : 'waiting', at: date(post.at) });
        }
        hasMore = raw.length === 100 && (typeof response.total !== 'number' || page * 100 < response.total);
        if (!hasMore) break;
      }
      items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      return { data: { items: items.slice(0, 100), hasMore: hasMore || items.length > 100 }, problem: null, partial: hasMore || items.length > 100, note: 'Google copies of posts sent through Stakeout; up to 300 recent posts on this connected account were inspected. Posts made elsewhere may not be included.' };
    }),
    section('Watchdog changes', async () => {
      const rows = await db.gbpDrift.findMany({ where: { profileId: t.profile, locationId: t.location, status: 'OPEN' }, select: { id: true, field: true, label: true, was: true, now: true, foundAt: true }, orderBy: { foundAt: 'desc' }, take: 51 });
      return { data: rows.slice(0, 50).map(row => ({ id: row.id, field: clean(row.field, 100), label: clean(row.label, 200), was: clean(row.was, 1500), now: clean(row.now, 1500), foundAt: row.foundAt.toISOString() })), problem: null, partial: rows.length > 50, note: 'Open changes already recorded by the watchdog. This assignment does not run a new drift scan or accept/revert a change.' };
    }),
    section('Performance', async () => {
      const response = await postproxy<{ data?: { records?: unknown[] } }>('/api/profiles/' + encodeURIComponent(t.profile) + '/daily_stats', { query: { placement_id: t.location, from: period.previousFrom, to: period.to } });
      const data = summarizeOfficeGbpPerformance(response.data?.records ?? [], period);
      const incomplete = ['calls', 'websiteClicks', 'directions', 'views'].some(key => { const metric = data.metrics[key as keyof typeof data.metrics]; return metric.daysObserved < 28 || metric.previousDaysObserved < 28; });
      return { data, problem: null, partial: incomplete, note: incomplete ? 'Some metric days were not reported. Missing values remain unknown, and observed totals are labeled with their coverage.' : '28 current days compared with 28 prior days, ending three days before collection.' };
    }),
  ]);
  const snapshot: OfficeGbpSnapshot = { schemaVersion: 1, specialist: 'gbp', userId: user.id, capturedAt, subject: listing.title, profileId: t.profile, locationId: t.location, placeId: authorized.placeId, listing, attributes, services, links, reviews, posts, changes, insights };
  if (!validateOfficeGbpSnapshot(snapshot)) throw new InputError('The connected GBP data was incomplete or invalid. Try collecting a new snapshot.', 502);
  return snapshot;
}
