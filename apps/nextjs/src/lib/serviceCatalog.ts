import { InputError } from '@stakeout/core/grid';

/**
 * The white-label services and their order forms: prices, who can see them, and the checks on
 * what an agency fills in. Kept free of the database so it can be tested on its own.
 */

export type ServiceType = 'citation_sync' | 'apple_maps' | 'traffic_boost' | 'aio_package' | 'consultation';
export type ServiceBilling = 'one_time' | 'monthly';
export const PARTNER_OFFER_VERSION = 'agency_partner_v1';
/** `monthly` describes delivery scope. Recurring billing is a separate, explicit checkout choice. */
export type Option = { key: string; name: string; cents: number; recurringCents?: number; monthly: boolean; resaleLow: number; resaleHigh: number; badge?: string; summary?: string; deliverables: string[] };
/** A service card shows either a short blurb or a list of what is included, each with a note. */
export type Service = { type: ServiceType; name: string; cents: number; monthly: boolean; resale: string; blurb?: string; includes?: { title: string; note: string }[]; options?: Option[]; deliverables?: string[]; sla?: string };
const CTR_SPRINT_SCOPE = [
  '30-day Google Ads campaign with ad spend included: radius and ZIP targeting with intent-matched exact and phrase keywords',
  'Structured campaigns and ad groups with negative keywords',
  'Thompson Sampling testing and reallocation across creative, ad angles, and search targets using observed engagement and conversions',
  'Exclusions, schedules, and tracking setup',
  'Report covering impressions, clicks, CPC, cost per action, top-performing angles, and next steps',
  'Before-and-after real-phone 5G scan and white-label proof report',
];
const AI_LISTING_SCOPE = [
  'AI Search Listing Optimization: Google Business Profile Services and service descriptions',
  'Google Business Profile Products and Offers with clear terms',
  'A fact-based Google Business Profile Business Description',
  'Cover and authentic work photo audit and improvements',
  'Consistent business facts across Google Business Profile and key third-party profiles',
];
const AI_RECOMMENDATION_SCOPE = [
  'Baseline 3-Turn Audit: live captures across Google AI Overviews/AI Mode and ChatGPT for the initial buyer question and two follow-ups',
  '1 AI Discovery & Comparison Hub built around buyer comparison criteria and decision-relevant business attributes',
  'Zero-Drift Entity Lock: consistent verified business facts, service areas, pricing and fee rules, and differentiators across the website and primary listing',
  'GBP & Core Profile Alignment: Services and descriptions, Business Description, Products/Offers, and authentic Cover/Work photos',
  '30-Day Post-Deploy Parity Check: a follow-up 3-turn re-test across Google and ChatGPT with a plain-English readout',
];
const LOCAL_PACK_SCOPE = [
  'Managed local demand campaign for one business location, with ad spend included',
  'Local radius and ZIP targeting aligned to priority services and buyer intent',
  'Campaign testing, exclusions, schedules, and conversion tracking',
  'Monthly real-device local grid scan, search visibility telemetry, and evidence receipts',
  'Monthly performance report with findings and recommended next steps',
];
const FULL_STACK_SCOPE = [
  ...LOCAL_PACK_SCOPE,
  'Entity, content, and source alignment for Google AI Overviews and multi-turn recommendations',
  'Turn 1, Turn 2, and Turn 3 captures showing the initial buyer question and two follow-ups',
  'Coverage across Google, ChatGPT, Claude, Perplexity, and Gemini',
  'Live captures on unrooted 5G Android devices every two weeks',
  'Citation audit, evidence snapshots, and an unbranded executive proof deck connecting findings to next actions',
];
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
  apple_maps: {
    type: 'apple_maps',
    name: 'Apple Maps Listing Setup',
    cents: 9700,
    monthly: false,
    resale: '',
    sla: 'Timing confirmed after intake; Apple publication varies',
    blurb: 'Apple Maps listing setup for one business location. We check for an existing listing, prepare the business details, submit the creation or update, and follow through to a live listing URL and an unbranded handoff report. Pay $97 once; no automatic renewal. A Google Business Profile or previous scan is not required.',
    deliverables: [
      'Existing Apple Maps listing check before creating or updating one business location',
      'Business name, address, phone, website, hours, and primary category prepared from your intake',
      'Listing submission and follow-through; timing confirmed after intake, Apple publication varies',
      'Live Apple Maps listing URL and an unbranded white-label handoff report',
    ],
  },
  traffic_boost: {
    type: 'traffic_boost',
    name: 'Local Pack Demand Engine',
    cents: 29700,
    monthly: true,
    resale: '$600–$900 per location/month',
    sla: 'One business location · Monthly grid scan and telemetry',
    blurb: 'Managed local demand, targeted campaigns, and monthly grid and visibility telemetry for one business location. Choose one month for $297 with no renewal, or monthly auto-renewal for $277. Ad spend is included.',
    options: [
      { key: 'local_pack', name: 'Tier 1', cents: 29700, recurringCents: 27700, monthly: true, resaleLow: 600, resaleHigh: 900, summary: '$297 for one month without renewal, or $277 per month with optional auto-renewal. One business location; ad spend included.', deliverables: [...LOCAL_PACK_SCOPE] },
    ],
  },
  aio_package: {
    type: 'aio_package',
    name: 'Full-Stack AI & Multi-Turn Visibility',
    cents: 79700,
    monthly: true,
    resale: '$1,500–$2,500 per location/month',
    sla: 'One business location · Real-device evidence every two weeks',
    blurb: 'Everything in Local Pack Demand Engine, plus AI Overviews and multi-turn visibility across Google, ChatGPT, Claude, Perplexity, and Gemini. Includes real-device evidence every two weeks, a citation audit, and an executive proof deck. Choose one month for $797 with no renewal, or monthly auto-renewal for $747.',
    deliverables: [...FULL_STACK_SCOPE],
    options: [
      { key: 'full_stack', name: 'Tier 2', cents: 79700, recurringCents: 74700, monthly: true, resaleLow: 1500, resaleHigh: 2500, summary: '$797 for one month without renewal, or $747 per month with optional auto-renewal. Includes Tier 1 for the same business location.', deliverables: [...FULL_STACK_SCOPE] },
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
/** Controls new sales only. Keep the full catalog for existing orders; set a flag to true to restore an offer. */
export const SERVICE_AVAILABILITY: Record<ServiceType, boolean> = {
  citation_sync: false,
  apple_maps: false,
  traffic_boost: true,
  aio_package: true,
  consultation: true,
};
export function isServiceAvailable(type: ServiceType): boolean {
  return SERVICE_AVAILABILITY[type] === true;
}
export function availableServices(): Service[] {
  return Object.values(SERVICES).filter((service) => isServiceAvailable(service.type));
}
/** Where a paid consultation is booked (the host's Calendly page), shown only after payment. Were it empty, the order form would ask for preferred times. */
export const CONSULT_BOOKING_URL = 'https://calendly.com/brock-misner/1hr-paid-consultation';

/** The option an order is for: the one named, which a service with options must have. Null for a service sold one way. */
export function optionOf(svc: Service, key: unknown): Option | null {
  if (!svc.options) return null;
  const o = svc.options.find((x) => x.key === key);
  if (!o) throw new InputError('Pick a package first.');
  return o;
}
export const isService = (v: unknown): v is ServiceType => v === 'citation_sync' || v === 'apple_maps' || v === 'traffic_boost' || v === 'aio_package' || v === 'consultation';
/** awaiting_payment is never shown: it is a checkout that was opened and not (yet) paid. */
export const STATUSES = ['awaiting_payment', 'intake_submitted', 'live', 'completed', 'paused'] as const;
export type Status = (typeof STATUSES)[number];

/** Open to every signed-in account (launched 3 Dec 2026); a closed account is refused. */
export const servicesOpen = (u: { role: string } | null | undefined) => Boolean(u && u.role !== 'BLOCKED');
export function servicesGate(u: { role: string } | null | undefined) {
  if (!u) throw new InputError('Sign in required.', 401);
  if (!servicesOpen(u)) throw new InputError('Partner Services is not open on this account yet.', 403);
}

export const line = (v: unknown, max = 300) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const block = (v: unknown, max = 3000) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');
const list = (v: unknown, max = 40) => [...new Set((Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n]/) : []).map((x) => line(x, 120)).filter(Boolean))].slice(0, max);
export const httpUrl = (v: string) => /^https?:\/\/\S+$/i.test(v);

