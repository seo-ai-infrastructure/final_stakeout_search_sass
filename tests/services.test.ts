import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SERVICES, SERVICE_AVAILABILITY, PARTNER_OFFER_VERSION, availableServices, isServiceAvailable, intakeLines, intakeOf, isService, optionOf, pickPhotos, servicesGate, servicesOpen, newServiceOrderTerms, serviceOrderTerms, serviceOrderSummary, type AioIntake, type AppleIntake, type ServiceOrderTerms } from '../apps/nextjs/src/lib/serviceCatalog';

// Historical checkout snapshots are independent of the current sale catalog. Retired
// option keys must remain readable without making them purchasable again.
const LEGACY_STARTER_TERMS: ServiceOrderTerms = {
  name: 'CTR Visibility Booster — 30-Day Sprint · 30-Day Sprint',
  delivery: '30-day sprint', billing: 'one_time', profileOptimization: false, monthly: true,
  scope: [
    '30-day Google Ads campaign with ad spend included: radius and ZIP targeting with intent-matched exact and phrase keywords',
    'Structured campaigns and ad groups with negative keywords',
    'Thompson Sampling testing and reallocation across creative, ad angles, and search targets using observed engagement and conversions',
    'Exclusions, schedules, and tracking setup',
    'Report covering impressions, clicks, CPC, cost per action, top-performing angles, and next steps',
    'Before-and-after real-phone 5G scan and white-label proof report',
  ],
};
const LEGACY_OPTIMIZED_TERMS: ServiceOrderTerms = {
  name: 'CTR Visibility Booster — 30-Day Sprint · Sprint + AI Search Listing Optimization',
  delivery: '30-day sprint', billing: 'one_time', profileOptimization: true, monthly: true,
  scope: [
    ...LEGACY_STARTER_TERMS.scope!,
    'AI Search Listing Optimization: Google Business Profile Services and service descriptions',
    'Google Business Profile Products and Offers with clear terms',
    'A fact-based Google Business Profile Business Description',
    'Cover and authentic work photo audit and improvements',
    'Consistent business facts across Google Business Profile and key third-party profiles',
  ],
};
const LEGACY_CORE_TERMS: ServiceOrderTerms = {
  name: 'Multi-Platform AI Recommendation Sprint · Core Entity & Discovery Sprint',
  delivery: '7–10 business days after complete intake and access, plus a 30-day post-deploy re-test',
  billing: 'one_time', profileOptimization: false, monthly: false,
  scope: [
    'Baseline 3-Turn Audit: live captures across Google AI Overviews/AI Mode and ChatGPT for the initial buyer question and two follow-ups',
    '1 AI Discovery & Comparison Hub built around buyer comparison criteria and decision-relevant business attributes',
    'Zero-Drift Entity Lock: consistent verified business facts, service areas, pricing and fee rules, and differentiators across the website and primary listing',
    'GBP & Core Profile Alignment: Services and descriptions, Business Description, Products/Offers, and authentic Cover/Work photos',
    '30-Day Post-Deploy Parity Check: a follow-up 3-turn re-test across Google and ChatGPT with a plain-English readout',
  ],
};

test('services availability: both partner tiers and consultation are sold while Apple Maps and citations remain hidden', () => {
  assert.deepEqual(availableServices().map((service) => service.type), ['traffic_boost', 'aio_package', 'consultation']);
  for (const type of ['citation_sync', 'apple_maps'] as const) {
    assert.equal(SERVICE_AVAILABILITY[type], false);
    assert.equal(isServiceAvailable(type), false);
    assert.equal(isService(type), true, 'temporarily hidden services remain valid historical service types');
    assert.equal(SERVICES[type].type, type);
  }
  for (const type of ['traffic_boost', 'aio_package', 'consultation'] as const) assert.equal(isServiceAvailable(type), true);
  assert.doesNotMatch(JSON.stringify(availableServices()), /\bCTR\b|white[ -]label|30-Day Sprint|Discovery & Comparison Hub/i, 'new sale copy must not expose the retired positioning');
});

