import assert from 'node:assert/strict';
import test from 'node:test';
import { mapPrivateChromeReport, type ChromePinDetail, type ChromePinInput, type ChromeReportInput } from '../apps/nextjs/src/lib/private-reports/mapChromeReport';
import { reportAiStyle, reportPackStyle } from '../apps/nextjs/src/lib/reportMapStyle';
import { rankTextColor } from '../apps/nextjs/src/lib/gridColumns';

// Synthetic observations only. Do not put any customer's scan records in this public repository.
const pin: ChromePinInput = {
  id: 'synthetic-pin', rowIdx: 0, colIdx: 0, lat: 40, lng: -100, city: 'Example City',
  status: 'COMPLETED', rankFound: 8, packRank: { kind: 'ranked', rank: 8 },
  hasAiOverview: true, targetCitedInAi: true, videoUrl: 'PRIVATE_VIDEO_KEY',
  aiOverviewText: 'Share\n[Highlight start]Example Business[Highlight end]\nRated 4.9 out of 5, 1.7K reviews.\nCall\nDirections\nWebsite',
};
const report = (point: ChromePinInput = pin): ChromeReportInput => ({
  id: 'synthetic-scan', keyword: 'example query', targetBusiness: 'Example Business', targetDomain: 'example.test',
  targetType: 'mobile_chrome', city: 'Example City', stateCode: 'EX', status: 'COMPLETED',
  createdAt: '2020-01-02T18:00:00Z', gridSize: 1, spacingKm: 1, centerLat: 40, centerLng: -100,
  totalPins: 1, completedPins: 1, failedPins: 0, pins: [point],
});
const presence = {
  status: 'parsed', named: true, identity: 'listing', websiteCited: 'verified',
  featured: { kind: 'card', card_position: 2, card_count: 7, after_expansion: true },
  evidence: [{ flag: 'featured', text: 'Example Business', card: 2, sentence: null, url: null }],
};
const detail = (): ChromePinDetail => ({
  id: pin.id, videoUrl: 'PRIVATE_VIDEO_KEY', metaJsonUrl: 'PRIVATE_META_KEY', dumpsTarUrl: 'PRIVATE_ARCHIVE_KEY',
  proxyMeta: { aioSources: { key: 'PRIVATE_AI_READ_KEY', capture: { key: 'PRIVATE_AI_CAPTURE_KEY' } }, privateToken: 'DO_NOT_EXPORT' },
  insights: {
    finder: [
      { name: 'Sponsored Business', ad: true, pos: null, rating: 5, reviews: 500, miles: null },
      { name: 'Other Business', ad: false, pos: 2, rating: 4.8, reviews: 123, miles: null },
      { name: 'First Business', ad: false, pos: 1, rating: 4.9, reviews: 800, miles: 1.2 },
      { name: 'Third Business', ad: false, pos: 3, rating: null, reviews: null, miles: 2.5 },
      { name: 'Example Business', ad: false, pos: 8, rating: 4.9, reviews: 1700, miles: 4.7, secret: 'DO_NOT_EXPORT' },
    ],
    ai: { named: ['A prose-only business', 'Example Business', 'Another Business'], presence },
  },
});

test('selected-point organic competitors preserve captured ranks and nullable details', () => {
  const { evidence } = mapPrivateChromeReport(report(), [detail()]);
  const row = evidence.pins[0];
  assert.deepEqual(row.localTop3.map(value => [value.name, value.pos]), [
    ['First Business', 1], ['Other Business', 2], ['Third Business', 3],
  ]);
  assert.equal(row.localTop3[1].miles, null);
  assert.equal(row.localTop3[2].rating, null);
  assert.equal(row.targetLocal?.name, 'Example Business');
  assert.equal(row.targetLocal?.pos, 8);
  assert.equal(row.targetLocal?.reviews, 1700);
  assert.equal(row.targetLocal?.miles, 4.7);
  assert.ok(row.localTop3.every(value => !value.ad));
});

test('AI name order is distinct from target card position and preserves expansion state', () => {
  const rowDetail = detail();
  const { data, evidence } = mapPrivateChromeReport(report(), [rowDetail]);
  const row = evidence.pins[0];
  assert.deepEqual(row.targetAiCard, { position: 2, total: 7, afterExpansion: true });
  assert.deepEqual(row.businessCard, { position: 2, total: 7 });
  assert.deepEqual(row.aiBusinesses.map(value => [value.name, value.isTarget, value.observedOrder]), [
    ['A prose-only business', false, 1], ['Example Business', true, 2], ['Another Business', false, 3],
  ]);
  assert.ok(row.aiBusinesses.every(value => !('rank' in value) && !('cardPosition' in value)));
  const localStyle = reportPackStyle('COMPLETED', { kind: 'ranked', rank: 8 });
  const aiStyle = reportAiStyle({ ...pin, insights: rowDetail.insights });
  assert.deepEqual(data.pins[0].localStyle, { ...localStyle, textColor: rankTextColor(localStyle.fill) });
  assert.deepEqual(data.pins[0].aiStyle, { ...aiStyle, textColor: rankTextColor(aiStyle.fill) });
  assert.equal(data.pins[0].aiStyle.fill, '#c98a1e');
  assert.equal(data.pins[0].localStyle.textColor, '#0f172a');
});