export type CitationIntake = { business: string; address: string; phone: string; website: string; category: string; hours: string; description: string; logo: string; photos: string[]; oldNap: string };
export type AppleIntake = { business: string; address: string; phone: string; category: string; website: string; hours: string; existingAppleUrl: string; notes: string; logo: string; photos: string[] };
export type TrafficIntake = { business: string; zips: string[]; keywords: string[]; destination: 'gbp' | 'landing'; url: string };
export type AioIntake = {
  business: string; keywords: string[]; website: string; notes: string;
  zips: string[]; destination: 'gbp' | 'landing'; url: string;
  phone: string; dispatchPhone: string; address: string; priorityMarkets: string[];
  priorityServices: string; moneyPages: string[]; gbpUrl: string; profileLinks: string[];
  accessNotes: string; hours: string; dispatchModel: string; pricingRules: string;
  responseCapacity: string; offers: string; differentiators: string; exclusions: string;
  assetFolder: string;
};
export type ConsultIntake = { business: string; times: string; notes: string };

/** The agreed scope stored with a new order; later catalog edits must not rename a paid purchase. */
export type ServiceOrderTerms = { name: string; delivery: string; billing: ServiceBilling | 'unknown'; profileOptimization: boolean; monthly: boolean; scope?: string[]; offerVersion?: string; unitCents?: number };
export function newServiceOrderTerms(svc: Service, option: Option | null, billing: ServiceBilling = 'one_time'): ServiceOrderTerms {
  const partner = svc.type === 'traffic_boost' || svc.type === 'aio_package';
  if (billing === 'monthly' && (!partner || !option?.recurringCents)) throw new InputError('Monthly auto-renewal is not offered for this service.');
  return {
    name: svc.name + (option ? ' · ' + option.name : ''),
    delivery: partner ? 'one month of delivery for one business location' : svc.type === 'consultation' ? 'one-hour consultation' : svc.type === 'citation_sync' ? 'one citation build' : 'Apple Maps listing setup for one business location; timing confirmed after intake, Apple publication varies',
    billing,
    profileOptimization: false,
    monthly: option ? option.monthly : svc.monthly,
    scope: [...(option?.deliverables ?? svc.deliverables ?? svc.includes?.map((x) => x.title + ': ' + x.note) ?? [])],
    ...(partner ? { offerVersion: PARTNER_OFFER_VERSION, unitCents: billing === 'monthly' ? option!.recurringCents! : option?.cents ?? svc.cents } : {}),
  };
}