test('services: wholesale services are open to signed-in accounts, including free accounts', () => {
  assert.deepEqual([SERVICES.citation_sync.cents, SERVICES.citation_sync.monthly], [19700, false], '$197 once');
  assert.equal(SERVICES.citation_sync.name, 'Niche & Geo-Targeted Citations (100 Listings)');
  assert.deepEqual(
    SERVICES.citation_sync.includes?.map((x) => x.title),
    ['Pre-Build Citation Audit & Existing Listing Check', '100 Manual High-Authority, Niche & Local Directory Submissions', 'Indexing Pass Included', 'Unbranded White-Label Report + Full Account Logins'],
    'the four things the build delivers, in order',
  );
  assert.deepEqual([SERVICES.traffic_boost.cents, SERVICES.traffic_boost.monthly], [29700, true], '$297 base price covers one month; renewal is an explicit separate choice');
  assert.equal(isService('citation_sync'), true);
  assert.equal(isService('ads'), false);
  assert.equal(servicesOpen({ role: 'ADMIN' }), true);
  assert.equal(servicesOpen({ role: 'AGENCY' }), true, 'open to every account');
  assert.equal(servicesOpen(null), false);
  assert.equal(servicesOpen(undefined), false);
  assert.equal(servicesOpen({ role: 'BLOCKED' }), false);
  assert.throws(() => servicesGate(null), (e: any) => e.status === 401);
  assert.throws(() => servicesGate({ role: 'BLOCKED' }), (e: any) => e.status === 403);
});

test('services: the citation order form needs the name, address and phone', () => {
  const ok = intakeOf('citation_sync', { business: '  Stuart’s   Plumbing ', address: '3233 US-98, Lakeland, FL 33803', phone: '(863) 877-3108', website: 'https://stuartsplumbing.com', oldNap: 'Old: 123 Main St\nDupes: Stuarts Plumbing LLC' });
  assert.equal((ok as { business: string }).business, 'Stuart’s Plumbing', 'spaces tidied');
  assert.match((ok as { oldNap: string }).oldNap, /\n/, 'the notes keep their lines');
  assert.throws(() => intakeOf('citation_sync', { business: 'Stuart’s Plumbing', address: '3233 US-98', phone: '12' }), /phone number/);
  assert.throws(() => intakeOf('citation_sync', { business: 'Stuart’s Plumbing', address: '3233 US-98', phone: '8638773108', website: 'stuarts.com' }), /https/);
  const lines = intakeLines('citation_sync', ok as Record<string, unknown>);
  assert.ok(lines.includes('Phone: (863) 877-3108') && lines.includes('Category: (not given)'));
  assert.ok(lines.some((x) => x.startsWith('Existing listings or old NAP variations to watch for during audit: Old: 123 Main St')), 'the audit notes reach the order email under the new label');
  assert.ok(lines.includes('Description: (not given)') && lines.includes('Photos: (not given)'), 'both are optional');
});

test('Apple Maps: $97 buys one location once with a saved fulfillment scope', () => {
  const service = SERVICES.apple_maps;
  assert.equal(isService('apple_maps'), true);
  assert.equal(service.name, 'Apple Maps Listing Setup');
  assert.deepEqual([service.cents, service.monthly], [9700, false]);
  assert.equal(optionOf(service, undefined), null);
  const terms = newServiceOrderTerms(service, null);
  assert.equal(terms.billing, 'one_time');
  assert.equal(terms.monthly, false);
  assert.match(terms.delivery, /one business location/);
  assert.match(terms.delivery, /timing confirmed after intake, Apple publication varies/);
  assert.ok(terms.scope?.some((s) => /Existing Apple Maps listing check/.test(s)));
  assert.ok(terms.scope?.some((s) => /Live Apple Maps listing URL/.test(s)));
  assert.match(serviceOrderSummary(terms).join('\n'), /paid once; no automatic renewal/);
  assert.deepEqual(serviceOrderTerms('apple_maps', { orderTerms: terms }), terms);
  assert.doesNotMatch(JSON.stringify(service), /guaranteed|2[–-]3 days|owns.*logins|Apple ID/i);
});

