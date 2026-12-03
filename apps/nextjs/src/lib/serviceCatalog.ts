import { InputError } from '@stakeout/core/grid';

/**
 * The white-label services and their order forms: prices, who can see them, and the checks on
 * what an agency fills in. Kept free of the database so it can be tested on its own.
 */

export type ServiceType = 'citation_sync' | 'traffic_boost' | 'aio_package' | 'consultation';
/** A way to buy a service: a campaign tier, or monthly against a one-time sprint. Its price and terms replace the service's own. */
export type Option = { key: string; name: string; cents: number; monthly: boolean; resaleLow: number; resaleHigh: number; badge?: string; summary?: string; deliverables: string[] };
/** A service card shows either a short blurb or a list of what is included, each with a note. */
export type Service = { type: ServiceType; name: string; cents: number; monthly: boolean; resale: string; blurb?: string; includes?: { title: string; note: string }[]; options?: Option[]; deliverables?: string[]; sla?: string };
export const SERVICES: Record<ServiceType, Service> = {
  citation_sync: {
    type: 'citation_sync',
    name: 'Niche & Geo-Targeted Citations (100 Listings)',
    cents: 19700,
    monthly: false,
    resale: '$397–$500',
    sla: 'In 7–10 business days',
    deliverables: ['Pre-build duplicate audit + 100 trade & city directory builds', 'Dedicated indexing pass on every new listing', 'Unbranded white-label credential sheet (client owns logins)'],
    includes: [
      { title: 'Pre-Build Citation Audit & Existing Listing Check', note: 'verifies existing listings first so no new duplicates are created' },
      { title: '100 Manual High-Authority, Niche & Local Directory Submissions', note: 'rich media included: logo, photos, hours, categories & unique descriptions' },
      { title: 'Indexing Pass Included', note: 'pushes new live profile URLs for faster search & AI discovery' },
      { title: 'Unbranded White-Label Report + Full Account Logins', note: 'delivered in 7–10 business days—your client owns every listing forever, zero Yext-style lock-in' },
    ],
  },
  traffic_boost: {
    type: 'traffic_boost',
    name: 'Google Ads CTR Traffic Campaign',
    cents: 29700,
    monthly: true,
    resale: '$697–$897/mo',
    sla: 'Campaign live in 72 hrs · Monthly 5G scan',
    blurb: 'Done-for-you Google Business Profile rankings. We run hyper-targeted Google Ads sending real local mobile searchers directly to the profile, aimed at the exact weak ZIP codes and S2 cells exposed by the client’s 5G scan. Ad spend is included, backed by a verified before-and-after real-phone scan every month.',
    options: [
      { key: 'starter', name: 'Starter', cents: 29700, monthly: true, resaleLow: 697, resaleHigh: 897, summary: 'Targets 1–2 weak ZIP clusters exposed by your client scan.', deliverables: ['Hyper-targeted Google Ads to 1–2 weak ZIP clusters (Ad spend 100% included)', 'Real local mobile searcher clicks & direction taps directly to the GBP', 'Monthly verified before-and-after 5G Android phone grid & MP4 proof'] },
      { key: 'growth', name: 'Growth', badge: 'Popular', cents: 49700, monthly: true, resaleLow: 997, resaleHigh: 1497, summary: 'Targets 3–5 weak ZIP clusters for aggressive Map Pack expansion.', deliverables: ['Hyper-targeted Google Ads across 3–5 weak ZIP & S2 cells (Ad spend included)', 'High-intent branded + category local searchers routed straight to GBP actions', 'Monthly before-and-after real-phone 5G scan + white-label share link'] },
      { key: 'dominate', name: 'Dominate', cents: 99700, monthly: true, resaleLow: 1997, resaleHigh: 2997, summary: 'Full-metro saturation for competitive legal, medical & home service niches.', deliverables: ['Full-metro S2 cell saturation + high-velocity Google Ad spend included', 'Priority Turn-1 click velocity & driving-direction behavioral signals', 'Bi-weekly verified 5G Android phone scans + executive white-label report'] },
    ],
  },
  aio_package: {
    type: 'aio_package',
    name: 'AI Overviews Recommendation Package',
    cents: 79700,
    monthly: true,
    resale: '$1,997–$3,500/mo',
    sla: 'Baseline 5G AIO capture in 48 hrs',
    blurb: 'We work on getting your client named and recommended when Google’s AI Overviews, AI Mode, Gemini, and ChatGPT answer a local buyer search: in the Turn-1 answer with a clickable phone number, and again when the AI asks its Turn-2 and Turn-3 follow-up comparisons.',
    options: [
      { key: 'monthly', name: 'Monthly Retainer', badge: 'Compounding', cents: 79700, monthly: true, resaleLow: 1997, resaleHigh: 3500, deliverables: ['Turn 1–3 Non-Commodity Facet Architecture & JSON-LD Schema', 'External AI Citation Source Fulfillment on city/niche hubs', 'Before-and-after AI Overview scans on real 5G phones'] },
      { key: 'sprint', name: '30-Day Setup Sprint', cents: 99700, monthly: false, resaleLow: 1997, resaleHigh: 3500, deliverables: ['Turn 1–3 Non-Commodity Facet Architecture & JSON-LD Schema', 'External AI Citation Source Fulfillment on city/niche hubs', 'Before-and-after AI Overview scans on real 5G phones'] },
    ],
  },
  consultation: {
    type: 'consultation',
    name: 'One-Hour Consultation with Brock Misner',
    cents: 49700,
    monthly: false,
    resale: '',
    sla: 'Time confirmed by email',
    deliverables: ['60-minute 1-on-1 live diagnostic & deal-closing architecture with Brock', 'Unedited HD video recording + action checklist included', 'Your preferred times go to Brock with the order'],
    blurb: 'Sixty minutes, one-to-one, on a high-stakes client account or your own agency’s offer stack. Bring a 5G scan and we work through what a real customer’s phone shows, what to change first, and exactly how to pitch and close the retainer.',
  },
};
/** Where a paid consultation is booked (the host's Calendly page), shown only after payment. Were it empty, the order form would ask for preferred times. */
export const CONSULT_BOOKING_URL = 'https://calendly.com/brock-misner/1hr-paid-consultation';