test('a saved competing OneBox remains a single panel and never becomes a top-three list', () => {
  const panelPin: ChromePinInput = { ...pin, rankFound: null, packRank: { kind: 'other_onebox' },
    topCompetitors: ['Other Panel Business'], proxyMeta: { rankFrom: 'single_business', finderShown: false } };
  const panelDetail: ChromePinDetail = { id: pin.id, insights: { ai: { presence } } };
  const mapped = mapPrivateChromeReport(report(panelPin), [panelDetail]);
  const row = mapped.evidence.pins[0];
  assert.deepEqual(row.singleBusinessPanel, { name: 'Other Panel Business', isTarget: false, source: 'saved_onebox' });
  assert.deepEqual(row.localTop3, []);
  assert.equal(row.targetLocal, null);
  assert.deepEqual(mapped.data.rivals, []);
  const ambiguous = mapPrivateChromeReport(report({ ...panelPin, topCompetitors: ['First', 'Second'] }), [panelDetail]).evidence.pins[0];
  assert.equal(ambiguous.singleBusinessPanel, null);
  const wrongSource = mapPrivateChromeReport(report({ ...panelPin, proxyMeta: { rankFrom: 'ai_overview_list', finderShown: false } }), [panelDetail]).evidence.pins[0];
  assert.equal(wrongSource.singleBusinessPanel, null);
});

test('clean excerpts retain source ratings, reject parser code, and require the tracked business', () => {
  const rowDetail = detail();
  const insights = rowDetail.insights as { ai: { presence: Record<string, unknown> } };
  insights.ai.presence = { ...presence, evidence: [
    { flag: 'named', text: 'Example Business try{document.getElementById("x")?.remove()}', card: null, sentence: 1, url: null },
    { flag: 'named', text: 'Other Business is open all day.', card: null, sentence: 2, url: null },
  ] };
  const row = mapPrivateChromeReport(report(), [rowDetail]).evidence.pins[0];
  assert.equal(row.targetQuote?.text, 'Example Business Rated 4.9 out of 5, 1.7K reviews.');
  assert.doesNotMatch(JSON.stringify(row.targetQuote), /Highlight|Share|Directions|document\./);
  assert.ok(row.aiEvidence.every(value => !value.text?.includes('document.')));
  const foreign = mapPrivateChromeReport(report({ ...pin, aiOverviewText: 'Other Business is open all day.' }), [rowDetail]).evidence.pins[0];
  assert.equal(foreign.targetQuote, null);
  assert.equal(foreign.receiptStates.quote.state, 'missing');
});

test('receipt references do not imply reviewed images or verified HTML and never expose storage keys', () => {
  const result = mapPrivateChromeReport(report(), [detail()]);
  const row = result.evidence.pins[0];
  assert.equal(row.receiptStates.video.state, 'available');
  assert.equal(row.receiptStates.metadata.state, 'available');
  assert.equal(row.receiptStates.archive.state, 'available');
  assert.equal(row.receiptStates.aiRead.state, 'available');
  assert.equal(row.receiptStates.snapshot.state, 'unknown');
  assert.equal(row.receiptStates.html.state, 'unknown');
  assert.equal(row.receiptStates.video.href, '/api/proof/synthetic-pin?kind=video');
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_|DO_NOT_EXPORT|privateToken/);
  const authoritativeMissing = mapPrivateChromeReport(report(), [{ ...detail(), videoUrl: null }]).evidence.pins[0];
  assert.equal(authoritativeMissing.recordingAvailable, false);
  assert.equal(authoritativeMissing.receiptStates.video.state, 'missing');
});

test('no-AIO observations retain receipt availability without inventing AI visibility', () => {
  const noAio = { ...pin, hasAiOverview: false, targetCitedInAi: false, aiOverviewText: null };
  const { data, evidence } = mapPrivateChromeReport(report(noAio), [detail()]);
  const row = evidence.pins[0];
  assert.equal(data.pins[0].aiStyle.triggered, false);
  assert.equal(row.receiptStates.video.state, 'available');
  assert.equal(row.receiptStates.aiRead.state, 'available');
  assert.equal(row.receiptStates.quote.state, 'not_applicable');
  assert.equal(row.targetAiCard, null);
  assert.equal(row.targetQuote, null);
  assert.deepEqual(row.aiBusinesses, []);
  assert.deepEqual(row.aiEvidence, []);
});