test('Apple Maps intake: a new business needs no Google listing, scan, or account credentials', () => {
  const base = { business: '  New   Plumbing ', address: '123 Example Street, Lakeland, FL 33801', phone: '(863) 555-0100', category: 'Plumber' };
  const checked = intakeOf('apple_maps', base) as AppleIntake;
  assert.equal(checked.business, 'New Plumbing');
  assert.equal(checked.website, '');
  assert.equal(checked.existingAppleUrl, '');
  assert.equal(checked.logo, '');
  assert.deepEqual(checked.photos, []);
  for (const [field, message] of [['business', /business name/], ['address', /business address/], ['phone', /phone number/], ['category', /business category/]] as const) {
    assert.throws(() => intakeOf('apple_maps', { ...base, [field]: '' }), message);
  }
  const full = intakeOf('apple_maps', {
    ...base, website: 'https://example.com', hours: 'Mon–Fri 08:00–18:00\nSat 09:00–12:00',
    existingAppleUrl: 'https://maps.apple.com/?address=123+Example+Street', notes: 'Check the previous trading name before creating a listing.',
    logo: 'https://example.com/logo.png', photos: ['https://example.com/storefront.jpg'],
  }) as AppleIntake;
  const rendered = intakeLines('apple_maps', full as unknown as Record<string, unknown>).join('\n');
  for (const value of Object.values(full)) assert.ok(rendered.includes(Array.isArray(value) ? value.join(', ') : value));
  assert.match(rendered, /check before creating or updating/);
  assert.match(rendered, /Location scope: one business location/);
  assert.equal((intakeOf('apple_maps', { ...base, notes: 'x'.repeat(2000) }) as AppleIntake).notes.length, 1500);
  for (const field of ['website', 'existingAppleUrl', 'logo']) {
    assert.throws(() => intakeOf('apple_maps', { ...base, [field]: 'javascript:alert(1)' }), /https/);
    assert.throws(() => intakeOf('apple_maps', { ...base, [field]: 'https://user:password@example.com' }), /password/);
  }
});

test('services: the citation order form takes a description and up to ten photo links', () => {
  const base = { business: 'Stuart’s Plumbing', address: '3233 US-98, Lakeland, FL 33803', phone: '8638773108' };
  const a = 'https://lh3.googleusercontent.com/p/AF1QipA';
  const b = 'https://stuartsplumbing.com/img/van.jpg';
  const ok = intakeOf('citation_sync', { ...base, description: '  Family-run plumbers in Lakeland.\nWater heaters and drains.  ', photos: [a, ` ${b} `, a, ''] }) as { description: string; photos: string[] };
  assert.equal(ok.description, 'Family-run plumbers in Lakeland.\nWater heaters and drains.', 'trimmed, lines kept');
  assert.deepEqual(ok.photos, [a, b], 'tidied, once each');
  assert.deepEqual(
    intakeLines('citation_sync', ok as unknown as Record<string, unknown>).filter((x) => x.startsWith('Photo')),
    [`Photo 1: ${a}`, `Photo 2: ${b}`],
    'one line per photo, so each link can be opened',
  );
  assert.throws(() => intakeOf('citation_sync', { ...base, photos: ['http://stuartsplumbing.com/van.jpg'] }), /https/);
  assert.throws(() => intakeOf('citation_sync', { ...base, photos: ['https://localhost/van.jpg'] }), /https/);
  assert.throws(() => intakeOf('citation_sync', { ...base, photos: Array.from({ length: 11 }, (_, n) => `${b}?n=${n}`) }), /up to 10/);
  assert.equal((intakeOf('citation_sync', { ...base, description: 'x'.repeat(2500) }) as { description: string }).description.length, 2000);
});

