import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiPresenceData } from '../packages/core/aiFlags';
import { aiPlaceMarker, hasAiOverviewEvidence, AI_PLACE_COLORS } from '../apps/nextjs/src/lib/aiMap';

const presence = (overrides: Partial<AiPresenceData> = {}): AiPresenceData => ({
  v: 284, status: 'parsed', identity: 'listing', featured: null, named: false,
  listingCitedAsSource: false, listingInSources: null, websiteCited: false,
  advertised: false, suggestedId: null, citedSites: [], ...overrides,
});
const pin = (p: AiPresenceData | null, raw = true, old = false) => ({
  hasAiOverview: raw, targetCitedInAi: old,
  insights: { ai: { shown: raw, ...(p ? { presence: p } : {}) } },
});

test('AI place: known absence of the business is red 10+, while real positions stay purple even beyond ten', () => {
  const missing = aiPlaceMarker(pin(presence()));
  assert.deepEqual([missing.kind, missing.text, missing.fill, missing.triggered], ['not-found', '10+', AI_PLACE_COLORS.notFound, true]);
  assert.match(missing.detail, /Business not found in captured AI answer/);
  assert.match(missing.detail, /not an observed position/);
  for (const position of [1, 3, 9, 12]) {
    const found = aiPlaceMarker(pin(presence({ featured: { kind: 'card', card_position: position, after_expansion: false } })), { position });
    assert.deepEqual([found.text, found.fill, found.standout], ['#' + position, AI_PLACE_COLORS.found, true]);
  }
  assert.equal(aiPlaceMarker(pin(presence({ named: true }))).text, 'yes');
});

test('trigger rings describe AIO appearance independently of target inclusion and tolerate old raw flags', () => {
  assert.equal(hasAiOverviewEvidence(pin(presence())), true, 'a known negative still triggered an overview');
  const unread = pin(presence({ status: 'unparsed', named: null }), false);
  assert.equal(hasAiOverviewEvidence(unread), true, 'unparsed presence is confirmed AIO appearance');
  assert.deepEqual([aiPlaceMarker(unread).text, aiPlaceMarker(unread).fill], ['?', AI_PLACE_COLORS.unread]);
  const parsed = pin(presence({ named: true }), false);
  assert.deepEqual([hasAiOverviewEvidence(parsed), aiPlaceMarker(parsed).text], [true, 'yes']);
  const structured = { hasAiOverview: false, targetCitedInAi: true, insights: { ai: { shown: true } } };
  assert.deepEqual([hasAiOverviewEvidence(structured), aiPlaceMarker(structured).text], [true, 'yes']);
});

test('no AIO, unread AIO and known negative never collapse into the same visual state', () => {
  const absent = pin(null, false, true);
  assert.equal(hasAiOverviewEvidence(absent), false, 'a stale target-cited flag alone does not invent an overview');
  assert.deepEqual([aiPlaceMarker(absent).text, aiPlaceMarker(absent).quiet], ['–', true]);
  const unread = aiPlaceMarker(pin(presence({ status: 'unparsed', named: null }), true, true), { position: 2 });
  assert.equal(unread.text, '?', 'an unread capture cannot inherit an old positive position');
  const conflicting = aiPlaceMarker(pin(presence({ status: 'no_overview' }), true));
  assert.equal(conflicting.text, '?', 'conflicting presence evidence is not a known negative');
  assert.equal(aiPlaceMarker(pin(null, true, false)).text, '10+', 'legacy known-negative reading remains distinguishable');
});

test('a projected competitor uses its own presence and number; AIO triggering remains location-wide', () => {
  const target = pin(presence({ named: true }));
  assert.equal(aiPlaceMarker(target, { projectedVisible: false }).text, '10+');
  assert.equal(aiPlaceMarker(target, { projectedVisible: true }).text, 'yes');
  assert.equal(aiPlaceMarker(target, { projectedVisible: false, position: 5 }).text, '#5');
  assert.equal(hasAiOverviewEvidence(target), true);
});
