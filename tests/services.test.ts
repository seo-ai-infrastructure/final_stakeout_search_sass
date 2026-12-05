import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SERVICES, SERVICE_AVAILABILITY, availableServices, isServiceAvailable, intakeLines, intakeOf, isService, optionOf, pickPhotos, servicesGate, servicesOpen, newServiceOrderTerms, serviceOrderTerms, serviceOrderSummary, type AioIntake, type AppleIntake } from '../apps/nextjs/src/lib/serviceCatalog';

test('services availability: only CTR and consultation are sold while hidden offers remain defined', () => {
  assert.deepEqual(availableServices().map((service) => service.type), ['traffic_boost', 'consultation']);
  for (const type of ['citation_sync', 'apple_maps', 'aio_package'] as const) {
    assert.equal(SERVICE_AVAILABILITY[type], false);
    assert.equal(isServiceAvailable(type), false);
    assert.equal(isService(type), true, 'temporarily hidden services remain valid historical service types');
    assert.equal(SERVICES[type].type, type);
  }
  for (const type of ['traffic_boost', 'consultation'] as const) assert.equal(isServiceAvailable(type), true);
});

test('services: wholesale services are open to signed-in accounts, including free accounts', () => {
  assert.deepEqual([SERVICES.citation_sync.cents, SERVICES.citation_sync.monthly], [19700, false], '$197 once');
  assert.equal(SERVICES.citation_sync.name, 'Niche & Geo-Targeted Citations (100 Listings)');
  assert.deepEqual(
    SERVICES.citation_sync.includes?.map((x) => x.title),
    ['Pre-Build Citation Audit & Existing Listing Check', '100 Manual High-Authority, Niche & Local Directory Submissions', 'Indexing Pass Included', 'Unbranded White-Label Report + Full Account Logins'],
    'the four things the build delivers, in order',
  );
  assert.deepEqual([SERVICES.traffic_boost.cents, SERVICES.traffic_boost.monthly], [29700, true], '$297 once for 30 days, media included');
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

test('white-label services: fixed sprint prices and a single $797 AI recommendation offer', () => {
  assert.deepEqual(SERVICES.traffic_boost.options?.map((o) => [o.key, o.cents, o.monthly]), [['starter', 29700, true], ['optimized', 39700, true]]);
  assert.deepEqual(SERVICES.aio_package.options?.map((o) => [o.key, o.cents, o.monthly]), [['core', 79700, false]]);
  assert.equal(SERVICES.aio_package.name, 'Multi-Platform AI Recommendation Sprint');
  assert.deepEqual([SERVICES.aio_package.cents, SERVICES.aio_package.monthly], [79700, false]);
  assert.deepEqual([SERVICES.consultation.cents, SERVICES.consultation.monthly], [49700, false]);
  assert.equal(optionOf(SERVICES.traffic_boost, 'optimized')?.cents, 39700);
  for (const retired of ['growth', 'dominate']) assert.throws(() => optionOf(SERVICES.traffic_boost, retired), /package/);
  assert.throws(() => optionOf(SERVICES.traffic_boost, 'nope'), /package/);
  assert.equal(optionOf(SERVICES.citation_sync, undefined), null);
  assert.ok(isService('aio_package') && isService('consultation'));
  assert.throws(() => intakeOf('aio_package', { business: 'X Co', keywords: '' }), /keyword/);
  assert.deepEqual((intakeOf('aio_package', { business: 'X Co', keywords: 'a, b' }) as { keywords: string[] }).keywords, ['a', 'b']);
  // The time is picked on the calendar page after payment, so the form asks for none.
  assert.ok(intakeLines('consultation', intakeOf('consultation', { times: '' }) as Record<string, unknown>).includes('Time: booked by the buyer on the calendar page'));
  assert.equal(optionOf(SERVICES.aio_package, 'core')?.name, 'Core Entity & Discovery Sprint');
  for (const retired of ['monthly', 'sprint', undefined]) assert.throws(() => optionOf(SERVICES.aio_package, retired), /package/);
  assert.doesNotMatch(JSON.stringify(SERVICES), /\/mo\b|Monthly Retainer/);
});

test('AI recommendation intake: business facts, access coordination and proof links reach fulfillment', () => {
  const input = {
    business: '  Example   Plumbing ', keywords: 'water heater repair, emergency plumber', website: 'https://example.com', notes: 'Approval contact: Taylor',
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
  assert.deepEqual(checked.priorityMarkets, ['33801', 'Lakeland Highlands']);
  assert.deepEqual(checked.moneyPages, ['https://example.com/water-heaters', 'https://example.com/emergency']);
  assert.equal(checked.priorityServices, input.priorityServices, 'multiline business facts stay readable');
  const rendered = intakeLines('aio_package', checked as unknown as Record<string, unknown>).join('\n');
  for (const value of Object.values(checked)) {
    const expected = Array.isArray(value) ? value.join(', ') : value;
    assert.ok(rendered.includes(expected), `fulfillment brief keeps ${expected}`);
  }
  const minimal = intakeOf('aio_package', { business: 'Example Plumbing', keywords: ['plumber'] }) as AioIntake;
  assert.equal(minimal.phone, '');
  assert.deepEqual(minimal.profileLinks, []);
  assert.ok(intakeLines('aio_package', { business: 'Older order', keywords: ['plumber'], website: '', notes: 'Legacy notes' }).includes('Notes: Legacy notes'), 'older intake shapes still display');
});

test('AI recommendation intake: supplied links and phone numbers are validated and text is bounded', () => {
  const base = { business: 'Example Plumbing', keywords: ['plumber'] };
  for (const field of ['website', 'gbpUrl', 'assetFolder']) {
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

test('AI recommendation terms: current scope and legacy purchases retain their own promises', () => {
  const terms = newServiceOrderTerms(SERVICES.aio_package, optionOf(SERVICES.aio_package, 'core'));
  assert.equal(terms.billing, 'one_time');
  assert.equal(terms.monthly, false);
  assert.equal(terms.scope?.length, 5);
  assert.match(terms.delivery, /7–10 business days after complete intake and access/);
  assert.match(terms.delivery, /30-day post-deploy re-test/);
  assert.ok(terms.scope?.some((s) => s.startsWith('1 AI Discovery & Comparison Hub')));
  assert.ok(terms.scope?.some((s) => s.includes('Google AI Overviews/AI Mode and ChatGPT')));
  assert.deepEqual(serviceOrderTerms('aio_package', { option: 'core', orderTerms: terms }), terms);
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

test('service terms: new purchases save the agreed scope; historical traffic options keep their names', () => {
  const service = SERVICES.traffic_boost;
  const starter = newServiceOrderTerms(service, optionOf(service, 'starter'));
  const optimized = newServiceOrderTerms(service, optionOf(service, 'optimized'));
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
  for (const option of ['starter', 'growth', 'dominate']) {
    const legacy = serviceOrderTerms('traffic_boost', { option });
    assert.equal(legacy.name, 'Google Ads CTR Traffic Campaign · ' + option[0].toUpperCase() + option.slice(1));
    assert.equal(legacy.profileOptimization, false);
    assert.equal(legacy.billing, 'unknown');
    assert.doesNotMatch(serviceOrderSummary(legacy).join('\n'), /paid once|no automatic renewal/);
  }
  const saved = { ...optimized, name: 'Name agreed at checkout', delivery: 'Scope agreed at checkout' };
  assert.deepEqual(serviceOrderTerms('traffic_boost', { option: 'optimized', orderTerms: saved }), saved, 'later catalog changes cannot silently replace agreed terms');
});