test('services: the photos taken from the Google listing', () => {
  const m = (url: string, category: string, createTime: string, mediaFormat = 'PHOTO') => ({ googleUrl: url, thumbnailUrl: url + '=s200', locationAssociation: { category }, createTime, mediaFormat });
  const items = [
    m('https://lh3.googleusercontent.com/old', 'ADDITIONAL', '2024-01-01T00:00:00Z'),
    m('https://lh3.googleusercontent.com/logo', 'LOGO', '2026-01-01T00:00:00Z'),
    m('https://lh3.googleusercontent.com/profile', 'PROFILE', '2026-02-01T00:00:00Z'),
    m('https://lh3.googleusercontent.com/new', 'EXTERIOR', '2026-03-01T00:00:00Z'),
    m('https://lh3.googleusercontent.com/cover', 'COVER', '2023-05-01T00:00:00Z'),
    m('https://lh3.googleusercontent.com/clip', 'ADDITIONAL', '2026-04-01T00:00:00Z', 'VIDEO'),
    { locationAssociation: { category: 'ADDITIONAL' } },
  ];
  assert.deepEqual(
    pickPhotos(items, 'https://lh3.googleusercontent.com/profile').map((p) => p.url.split('/').pop()),
    ['cover', 'new', 'old'],
    'cover first, then newest; no logo, no picture already used as the logo, no video',
  );
  assert.equal(pickPhotos(items, null).find((p) => p.url.endsWith('profile'))?.thumb, 'https://lh3.googleusercontent.com/profile=s200', 'a profile picture that is not the logo counts, with its thumbnail');
  const many = Array.from({ length: 14 }, (_, n) => m(`https://lh3.googleusercontent.com/p${n}`, 'ADDITIONAL', `2026-01-${String(n + 1).padStart(2, '0')}T00:00:00Z`));
  assert.equal(pickPhotos(many, null).length, 10, 'ten at most');
});

test('services: the traffic order form needs ZIP codes, keywords and where the ads go', () => {
  const ok = intakeOf('traffic_boost', { business: 'Stuart’s Plumbing', zips: '33801, 33803,33801, 3380', keywords: ['emergency plumber near me', ' water heater repair '], destination: 'gbp', url: 'https://www.google.com/maps/place/?q=place_id:abc' });
  assert.deepEqual((ok as { zips: string[] }).zips, ['33801', '33803'], 'five-digit, once each');
  assert.deepEqual((ok as { keywords: string[] }).keywords, ['emergency plumber near me', 'water heater repair']);
  assert.throws(() => intakeOf('traffic_boost', { business: 'X Co', zips: '', keywords: 'a', url: 'https://x.com' }), /ZIP/);
  assert.throws(() => intakeOf('traffic_boost', { business: 'X Co', zips: '33801', keywords: 'plumber', destination: 'landing', url: 'x.com' }), /landing page/);
  assert.ok(intakeLines('traffic_boost', ok as Record<string, unknown>).includes('ZIP codes: 33801, 33803'));
});

test('partner catalog: approved one-month and optional recurring prices, resale ranges, and current option keys', () => {
  assert.deepEqual(SERVICES.traffic_boost.options?.map((o) => [o.key, o.cents, o.recurringCents, o.monthly]), [['local_pack', 29700, 27700, true]]);
  assert.deepEqual(SERVICES.aio_package.options?.map((o) => [o.key, o.cents, o.recurringCents, o.monthly]), [['full_stack', 79700, 74700, true]]);
  assert.equal(SERVICES.traffic_boost.name, 'Local Pack Demand Engine');
  assert.equal(SERVICES.aio_package.name, 'Full-Stack AI & Multi-Turn Visibility');
  assert.deepEqual([SERVICES.aio_package.cents, SERVICES.aio_package.monthly], [79700, true]);
  assert.deepEqual([SERVICES.consultation.cents, SERVICES.consultation.monthly], [49700, false]);
  const local = optionOf(SERVICES.traffic_boost, 'local_pack')!;
  const full = optionOf(SERVICES.aio_package, 'full_stack')!;
  assert.deepEqual([local.resaleLow, local.resaleHigh], [600, 900]);
  assert.deepEqual([full.resaleLow, full.resaleHigh], [1500, 2500]);
  assert.equal(local.cents - local.recurringCents!, 2000, '$20 discount requires the recurring choice');
  assert.equal(full.cents - full.recurringCents!, 5000, '$50 discount requires the recurring choice');
  for (const retired of ['starter', 'optimized', 'growth', 'dominate', 'nope', undefined]) assert.throws(() => optionOf(SERVICES.traffic_boost, retired), /package/);
  for (const retired of ['core', 'monthly', 'sprint', undefined]) assert.throws(() => optionOf(SERVICES.aio_package, retired), /package/);
  assert.equal(optionOf(SERVICES.citation_sync, undefined), null);
  assert.ok(isService('aio_package') && isService('consultation'));
  assert.throws(() => intakeOf('aio_package', { business: 'X Co', keywords: '' }), /keyword/);
  assert.deepEqual((intakeOf('aio_package', { business: 'X Co', keywords: 'a, b' }) as { keywords: string[] }).keywords, ['a', 'b']);
  // The time is picked on the calendar page after payment, so the form asks for none.
  assert.ok(intakeLines('consultation', intakeOf('consultation', { times: '' }) as Record<string, unknown>).includes('Time: booked by the buyer on the calendar page'));
});