/** The option an order is for: the one named, which a service with options must have. Null for a service sold one way. */
export function optionOf(svc: Service, key: unknown): Option | null {
  if (!svc.options) return null;
  const o = svc.options.find((x) => x.key === key);
  if (!o) throw new InputError('Pick a package first.');
  return o;
}
export const isService = (v: unknown): v is ServiceType => v === 'citation_sync' || v === 'traffic_boost' || v === 'aio_package' || v === 'consultation';
/** awaiting_payment is never shown: it is a checkout that was opened and not (yet) paid. */
export const STATUSES = ['awaiting_payment', 'intake_submitted', 'live', 'completed', 'paused'] as const;
export type Status = (typeof STATUSES)[number];

/** Who can open White-Label Services: admins only, until it opens to agencies. */
/** Open to every signed-in account (launched 3 Dec 2026); a closed account is refused. */
export const servicesOpen = (u: { role: string }) => u.role !== 'BLOCKED';
export function servicesGate(u: { role: string }) {
  if (!servicesOpen(u)) throw new InputError('White-Label Services is not open on this account yet.', 403);
}

export const line = (v: unknown, max = 300) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const block = (v: unknown, max = 3000) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');
const list = (v: unknown, max = 40) => [...new Set((Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n]/) : []).map((x) => line(x, 120)).filter(Boolean))].slice(0, max);
export const httpUrl = (v: string) => /^https?:\/\/\S+$/i.test(v);

export type CitationIntake = { business: string; address: string; phone: string; website: string; category: string; hours: string; description: string; logo: string; photos: string[]; oldNap: string };
export type TrafficIntake = { business: string; zips: string[]; keywords: string[]; destination: 'gbp' | 'landing'; url: string };
export type AioIntake = { business: string; keywords: string[]; website: string; notes: string };
export type ConsultIntake = { business: string; times: string; notes: string };

/** How many photos a citation build takes, and how long its base description can be. */
export const PHOTO_MAX = 10;
export const DESCRIPTION_CAP = 2000;

/** A public https link: all a directory can take a photo from. */
export function publicLink(v: string): boolean {
  if (v.length > 2000) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.hostname.includes('.') && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(u.hostname);
  } catch {
    return false;
  }
}

function photoLinks(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\s+/) : [];
  const links = [...new Set(raw.map((x) => line(x, 2100)).filter(Boolean))];
  if (links.some((x) => !publicLink(x))) throw new InputError('Each photo should be a public link starting with https://.');
  if (links.length > PHOTO_MAX) throw new InputError(`Give up to ${PHOTO_MAX} photos.`);
  return links;
}

/** A photo or video on a Google listing, as Google lists it. */
export type MediaItem = { mediaFormat?: string; locationAssociation?: { category?: string }; googleUrl?: string; thumbnailUrl?: string; createTime?: string };

/**
 * The listing's own photos to send with a citation build: the cover first, then the newest, up to
 * PHOTO_MAX, leaving out videos, the logo and whichever picture is already the logo.
 */
export function pickPhotos(items: MediaItem[], logo: string | null): { url: string; thumb: string }[] {
  const photos = items.filter((m) => m.googleUrl && publicLink(m.googleUrl) && (m.mediaFormat ?? 'PHOTO') === 'PHOTO' && m.locationAssociation?.category !== 'LOGO' && m.googleUrl !== logo);
  const cover = (m: MediaItem) => (m.locationAssociation?.category === 'COVER' ? 0 : 1);
  photos.sort((a, b) => cover(a) - cover(b) || (b.createTime ?? '').localeCompare(a.createTime ?? ''));
  const out: { url: string; thumb: string }[] = [];
  for (const m of photos) {
    const url = m.googleUrl as string;
    if (out.some((p) => p.url === url)) continue;
    out.push({ url, thumb: m.thumbnailUrl && publicLink(m.thumbnailUrl) ? m.thumbnailUrl : url });
    if (out.length === PHOTO_MAX) break;
  }
  return out;
}

