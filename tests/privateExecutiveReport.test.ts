import assert from 'node:assert/strict';
import test from 'node:test';
import { mapPrivateChromeReport, type ChromePinInput, type ChromeReportInput } from '../apps/nextjs/src/lib/private-reports/mapChromeReport';
import { cleanExecutiveExcerpt, executiveCaptureBadge, executiveSpotlightCandidates } from '../apps/nextjs/src/lib/private-reports/executiveReportModel';

// These records are invented. No production names, locations, IDs or receipt keys belong here.
function fixture() {
  const ranks = [8, 2, 7, 3];
  const pins: ChromePinInput[] = ranks.map((rank, i) => ({
    id: `example-pin-${i}`, rowIdx: Math.floor(i / 2), colIdx: i % 2,
    lat: 40 + i * .001, lng: -100, city: 'Example', status: 'COMPLETED', rankFound: rank,
    packRank: { kind: 'ranked', rank }, hasAiOverview: true, targetCitedInAi: true,
    aiOverviewText: "Share\n[Highlight start]Example Business[Highlight end] offers emergency service.\nRelated results",
    videoUrl: 'private/object/not/exported',
  }));
  const report: ChromeReportInput = {
    id: 'example-scan', keyword: 'example query', targetBusiness: 'Example Business', targetType: 'mobile_chrome',
    city: 'Example', stateCode: 'EX', status: 'COMPLETED', createdAt: '2020-01-01T12:00:00Z',
    gridSize: 2, spacingKm: 1, centerLat: 40, centerLng: -100,
    totalPins: 4, completedPins: 4, failedPins: 0, pins,
  };
  const details = pins.map((pin, i) => ({ id: pin.id, insights: {
    ai: { presence: { status: 'parsed', websiteCited: i === 0 || i === 3 ? 'verified' : false,
      featured: { kind: 'card', card_position: i === 2 ? 2 : 1, card_count: 6 } } },
  } }));
  return { report, details };
}

test('spotlights compare observed local placement with verified AI card order', () => {
  const f = fixture(), result = mapPrivateChromeReport(f.report, f.details);
  const spots = executiveSpotlightCandidates(result);
  assert.deepEqual(spots.map(x => x.locationId), ['R1C1', 'R2C2']);
  assert.equal(spots[0].localLabel, 'Local #8');
  assert.equal(spots[0].aiLabel, 'AI card 1 of 6');
  assert.match(spots[0].receiptUrl, /pin=example-pin-0/);
  assert.equal(spots[0].excerpt, 'Example Business offers emergency service.');
  assert.doesNotMatch(JSON.stringify(spots), /private\/object|Highlight|"rank":1|conversion/i);
});

test('unverified, absent, impossible or non-card AI positions are not promoted to proof', () => {
  for (const change of [
    { card_position: 0 }, { card_position: 7 }, { card_position: 1.5 }, { card_count: 0 }, { kind: 'text' },
  ]) {
    const f = fixture();
    Object.assign(f.details[0].insights.ai.presence.featured, change);
    const result = mapPrivateChromeReport(f.report, f.details);
    assert.equal(result.evidence.pins[0].businessCard, null);
    assert.ok(!executiveSpotlightCandidates(result).some(x => x.locationId === 'R1C1'));
  }
  const f = fixture();
  f.details[0].insights.ai.presence.status = 'unverified';
  assert.equal(mapPrivateChromeReport(f.report, f.details).evidence.pins[0].businessCard, null);
  f.report.pins.forEach(pin => { pin.videoUrl = null; });
  assert.equal(executiveSpotlightCandidates(mapPrivateChromeReport(f.report, f.details)).length, 0);
});

test('excerpts remove extraction controls, preserve ratings, and omit unrelated source text', () => {
  assert.equal(cleanExecutiveExcerpt('Share\n[Highlight start]Example Business[Highlight end]\nRated 4.9 out of 5.\nRelated results', 'Example Business'), 'Example Business Rated 4.9 out of 5.');
  assert.equal(cleanExecutiveExcerpt('Another company was recommended.', 'Example Business'), '');
  const long = cleanExecutiveExcerpt('Example Business '+ 'a detailed service description '.repeat(20), 'Example Business', 100);
  assert.ok(long.length <= 101);
  assert.ok(long.endsWith('…'));
});

test('capture badges never infer carrier 5G from a Chrome surface', () => {
  assert.equal(executiveCaptureBadge(null), 'Chrome Search · mobile capture');
  assert.equal(executiveCaptureBadge('residential'), 'Chrome Search · residential network');
  assert.equal(executiveCaptureBadge('mobile'), 'Chrome Search · mobile network');
  assert.doesNotMatch(executiveCaptureBadge('mobile'), /5G/);
});