test('full-stack intake: local execution targets, business facts, access coordination and proof links reach fulfillment', () => {
  const input = {
    business: '  Example   Plumbing ', keywords: 'water heater repair, emergency plumber', website: 'https://example.com', notes: 'Approval contact: Taylor',
    zips: '33801, 33803, 33801, 3380, abcde', destination: 'landing', url: 'https://example.com/emergency',
    phone: '(863) 555-0100', dispatchPhone: '+1 863 555 0101', address: '123 Example Avenue, Lakeland, FL 33801',
    priorityMarkets: '33801, Lakeland Highlands, 33801', priorityServices: 'Water heater replacement\nEmergency leak repair',
    moneyPages: 'https://example.com/water-heaters\nhttps://example.com/emergency\nhttps://example.com/water-heaters',
    gbpUrl: 'https://maps.google.com/?cid=123', profileLinks: ['https://www.yelp.com/biz/example-plumbing', 'https://exampledirectory.com/business/example-plumbing'],
    accessNotes: 'Manager invitation will come from the owner.', hours: 'Mon–Fri 08:00–18:00', dispatchModel: 'After-hours answering service; licensed on-call team.',
    pricingRules: '$89 diagnostic; credited toward an approved repair.', responseCapacity: 'Two-hour arrival target when a technician is available.',
    offers: 'Written quotes for planned replacements.', differentiators: 'Owner-led team; 20 years in business; 2-year labor warranty.',
    exclusions: 'No septic systems or commercial towers.', assetFolder: 'https://drive.google.com/drive/folders/example',
  };
  const checked = intakeOf('aio_package', input) as AioIntake;
  assert.equal(checked.business, 'Example Plumbing');
  assert.deepEqual(checked.zips, ['33801', '33803'], 'local targeting is deduplicated and limited to valid ZIP codes');
  assert.equal(checked.destination, 'landing');
  assert.equal(checked.url, input.url);
  assert.deepEqual(checked.priorityMarkets, ['33801', 'Lakeland Highlands']);
  assert.deepEqual(checked.moneyPages, ['https://example.com/water-heaters', 'https://example.com/emergency']);
  assert.equal(checked.priorityServices, input.priorityServices, 'multiline business facts stay readable');
  const rendered = intakeLines('aio_package', checked as unknown as Record<string, unknown>).join('\n');
  for (const [field, value] of Object.entries(checked)) {
    const expected = field === 'destination' ? 'local landing page' : Array.isArray(value) ? value.join(', ') : value;
    assert.ok(rendered.includes(expected), `fulfillment brief keeps ${expected}`);
  }
  assert.match(rendered, /Campaign ZIP codes: 33801, 33803/);
  assert.match(rendered, /Campaign destination: local landing page, https:\/\/example.com\/emergency/);
  const minimal = intakeOf('aio_package', { business: 'Example Plumbing', keywords: ['plumber'] }) as AioIntake;
  assert.equal(minimal.phone, '');
  assert.deepEqual(minimal.profileLinks, []);
  assert.deepEqual(minimal.zips, [], 'old AI intake without a local campaign remains readable');
  assert.equal(minimal.destination, 'gbp');
  assert.equal(minimal.url, '');
  assert.doesNotMatch(intakeLines('aio_package', minimal as unknown as Record<string, unknown>).join('\n'), /Campaign ZIP codes|Campaign destination/);
  assert.ok(intakeLines('aio_package', { business: 'Older order', keywords: ['plumber'], website: '', notes: 'Legacy notes' }).includes('Notes: Legacy notes'), 'older intake shapes still display');
});