/** Historical prices remain the order row's cents; retired package names are display-only. */
export function serviceOrderTerms(type: string, intake: Record<string, unknown> | null | undefined): ServiceOrderTerms {
  const stored = intake?.orderTerms as Partial<ServiceOrderTerms> | undefined;
  if (stored && (stored.billing === 'one_time' || stored.billing === 'monthly') && typeof stored.name === 'string' && typeof stored.delivery === 'string' && typeof stored.profileOptimization === 'boolean' && typeof stored.monthly === 'boolean' && (stored.scope === undefined || Array.isArray(stored.scope) && stored.scope.every((x) => typeof x === 'string'))) return stored as ServiceOrderTerms;
  const svc = isService(type) ? SERVICES[type] : null;
  if (type === 'traffic_boost' && ['starter', 'growth', 'dominate'].includes(String(intake?.option))) {
    const legacyName: Record<string, string> = { starter: 'Starter', growth: 'Growth', dominate: 'Dominate' };
    return { name: 'Google Ads CTR Traffic Campaign · ' + legacyName[String(intake?.option)], delivery: 'one month of campaign delivery', billing: 'unknown', profileOptimization: false, monthly: true };
  }
  if (type === 'traffic_boost' && intake?.option === 'optimized') return { name: 'CTR Visibility Booster — 30-Day Sprint · Sprint + AI Search Listing Optimization', delivery: '30-day sprint', billing: 'unknown', profileOptimization: true, monthly: true };
  if (type === 'aio_package') {
    if (intake?.option === 'core') return { name: 'Multi-Platform AI Recommendation Sprint · Core Entity & Discovery Sprint', delivery: '7–10 business days after complete intake and access, plus a 30-day post-deploy re-test', billing: 'unknown', profileOptimization: false, monthly: false };
    const legacyNames: Record<string, string> = { monthly: 'One-Month Package', sprint: '30-Day Setup Sprint' };
    const option = String(intake?.option ?? '');
    return {
      name: 'AI Overviews Recommendation Package' + (legacyNames[option] ? ' · ' + legacyNames[option] : ''),
      delivery: option === 'sprint' ? '30-day setup sprint' : 'one month of delivery',
      billing: 'unknown', profileOptimization: false, monthly: option !== 'sprint',
    };
  }
  if (!svc) return { name: type, delivery: 'the ordered service', billing: 'unknown', profileOptimization: false, monthly: false };
  // Older orders lack an agreed billing snapshot; they may predate one-time-only checkout.
  const { scope: _currentScope, ...legacy } = newServiceOrderTerms(svc, svc.options?.find((o) => o.key === intake?.option) ?? null);
  return { ...legacy, billing: 'unknown' };
}

