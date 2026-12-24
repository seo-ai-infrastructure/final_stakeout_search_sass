import test from 'node:test';
import assert from 'node:assert/strict';
import { belongsToForecastMarket, parseMarketForecastOptions, pointInForecastMarket, type ForecastScopeScan } from '../packages/core/clientKeywordForecastScope';

const now = new Date('2026-12-09T16:00:00Z');
const options = { radiusKm: 25, windowDays: 365 };
const anchor: ForecastScopeScan = {
  id: 'anchor', userId: 'owner', keyword: 'personal injury attorney near me', targetBusiness: 'Example Law',
  targetType: 'mobile_chrome', network: 'mobile', centerLat: 40.88, centerLng: -73.39,
  gridSize: 5, spacingKm: 1.6, status: 'COMPLETED', totalPins: 25, completedPins: 25, failedPins: 0,
  completedAt: new Date('2026-12-01T16:00:00Z'),
};
const eligible = (changes: Partial<ForecastScopeScan>, merges: Record<string, string> = {}) => belongsToForecastMarket({ ...anchor, ...changes }, anchor, 'owner', merges, options, now);

test('client and keyword pool across grid sizes and spacing, with explicit client merges', () => {
  assert.equal(eligible({ id: 'small', gridSize: 3, totalPins: 9, completedPins: 9, spacingKm: 2, keyword: ' PERSONAL  INJURY ATTORNEY NEAR ME ' }), true);
  // Merged names share a market when they are one listing, not when they are two branches (clientBranches.test.ts).
  assert.equal(eligible({ targetBusiness: 'Law, Example' }, { 'law, example': 'Example Law' }), true);
  assert.equal(eligible({ targetBusiness: 'Old Firm Name' }, { 'old firm name': 'Example Law' }), false);
  assert.equal(eligible({ targetBusiness: 'Another Firm' }), false);
});

test('market admission rejects another owner, city, keyword, and unsupported or unfinished or future scans', () => {
  for (const change of [
    { userId: 'another-owner' },
    { keyword: 'car accident attorney near me' }, { targetType: 'apple_maps' },
    { status: 'RUNNING' }, { failedPins: 1 }, { completedPins: 20 },
    { completedAt: new Date('2026-12-10T00:00:00Z') }, { completedAt: new Date('2025-01-01T00:00:00Z') },
  ]) assert.equal(eligible(change), false, JSON.stringify(change));
  assert.equal(belongsToForecastMarket(anchor, { ...anchor, userId: 'someone-else' }, 'owner', {}, options, now), false);
});

test('all locations and supported surfaces enter the client keyword cohort', () => {
  assert.equal(eligible({centerLat: 28, centerLng: -82}), true);
  for(const targetType of ['mobile_maps','mobile_google','mobile_chrome']) assert.equal(eligible({targetType}), true);
  assert.equal(eligible({ centerLat: 41.13, gridSize: 9, spacingKm: 2 }), true);
  assert.equal(pointInForecastMarket({ lat: 40.88, lng: -73.39 }, anchor, 25), true);
  assert.equal(pointInForecastMarket({ lat: 41.3, lng: -73.39 }, anchor, 25), false);
  assert.equal(pointInForecastMarket({ lat: NaN, lng: -73.39 }, anchor, 25), false);
});

test('forecast controls accept bounded report options and reject invalid input', () => {
  assert.deepEqual(parseMarketForecastOptions(new URLSearchParams()), { windowDays: 0 });
  assert.deepEqual(parseMarketForecastOptions(new URLSearchParams('windowDays=0')), { windowDays: 0 });
  assert.deepEqual(parseMarketForecastOptions(new URLSearchParams('radiusKm=50&windowDays=180')), { windowDays: 180 });
  for (const input of ['windowDays=10000', 'windowDays=']) {
    assert.equal(parseMarketForecastOptions(new URLSearchParams(input)), null);
  }
});

test('all-history scope admits older observations while finite windows and future guards still apply', () => {
  const older = { ...anchor, completedAt: new Date('2024-06-01T16:00:00Z') };
  const allHistory = { radiusKm: 25, windowDays: 0 };
  assert.equal(belongsToForecastMarket(older, anchor, 'owner', {}, allHistory, now), true);
  for (const windowDays of [90, 180, 365]) {
    assert.equal(belongsToForecastMarket(older, anchor, 'owner', {}, { radiusKm: 25, windowDays }, now), false);
  }
  assert.equal(belongsToForecastMarket({ ...anchor, completedAt: new Date('2026-12-10T00:00:00Z') }, anchor, 'owner', {}, allHistory, now), false);
});

test('network transitions retain historical observations across mobile, residential and mixed captures', () => {
  for (const network of ['mobile', 'residential', 'mix']) assert.equal(eligible({network}), true);
  assert.equal(belongsToForecastMarket({...anchor, network:'mobile'}, {...anchor, network:'residential'}, 'owner', {}, options, now), true);
});