test('AI recommendation intake: supplied links and phone numbers are validated and text is bounded', () => {
  const base = { business: 'Example Plumbing', keywords: ['plumber'] };
  for (const field of ['website', 'gbpUrl', 'assetFolder', 'url']) {
    assert.throws(() => intakeOf('aio_package', { ...base, [field]: 'javascript:alert(1)' }), /https/);
    assert.throws(() => intakeOf('aio_package', { ...base, [field]: 'https://name:password@example.com' }), /password/);
    assert.throws(() => intakeOf('aio_package', { ...base, [field]: 'https://example.com/' + 'x'.repeat(2000) }), /too long/);
  }
  assert.throws(() => intakeOf('aio_package', { ...base, moneyPages: ['https://example.com', 'not a URL'] }), /https/);
  assert.throws(() => intakeOf('aio_package', { ...base, profileLinks: Array.from({ length: 21 }, (_, n) => `https://example.com/profile-${n}`) }), /up to 20/);
  assert.throws(() => intakeOf('aio_package', { ...base, phone: '123' }), /primary phone/);
  assert.throws(() => intakeOf('aio_package', { ...base, dispatchPhone: '123' }), /dispatch number/);
  const checked = intakeOf('aio_package', { ...base, accessNotes: 'x'.repeat(2000), pricingRules: 'x'.repeat(3000), priorityMarkets: Array.from({ length: 12 }, (_, n) => `City ${n}`) }) as AioIntake;
  assert.equal(checked.accessNotes.length, 1200);
  assert.equal(checked.pricingRules.length, 2000);
  assert.equal(checked.priorityMarkets.length, 10);
});

test('partner terms: one-month purchases are the default and recurring purchases save the agreed price and renewal scope', () => {
  assert.equal(PARTNER_OFFER_VERSION, 'agency_partner_v1');
  for (const [type, key, cents, recurringCents, name] of [
    ['traffic_boost', 'local_pack', 29700, 27700, 'Local Pack Demand Engine · Tier 1'],
    ['aio_package', 'full_stack', 79700, 74700, 'Full-Stack AI & Multi-Turn Visibility · Tier 2'],
  ] as const) {
    const service = SERVICES[type];
    const option = optionOf(service, key)!;
    const once = newServiceOrderTerms(service, option);
    assert.equal(once.name, name);
    assert.equal(once.billing, 'one_time', 'recurring delivery must not opt the buyer into recurring charges');
    assert.equal(once.monthly, true);
    assert.equal(once.unitCents, cents);
    assert.equal(once.offerVersion, PARTNER_OFFER_VERSION);
    assert.equal(once.delivery, 'one month of delivery for one business location');
    assert.equal(once.profileOptimization, false, 'the retired $100 add-on is not attached to the new tiers');
    assert.deepEqual(once.scope, option.deliverables);
    assert.notEqual(once.scope, option.deliverables, 'the agreed scope is a snapshot, not the live catalog array');
    assert.deepEqual(newServiceOrderTerms(service, option, 'one_time'), once);
    assert.match(serviceOrderSummary(once).join('\n'), /paid once; no automatic renewal/);
    assert.deepEqual(serviceOrderTerms(type, { option: key, orderTerms: once }), once);

    const monthly = newServiceOrderTerms(service, option, 'monthly');
    assert.equal(monthly.billing, 'monthly');
    assert.equal(monthly.unitCents, recurringCents);
    assert.equal(monthly.monthly, true);
    assert.equal(monthly.offerVersion, PARTNER_OFFER_VERSION);
    assert.equal(monthly.name, once.name);
    assert.equal(monthly.delivery, once.delivery);
    assert.deepEqual(monthly.scope, once.scope, 'the discount changes the payment arrangement, not the fulfillment promise');
    assert.deepEqual(serviceOrderTerms(type, { option: key, orderTerms: monthly }), monthly);
    assert.match(serviceOrderSummary(monthly).join('\n'), /renews automatically each month until canceled; cancellation takes effect at the end of the paid billing period/);
    assert.doesNotMatch(serviceOrderSummary(monthly).join('\n'), /paid once|no automatic renewal/);
  }

  const local = newServiceOrderTerms(SERVICES.traffic_boost, optionOf(SERVICES.traffic_boost, 'local_pack'));
  const full = newServiceOrderTerms(SERVICES.aio_package, optionOf(SERVICES.aio_package, 'full_stack'));
  assert.match(local.scope!.join('\n'), /Monthly real-device local grid scan.*telemetry.*receipts/);
  assert.deepEqual(full.scope?.slice(0, local.scope?.length), local.scope, 'Full-Stack includes all Tier 1 execution');
  const fullScope = full.scope!.join('\n');
  assert.match(fullScope, /Google AI Overviews/);
  assert.match(fullScope, /Turn 1, Turn 2, and Turn 3/);
  for (const platform of ['Google', 'ChatGPT', 'Claude', 'Perplexity', 'Gemini']) assert.ok(fullScope.includes(platform));
  assert.match(fullScope, /5G Android devices every two weeks/);
  assert.match(fullScope, /Citation audit.*evidence snapshots.*executive proof deck/);
  assert.doesNotMatch(fullScope, /Discovery.*Hub|30-day post-deploy re-test|AI Search Listing Optimization/);
  for (const type of ['apple_maps', 'citation_sync', 'consultation'] as const) {
    assert.throws(() => newServiceOrderTerms(SERVICES[type], null, 'monthly'), /not offered/);
    assert.equal(newServiceOrderTerms(SERVICES[type], null).billing, 'one_time');
  }
  assert.throws(() => newServiceOrderTerms(SERVICES.traffic_boost, null, 'monthly'), /not offered/, 'a subscription requires a current priced option');
});