export function serviceOrderSummary(terms: ServiceOrderTerms): string[] {
  return [
    'Delivery: ' + terms.delivery + '.',
    terms.billing === 'one_time' ? 'Payment: paid once; no automatic renewal.' : terms.billing === 'monthly' ? 'Payment: renews automatically each month until canceled; cancellation takes effect at the end of the paid billing period.' : 'Payment: original purchase terms apply.',
    ...(terms.profileOptimization ? ['Included add-on: AI Search Listing Optimization — one-time Google Business Profile optimization for AI Overviews and AI search.'] : []),
    ...(terms.scope ?? []).map((item) => 'Included: ' + item),
  ];
}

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

/** Links are stored for the fulfillment team, never fetched by the order endpoint. */
function intakeLink(raw: unknown, label: string): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return '';
  if (value.length > 2000) throw new InputError(`${label} is too long. Use a link under 2,000 characters.`);
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || /\s/.test(value)) throw new Error('Invalid web link');
  } catch {
    throw new InputError(`${label} should be a website link starting with https://, without a username or password.`);
  }
  return value;
}

function intakeLinks(raw: unknown, label: string, max: number): string[] {
  const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/\r?\n/) : [];
  const links = [...new Set(values.map((value) => intakeLink(value, label)).filter(Boolean))];
  if (links.length > max) throw new InputError(`Give up to ${max} ${label.toLowerCase()} links.`);
  return links;
}