/** The order form, checked and tidied. */
export function intakeOf(type: ServiceType, raw: unknown): CitationIntake | TrafficIntake | AioIntake | ConsultIntake {
  const b = (raw ?? {}) as Record<string, unknown>;
  if (type === 'aio_package') {
    const i: AioIntake = { business: line(b.business), keywords: list(b.keywords, 25), website: line(b.website), notes: block(b.notes, 1500) };
    if (i.business.length < 2) throw new InputError('Give the business name.');
    if (!i.keywords.length) throw new InputError('Give at least one buyer keyword or prompt.');
    if (i.website && !httpUrl(i.website)) throw new InputError('The website should start with https://.');
    return i;
  }
  if (type === 'consultation') {
    const i: ConsultIntake = { business: line(b.business) || 'Agency consultation', times: block(b.times, 600), notes: block(b.notes, 1500) };
    if (!CONSULT_BOOKING_URL && i.times.length < 5) throw new InputError('Give two or three times that suit you, with your time zone.');
    return i;
  }
  if (type === 'citation_sync') {
    const i: CitationIntake = {
      business: line(b.business),
      address: line(b.address, 400),
      phone: line(b.phone, 60),
      website: line(b.website),
      category: line(b.category, 120),
      hours: block(b.hours, 600),
      description: block(b.description, DESCRIPTION_CAP),
      logo: line(b.logo, 1000),
      photos: photoLinks(b.photos),
      oldNap: block(b.oldNap),
    };
    if (i.business.length < 2) throw new InputError('Give the business name as it shows on Google.');
    if (i.address.length < 5) throw new InputError('Give the business address.');
    if (i.phone.replace(/\D/g, '').length < 7) throw new InputError('Give the business phone number.');
    if (i.website && !httpUrl(i.website)) throw new InputError('The website should start with https://.');
    return i;
  }
  const i: TrafficIntake = {
    business: line(b.business),
    zips: list(b.zips).filter((z) => /^\d{5}$/.test(z)),
    keywords: list(b.keywords, 25),
    destination: b.destination === 'landing' ? 'landing' : 'gbp',
    url: line(b.url, 1000),
  };
  if (i.business.length < 2) throw new InputError('Give the business name.');
  if (!i.zips.length) throw new InputError('Give at least one five-digit ZIP code to target.');
  if (!i.keywords.length) throw new InputError('Give at least one keyword.');
  if (!httpUrl(i.url)) throw new InputError(i.destination === 'landing' ? 'Give the landing page address, starting with https://.' : 'Give the Google listing’s Maps link, starting with https://.');
  return i;
}

/** The order form as lines of an email. */
export function intakeLines(type: string, i: Record<string, unknown>): string[] {
  const s = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')).trim() || '(not given)';
  if (type === 'aio_package') return [...(i.option ? [`Package: ${s(i.option)}`] : []), `Business: ${s(i.business)}`, `Buyer keywords and prompts: ${s(i.keywords)}`, `Website: ${s(i.website)}`, `Notes: ${s(i.notes)}`];
  if (type === 'consultation') return [`About: ${s(i.business)}`, CONSULT_BOOKING_URL ? 'Time: booked by the buyer on the calendar page' : `Preferred times: ${s(i.times)}`, `Notes: ${s(i.notes)}`];
  if (type === 'citation_sync') {
    const photos = Array.isArray(i.photos) ? i.photos.map((p) => String(p ?? '').trim()).filter(Boolean) : [];
    return [
      `Business: ${s(i.business)}`,
      `Address: ${s(i.address)}`,
      `Phone: ${s(i.phone)}`,
      `Website: ${s(i.website)}`,
      `Category: ${s(i.category)}`,
      `Hours: ${s(i.hours)}`,
      `Description: ${s(i.description)}`,
      `Logo: ${s(i.logo)}`,
      ...(photos.length ? photos.map((p, n) => `Photo ${n + 1}: ${p}`) : ['Photos: (not given)']),
      `Existing listings or old NAP variations to watch for during audit: ${s(i.oldNap)}`,
    ];
  }
  return [...(i.option ? [`Package: ${s(i.option)}`] : []), `Business: ${s(i.business)}`, `ZIP codes: ${s(i.zips)}`, `Keywords: ${s(i.keywords)}`, `Destination: ${i.destination === 'landing' ? 'local landing page' : 'promoted Google listing'}, ${s(i.url)}`];
}