test('historical AI recommendation terms: core and earlier purchases retain their original names, timelines, and promises', () => {
  const terms = serviceOrderTerms('aio_package', { option: 'core', orderTerms: LEGACY_CORE_TERMS });
  assert.deepEqual(terms, LEGACY_CORE_TERMS);
  assert.equal(terms.billing, 'one_time');
  assert.equal(terms.monthly, false);
  assert.equal(terms.scope?.length, 5);
  assert.match(terms.delivery, /7–10 business days after complete intake and access/);
  assert.match(terms.delivery, /30-day post-deploy re-test/);
  assert.ok(terms.scope?.some((s) => s.startsWith('1 AI Discovery & Comparison Hub')));
  assert.ok(terms.scope?.some((s) => s.includes('Google AI Overviews/AI Mode and ChatGPT')));
  assert.deepEqual(serviceOrderTerms('aio_package', { option: 'core', orderTerms: terms }), terms);
  assert.doesNotMatch(serviceOrderSummary(terms).join('\n'), /Full-Stack|every two weeks|Claude|Perplexity|Gemini/);
  const coreWithoutSnapshot = serviceOrderTerms('aio_package', { option: 'core' });
  assert.equal(coreWithoutSnapshot.name, LEGACY_CORE_TERMS.name);
  assert.equal(coreWithoutSnapshot.delivery, LEGACY_CORE_TERMS.delivery);
  assert.equal(coreWithoutSnapshot.monthly, false);
  assert.equal(coreWithoutSnapshot.billing, 'unknown');
  assert.equal(coreWithoutSnapshot.scope, undefined, 'an unsnapshotted old order must not inherit the new monthly scope');
  for (const [option, name, delivery, monthly] of [
    ['monthly', 'One-Month Package', 'one month of delivery', true],
    ['sprint', '30-Day Setup Sprint', '30-day setup sprint', false],
  ] as const) {
    const legacy = serviceOrderTerms('aio_package', { option });
    assert.equal(legacy.name, 'AI Overviews Recommendation Package · ' + name);
    assert.equal(legacy.delivery, delivery);
    assert.equal(legacy.monthly, monthly);
    assert.equal(legacy.scope, undefined, 'legacy orders must not gain the new discovery hub or re-test promise');
    assert.equal(legacy.billing, 'unknown');
    assert.doesNotMatch(serviceOrderSummary(legacy).join('\n'), /paid once|no automatic renewal|Discovery Hub/);
    const saved = { ...legacy, billing: 'one_time' as const, scope: ['Previously agreed scope'] };
    assert.deepEqual(serviceOrderTerms('aio_package', { option, orderTerms: saved }), saved);
  }
});

