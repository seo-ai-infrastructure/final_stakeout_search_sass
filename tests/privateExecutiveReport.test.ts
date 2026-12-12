import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mapPrivateChromeReport, type ChromePinInput, type ChromeReportInput } from '../apps/nextjs/src/lib/private-reports/mapChromeReport';
import { cleanExecutiveExcerpt, executiveCaptureBadge, executiveHeadline, executiveLocalLabel, executiveSpotlightCandidates } from '../apps/nextjs/src/lib/private-reports/executiveReportModel';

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

test('unverified or impossible card positions never become AI rank, while saved text remains usable', () => {
  for (const change of [
    { card_position: 0 }, { card_position: 7 }, { card_position: 1.5 }, { card_count: 0 }, { kind: 'text' },
  ]) {
    const f = fixture();
    Object.assign(f.details[0].insights.ai.presence.featured, change);
    const result = mapPrivateChromeReport(f.report, f.details);
    assert.equal(result.evidence.pins[0].businessCard, null);
    executiveSpotlightCandidates(result).filter(x => x.locationId === 'R1C1').forEach(spot => assert.equal(spot.aiLabel, 'AI cited'));
  }
  const f = fixture();
  f.details[0].insights.ai.presence.status = 'unverified';
  assert.equal(mapPrivateChromeReport(f.report, f.details).evidence.pins[0].businessCard, null);
  f.report.pins.forEach(pin => { pin.videoUrl = null; });
  f.details.forEach(detail => { detail.insights.ai.presence.featured.kind = 'text'; });
  const textSpots = executiveSpotlightCandidates(mapPrivateChromeReport(f.report, f.details));
  assert.equal(textSpots.length, 2);
  textSpots.forEach(spot => {
    assert.equal(spot.aiLabel, 'AI cited');
    assert.equal(spot.recordingAvailable, false);
    assert.match(spot.captureLabel, /video not attached/);
    assert.equal(spot.excerpt, 'Example Business offers emergency service.');
  });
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

test('standalone report renderer remains compatible under React server conditions', () => {
  const f = fixture(), report = mapPrivateChromeReport(f.report, f.details);
  const props = {
    ...report,
    logoDataUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E',
    mapDataUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E',
    spotlights: executiveSpotlightCandidates(report),
    dashboardUrl: 'https://www.stakeoutsearch.com/scans/example-scan/report-v2',
  };
  // Production route handlers use React server resolution. The isolated renderer
  // must carry its own matching JSX/React/ReactDOM runtime rather than inherit it.
  const result = spawnSync(process.execPath, ['--conditions=react-server', '-e', `
    const { renderExecutiveMarkup } = require('@stakeout/report-renderer');
    const props = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const html = renderExecutiveMarkup(props);
    process.stdout.write(JSON.stringify({
      pages: (html.match(/class="executive-page executive-page-/g) || []).length,
      businessRendered: html.includes('Example Business'),
      proofRendered: html.includes('AI card 1 of 6'),
    }));
  `], { input: JSON.stringify(props), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { pages: 2, businessRendered: true, proofRendered: true });
});

function rendered(report: ReturnType<typeof mapPrivateChromeReport>, additions: Record<string, unknown> = {}) {
  const result = spawnSync(process.execPath, ['--conditions=react-server', '-e', `
    const { renderExecutiveMarkup } = require('@stakeout/report-renderer');
    process.stdout.write(renderExecutiveMarkup(JSON.parse(require('node:fs').readFileSync(0, 'utf8'))));
  `], { input: JSON.stringify({
    ...report,
    logoDataUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E',
    mapDataUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E',
    spotlights: executiveSpotlightCandidates(report),
    dashboardUrl: 'https://www.stakeoutsearch.com/scans/example-scan/report-v2',
    ...additions,
  }), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test('print labels preserve 11–20 and distinguish outside-list, panels, no local result and unknown', () => {
  for (const rank of [1, 10, 11, 19, 20]) {
    assert.equal(executiveLocalLabel({ localState: 'ranked', localMeasured: true, rank }), String(rank));
  }
  assert.equal(executiveLocalLabel({ localState: 'outside', localMeasured: true, rank: null }), '20+');
  assert.equal(executiveLocalLabel({ localState: 'other_onebox', localMeasured: true, rank: null }), 'Single Business');
  assert.equal(executiveLocalLabel({ localState: 'own_onebox', localMeasured: true, rank: 1 }), 'Single Business');
  assert.equal(executiveLocalLabel({ localState: 'none', localMeasured: true, rank: null }), 'No local result');
  assert.equal(executiveLocalLabel({ localState: 'unknown', localMeasured: false, rank: null }), 'Unavailable');
  assert.equal(executiveLocalLabel({ localState: 'outside', localMeasured: false, rank: null }), 'Unavailable');
});

test('partial scans retain separate KPI denominators and use the common measured comparison', () => {
  const f=fixture();
  f.report.status='PARTIAL';
  f.report.completedPins=2;
  f.report.failedPins=1;
  f.report.pins[2].status='FAILED';
  f.report.pins[3].status='CANCELED';
  const mapped=mapPrivateChromeReport(f.report,[f.details[0]]);
  assert.equal(mapped.data.metrics.localTop3.denominator,2);
  assert.equal(mapped.data.metrics.aiOverviewPresence.denominator,1);
  assert.equal(mapped.data.metrics.businessAiCoverage.denominator,1);
  assert.equal(mapped.data.metrics.comparison.denominator,1);
  assert.equal(mapped.data.metrics.comparison.coverageDifferencePp,100);
  assert.equal(mapped.data.metrics.unavailable.count,3);
  assert.match(executiveHeadline(mapped.data).detail,/1 of 1 comparable locations/);
  const html=rendered(mapped,{basemapStatus:'unavailable',basemapMessage:'Map tiles unavailable for this scan.'});
  assert.match(html,/1 \/ 2 measured/);
  assert.match(html,/1 \/ 1 measured/);
  assert.match(html,/3 unavailable for comparison/);
  assert.match(html,/Map tiles unavailable for this scan/);
  assert.doesNotMatch(html,/© OpenStreetMap contributors/);
  assert.equal((html.match(/class="executive-page executive-page-/g)||[]).length,2);
});

test('zero AI and wholly unavailable scans do not claim an AI advantage', () => {
  const f=fixture();
  f.report.pins.forEach(pin=>{pin.hasAiOverview=false;pin.targetCitedInAi=false;pin.aiOverviewText=null;});
  let report=mapPrivateChromeReport(f.report,f.details);
  assert.equal(report.data.metrics.aiOutsideTop3.count,0);
  assert.equal(executiveHeadline(report.data).title,'Local visibility sets your starting point.');
  let html=rendered(report);
  assert.doesNotMatch(html,/AI sees you beyond the top three|Maintain 0 AI-only/);
  assert.match(html,/Establish the AI baseline/);
  f.report.status='FAILED';
  f.report.completedPins=0;
  f.report.failedPins=4;
  f.report.pins.forEach(pin=>{pin.status='FAILED';});
  report=mapPrivateChromeReport(f.report,[]);
  assert.equal(report.data.metrics.comparison.denominator,0);
  assert.equal(executiveHeadline(report.data).title,'Complete the evidence before comparing coverage.');
  html=rendered(report);
  assert.match(html,/4 unavailable for comparison/);
  assert.match(html,/No fully measured location to classify/);
  assert.match(html,/No source receipt is available to spotlight/);
  assert.doesNotMatch(html,/AI sees you beyond the top three|Prioritize 4 measured gaps|0 \/ 0 measured/);
});

test('local-only recording proof uses factual context rather than an empty or generated quote', () => {
  const f=fixture();
  f.report.pins.forEach((pin,index)=>{pin.hasAiOverview=false;pin.targetCitedInAi=false;pin.aiOverviewText=null;pin.videoUrl=index===0?'private/test-recording':null;});
  const mapped=mapPrivateChromeReport(f.report,f.details), spots=executiveSpotlightCandidates(mapped);
  assert.equal(spots.length,1);
  assert.equal(spots[0].excerpt,'');
  assert.equal(spots[0].aiLabel,'No AI Overview');
  assert.match(spots[0].context,/recording is attached/);
  const html=rendered(mapped);
  assert.doesNotMatch(html,/<blockquote>|“”|AI card 1/);
  assert.match(html,/Recording attached/);
  assert.match(html,/A recording is attached to this coordinate/);
  f.report.pins[0].videoUrl=null;
  assert.equal(executiveSpotlightCandidates(mapPrivateChromeReport(f.report,f.details)).length,0);
});

test('dense grids keep gap lists bounded and describe recorded rather than promised grid locations', () => {
  const f=fixture();
  f.report.gridSize=15;
  f.report.totalPins=225;
  f.report.completedPins=224;
  f.report.pins=Array.from({length:224},(_,index)=>({
    ...f.report.pins[0],id:`example-dense-${index}`,rowIdx:Math.floor(index/15),colIdx:index%15,
    lat:40-Math.floor(index/15)*.001,lng:-100+(index%15)*.001,
    rankFound:20,packRank:{kind:'ranked',rank:20},hasAiOverview:false,targetCitedInAi:false,aiOverviewText:null,videoUrl:null,
  }));
  const details=f.report.pins.map(pin=>({id:pin.id,insights:{ai:{presence:{status:'parsed'}}}}));
  const html=rendered(mapPrivateChromeReport(f.report,details),{basemapStatus:'unavailable'});
  assert.match(html,/15 × 15 grid/);
  assert.match(html,/224 recorded locations/);
  assert.match(html,/224 recorded locations of 225 planned/);
  assert.match(html,/\+ 221 more/);
  assert.match(html,/local 20;/);
  assert.doesNotMatch(html,/Other Box|local 10\+|15 × 15 locations/);
  assert.equal((html.match(/class="executive-page executive-page-/g)||[]).length,2);
});

test('AI tracking disabled is reported as unmeasured rather than a zero citation rate', () => {
  const f=fixture();
  f.report.trackAiOverviews=false;
  const report=mapPrivateChromeReport(f.report,f.details);
  assert.equal(report.data.metrics.localTop3.denominator,4);
  assert.equal(report.data.metrics.businessAiCoverage.denominator,0);
  assert.equal(report.data.metrics.aiOverviewPresence.percent,null);
  const html=rendered(report);
  assert.match(html,/AI tracking was disabled/);
  assert.match(html,/Include AI in the next scan/);
  assert.doesNotMatch(html,/No AI Overview appeared in the measured locations|Prioritize 4 measured gaps|AI sees you beyond/);
});

test('unparsed AI answers are not called uncited when other pins have measured no-AIO outcomes', () => {
  const f=fixture();
  f.report.pins.forEach((pin,index)=>{pin.hasAiOverview=index===0;pin.targetCitedInAi=false;pin.aiOverviewText=null;});
  f.details[0].insights.ai.presence.status='unparsed';
  const report=mapPrivateChromeReport(f.report,f.details);
  assert.equal(report.data.metrics.businessAiCoverage.denominator,3);
  assert.equal(report.data.metrics.aiOverviewPresence.count,1);
  assert.equal(report.data.metrics.aioUncited.count,0);
  const html=rendered(report);
  assert.match(html,/Complete the AI evidence/);
  assert.doesNotMatch(html,/Review the uncited AI answers/);
});