/** The order form, checked and tidied. */
export function intakeOf(type: ServiceType, raw: unknown): CitationIntake | AppleIntake | TrafficIntake | AioIntake | ConsultIntake {
  const b = (raw ?? {}) as Record<string, unknown>;
  if (type === 'apple_maps') {
    const i: AppleIntake = {
      business: line(b.business), address: line(b.address, 400), phone: line(b.phone, 60), category: line(b.category, 120),
      website: intakeLink(b.website, 'The website'), hours: block(b.hours, 600),
      existingAppleUrl: intakeLink(b.existingAppleUrl, 'The existing Apple Maps listing'), notes: block(b.notes, 1500),
      logo: intakeLink(b.logo, 'The logo'), photos: photoLinks(b.photos),
    };
    if (i.business.length < 2) throw new InputError('Give the business name.');
    if (i.address.length < 5) throw new InputError('Give the business address.');
    if (i.phone.replace(/\D/g, '').length < 7) throw new InputError('Give the business phone number.');
    if (i.category.length < 2) throw new InputError('Give the primary business category.');
    return i;
  }
  if (type === 'aio_package') {
    const i: AioIntake = {
      business: line(b.business), keywords: list(b.keywords, 25), website: intakeLink(b.website, 'The website'), notes: block(b.notes, 1500),
      zips: list(b.zips).filter((z) => /^\d{5}$/.test(z)), destination: b.destination === 'landing' ? 'landing' : 'gbp', url: intakeLink(b.url, 'The campaign destination'),
      phone: line(b.phone, 60), dispatchPhone: line(b.dispatchPhone, 60), address: line(b.address, 400),
      priorityMarkets: list(b.priorityMarkets, 10), priorityServices: block(b.priorityServices, 1200),
      moneyPages: intakeLinks(b.moneyPages, 'Target page', 10), gbpUrl: intakeLink(b.gbpUrl, 'The Google Business Profile link'),
      profileLinks: intakeLinks(b.profileLinks, 'Directory profile', 20), accessNotes: block(b.accessNotes, 1200),
      hours: block(b.hours, 600), dispatchModel: block(b.dispatchModel, 1000), pricingRules: block(b.pricingRules, 2000),
      responseCapacity: block(b.responseCapacity, 1500), offers: block(b.offers, 1500),
      differentiators: block(b.differentiators, 1500), exclusions: block(b.exclusions, 1500),
      assetFolder: intakeLink(b.assetFolder, 'The photo and proof folder link'),
    };
    if (i.business.length < 2) throw new InputError('Give the business name.');
    if (!i.keywords.length) throw new InputError('Give at least one buyer keyword or prompt.');
    if (i.phone && i.phone.replace(/\D/g, '').length < 7) throw new InputError('Give a valid primary phone number, or leave it blank for follow-up.');
    if (i.dispatchPhone && i.dispatchPhone.replace(/\D/g, '').length < 7) throw new InputError('Give a valid after-hours or dispatch number, or leave it blank for follow-up.');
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
  if (type === 'apple_maps') {
    const photos = Array.isArray(i.photos) ? i.photos.map((p) => String(p ?? '').trim()).filter(Boolean) : [];
    return [
      'Location scope: one business location',
      `Business: ${s(i.business)}`, `Address: ${s(i.address)}`, `Phone: ${s(i.phone)}`,
      `Primary category: ${s(i.category)}`, `Website: ${s(i.website)}`, `Hours: ${s(i.hours)}`,
      `Existing Apple Maps listing to check before creating or updating: ${s(i.existingAppleUrl)}`,
      `Notes: ${s(i.notes)}`,
      ...(i.logo ? [`Optional logo reference: ${s(i.logo)}`] : []),
      ...photos.map((p, n) => `Optional photo reference ${n + 1}: ${p}`),
    ];
  }
  if (type === 'aio_package') return [
    ...(i.option ? [`Package: ${s(i.option)}`] : []),
    `Business: ${s(i.business)}`,
    `Buyer keywords and prompts: ${s(i.keywords)}`,
    ...(Array.isArray(i.zips) && i.zips.length ? [`Campaign ZIP codes: ${s(i.zips)}`] : []),
    ...(i.url ? [`Campaign destination: ${i.destination === 'landing' ? 'local landing page' : 'Google listing'}, ${s(i.url)}`] : []),
    `Primary phone: ${s(i.phone)}`,
    `After-hours / dispatch phone: ${s(i.dispatchPhone)}`,
    `Street address: ${s(i.address)}`,
    `Priority ZIP codes / cities: ${s(i.priorityMarkets)}`,
    `Priority services: ${s(i.priorityServices)}`,
    `Website: ${s(i.website)}`,
    `Target money pages: ${s(i.moneyPages)}`,
    `Google Business Profile: ${s(i.gbpUrl)}`,
    `Directory and review profiles: ${s(i.profileLinks)}`,
    `Manager access / access coordination: ${s(i.accessNotes)}`,
    `Hours: ${s(i.hours)}`,
    `After-hours / dispatch model: ${s(i.dispatchModel)}`,
    `Pricing and fee rules: ${s(i.pricingRules)}`,
    `Response time and capacity: ${s(i.responseCapacity)}`,
    `Current offers: ${s(i.offers)}`,
    `Top reasons customers choose the business: ${s(i.differentiators)}`,
    `Hard exclusions: ${s(i.exclusions)}`,
    `Photos and proof folder: ${s(i.assetFolder)}`,
    `Notes: ${s(i.notes)}`,
  ];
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