test('historical traffic terms: saved starter and optimized scopes survive the new partner catalog', () => {
  const starter = serviceOrderTerms('traffic_boost', { option: 'starter', orderTerms: LEGACY_STARTER_TERMS });
  const optimized = serviceOrderTerms('traffic_boost', { option: 'optimized', orderTerms: LEGACY_OPTIMIZED_TERMS });
  assert.deepEqual(starter, LEGACY_STARTER_TERMS);
  assert.deepEqual(optimized, LEGACY_OPTIMIZED_TERMS);
  assert.equal(starter.delivery, '30-day sprint');
  assert.equal(starter.profileOptimization, false);
  assert.equal(optimized.profileOptimization, true);
  assert.equal(optimized.billing, 'one_time');
  assert.match(serviceOrderSummary(optimized).join('\n'), /Included add-on: AI Search Listing Optimization — one-time Google Business Profile optimization for AI Overviews and AI search/);
  assert.match(serviceOrderSummary(optimized).join('\n'), /paid once; no automatic renewal/);
  assert.equal(serviceOrderTerms('traffic_boost', { option: 'starter', orderTerms: starter }).name, starter.name);
  assert.ok(optimized.scope?.some((item) => item.includes('Thompson Sampling')));
  assert.ok(optimized.scope?.some((item) => item.includes('Business Description')));
  assert.ok(optimized.scope?.some((item) => item.includes('third-party profiles')));
  assert.deepEqual(optimized.scope?.slice(0, starter.scope?.length), starter.scope, 'the optimized purchase includes the complete base sprint scope');
  assert.doesNotMatch(serviceOrderSummary(optimized).join('\n'), /Local Pack Demand Engine|Full-Stack|every two weeks/);
  for (const option of ['starter', 'growth', 'dominate']) {
    const legacy = serviceOrderTerms('traffic_boost', { option });
    assert.equal(legacy.name, 'Google Ads CTR Traffic Campaign · ' + option[0].toUpperCase() + option.slice(1));
    assert.equal(legacy.profileOptimization, false);
    assert.equal(legacy.billing, 'unknown');
    assert.equal(legacy.monthly, true);
    assert.equal(legacy.delivery, 'one month of campaign delivery');
    assert.equal(legacy.scope, undefined);
    assert.doesNotMatch(serviceOrderSummary(legacy).join('\n'), /paid once|no automatic renewal/);
  }
  const optimizedWithoutSnapshot = serviceOrderTerms('traffic_boost', { option: 'optimized' });
  assert.equal(optimizedWithoutSnapshot.name, LEGACY_OPTIMIZED_TERMS.name);
  assert.equal(optimizedWithoutSnapshot.delivery, '30-day sprint');
  assert.equal(optimizedWithoutSnapshot.profileOptimization, true);
  assert.equal(optimizedWithoutSnapshot.billing, 'unknown');
  assert.equal(optimizedWithoutSnapshot.monthly, true);
  assert.equal(optimizedWithoutSnapshot.scope, undefined);
  assert.match(serviceOrderSummary(optimizedWithoutSnapshot).join('\n'), /Included add-on: AI Search Listing Optimization/);
  assert.doesNotMatch(serviceOrderSummary(optimizedWithoutSnapshot).join('\n'), /paid once|no automatic renewal/);
  const saved = { ...optimized, name: 'Name agreed at checkout', delivery: 'Scope agreed at checkout' };
  assert.deepEqual(serviceOrderTerms('traffic_boost', { option: 'optimized', orderTerms: saved }), saved, 'later catalog changes cannot silently replace agreed terms');
});
