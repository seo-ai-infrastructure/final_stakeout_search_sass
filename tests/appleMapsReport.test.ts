import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appleCaptureObservation, appleRankObservation, appleReportSummary, appleCapturedResults, appleReportCsv } from '../apps/nextjs/src/lib/appleMapsReport';

test('Apple ranks, captured absence, explicit no results and unavailable captures stay separate', () => {
  assert.deepEqual(appleRankObservation({ status: 'COMPLETED', rankFound: 3, topCompetitors: ['A', 'B', 'Target'] }), {
    state: 'ranked', rank: 3, label: '#3', depth: 3, noResults: false, detail: 'Position 3 in the captured Apple Maps results',
  });
  const missing = appleRankObservation({ status: 'COMPLETED', rankFound: null, topCompetitors: ['A', 'B'] });
  assert.equal(missing.state, 'not_found');
  assert.equal(missing.label, 'NF');
  assert.equal(missing.depth, 2);
  assert.equal(missing.noResults, false);
  assert.equal(appleRankObservation({ status: 'COMPLETED', rankFound: null, topCompetitors: [] }).noResults, true);
  for (const status of ['FAILED', 'PENDING', 'RUNNING']) {
    assert.equal(appleRankObservation({ status, rankFound: 1, topCompetitors: ['Target'] }).state, 'unavailable', 'unfinished/failed points never inherit a stale observed rank');
  }
  for (const topCompetitors of [null, undefined, {}, ['A', ''], ['A', 4]]) {
    assert.equal(appleRankObservation({ status: 'COMPLETED', rankFound: null, topCompetitors }).state, 'unavailable', 'missing or broken capture is not an absence');
  }
});

test('Apple summary uses confirmed captures as coverage denominator and found points for average', () => {
  const summary = appleReportSummary([
    { status: 'COMPLETED', rankFound: 1, topCompetitors: ['Target'] },
    { status: 'COMPLETED', rankFound: 5, topCompetitors: ['A', 'B', 'C', 'D', 'Target'] },
    { status: 'COMPLETED', rankFound: null, topCompetitors: ['A'] },
    { status: 'COMPLETED', rankFound: null, topCompetitors: [] },
    { status: 'COMPLETED', rankFound: null, topCompetitors: null },
    { status: 'FAILED', rankFound: null, topCompetitors: [] },
    { status: 'PENDING', rankFound: null },
  ]);
  assert.deepEqual(summary, { total: 7, completed: 5, observed: 4, top3: 1, found: 2, average: 3, best: 1, pending: 1, failed: 1, unavailable: 3, notFound: 2, noResults: 1, top3Rate: 25, foundRate: 50 });
  const noCapture = appleReportSummary([{ status: 'FAILED', rankFound: null }]);
  assert.deepEqual([noCapture.top3Rate, noCapture.foundRate, noCapture.average, noCapture.best], [null, null, null, null]);
  const allAbsent = appleReportSummary([{ status: 'COMPLETED', rankFound: null, topCompetitors: [] }]);
  assert.deepEqual([allAbsent.top3Rate, allAbsent.foundRate, allAbsent.average, allAbsent.best], [0, 0, null, null]);
});

test('saved rank is authoritative; invalid ranks are unavailable and ordered names are never re-ranked', () => {
  for (const rankFound of [0, -1, 2.5, 26, NaN, Infinity, undefined]) {
    assert.equal(appleRankObservation({ status: 'COMPLETED', rankFound, topCompetitors: ['Target'] }).state, 'unavailable');
  }
  assert.equal(appleRankObservation({ status: 'COMPLETED', rankFound: 25 }).rank, 25, 'older saved rank is usable even without its list');
  const pin = { status: 'COMPLETED', rankFound: 2, topCompetitors: ['Target spelling', 'Different saved spelling', 'Target spelling'] };
  assert.deepEqual(appleCapturedResults(pin), [
    { position: 1, name: 'Target spelling', isTarget: false },
    { position: 2, name: 'Different saved spelling', isTarget: true },
    { position: 3, name: 'Target spelling', isTarget: false },
  ]);
  assert.deepEqual(appleCapturedResults({ status: 'COMPLETED', rankFound: null, topCompetitors: ['A', null, 'C'] }), []);
  assert.deepEqual(appleCapturedResults({ ...pin, status: 'FAILED' }), []);
});

test('CSV preserves missing ranks, escapes formulas and quotes, and excludes authorized media URLs', () => {
  const csv = appleReportCsv({
    id: 'scan1', keyword: '=SUM(1,2)', targetBusiness: 'Joe, "Best" Plumbing',
    pins: [
      { id: 'point1', rowIdx: 0, colIdx: 1, lat: 30, lng: -97, city: 'Abmps', zip: '78701', status: 'COMPLETED', rankFound: null, topCompetitors: [], videoUrl: '/api/proof/private-token?share=protected' },
      { id: 'point2', rowIdx: 1, colIdx: 0, lat: 30.1, lng: -97.1, city: '@SUM(A1)', status: 'FAILED', rankFound: null, topCompetitors: null },
    ],
  });
  assert.match(csv, /"'=SUM\(1,2\)"/);
  assert.match(csv, /"Joe, ""Best"" Plumbing"/);
  assert.match(csv, /"point1",1,2,30,-97,"ZIP 78701","COMPLETED","","Apple Maps returned no results",0,"Yes"/);
  assert.match(csv, /"'@SUM\(A1\)"/);
  assert.match(csv, /"FAILED","","Search failed; no confirmed ranking","","No"/);
  assert.ok(!csv.includes('protected') && !csv.includes('/api/proof/'));
});

test('historical Apple search-box captures stay unknown and are not shown as businesses', () => {
  const keyword = 'personal injury attorneys near me';
  const pin = { status: 'COMPLETED', rankFound: null, topCompetitors: [keyword] };
  assert.equal(appleRankObservation(pin, keyword).state, 'unavailable');
  assert.match(appleRankObservation(pin, keyword).detail, /search query/);
  assert.deepEqual(appleCapturedResults(pin, keyword), []);
  const summary = appleReportSummary([pin], keyword);
  assert.equal(summary.observed, 0);
  assert.equal(summary.top3Rate, null);
  assert.equal(summary.notFound, 0);
  assert.equal(appleRankObservation({ ...pin, rankFound: 1, topCompetitors: [' Personal Injury Attorneys Near Me ', 'Other firm'] }, keyword).state, 'unavailable');
  const csv = appleReportCsv({ id: 'old-apple', keyword, targetBusiness: 'Target firm', pins: [{ ...pin, id: 'p1', rowIdx: 1, colIdx: 1, lat: 40, lng: -73 }] });
  assert.match(csv, /Saved list contains the search query/);
  assert.ok(!csv.includes('Business not found'));
});

test('contradictory ranks and saved error screens remain unknown while rank-only legacy pins survive', () => {
  for (const pin of [
    { rankFound: 3, topCompetitors: ['A', 'B'] },
    { rankFound: 1, topCompetitors: [] },
    { rankFound: 1, topCompetitors: ['A', null] },
    { rankFound: null, topCompetitors: ['Cannot Complete Request'] },
    { rankFound: 1, topCompetitors: ["Your current browser isn't supported."] },
  ]) {
    const point = { ...pin, status: 'COMPLETED' };
    assert.equal(appleRankObservation(point).state, 'unavailable');
    assert.equal(appleReportSummary([point]).observed, 0);
    assert.deepEqual(appleCapturedResults(point), []);
  }
  assert.equal(appleRankObservation({ status: 'COMPLETED', rankFound: 21, topCompetitors: null }).rank, 21);
});

test('Apple share and owner points use the matching receipt scope and exclude raw capture metadata', async () => {
  const { appleReportPoint } = await import('../apps/nextjs/src/lib/appleReportPoint');
  const pin = {
    id: 'p1', rowIdx: 1, colIdx: 2, status: 'COMPLETED', startedAt: null,
    lat: 40, lng: -73, zip: '11743', city: 'Huntington', stateCode: 'NY',
    rankFound: 1, topCompetitors: ['lawyer near me'],
    videoUrl: 'private/video', metaJsonUrl: 'private/meta', dumpsTarUrl: 'private/bundle',
    proxyMeta: { assignedDeviceId: 'private/device' }, insights: { ai: { named: ['unrelated'] } },
  };
  const share = appleReportPoint(pin, 'lawyer near me', 'token', true);
  assert.equal(share.videoUrl, '/api/proof/p1?kind=video&share=token');
  assert.equal(share.metaJsonUrl, null);
  assert.equal(share.dumpsTarUrl, null);
  assert.equal(share.rankFound, null);
  assert.equal(share.topCompetitors, null);
  assert.equal(appleRankObservation(share).state, 'unavailable');
  assert.match(appleRankObservation(share).detail, /search query/);
  assert.equal(share.lat, 40);
  assert.doesNotMatch(JSON.stringify(share), /private\/|insights|proxyMeta|assignedDeviceId/);
  const owner = appleReportPoint(pin, 'lawyer near me', null, false);
  assert.equal(owner.metaJsonUrl, '/api/proof/p1?kind=meta&format=receipt');
  assert.equal(owner.dumpsTarUrl, null);
  assert.equal(appleReportPoint(pin, 'lawyer near me', null, true).dumpsTarUrl, '/api/proof/p1?kind=bundle');
});

test('Apple receipt agrees with the report and contains only the Apple capture result', async () => {
  const { customerReceipt } = await import('../apps/nextjs/src/lib/receipt');
  const pin = {
    rowIdx: 0, colIdx: 0, lat: 40, lng: -73, zip: '11743', city: 'Huntington', stateCode: 'NY',
    status: 'COMPLETED', rankFound: null, topCompetitors: ['Cannot Complete Request'],
    hasAiOverview: true, targetCitedInAi: true, evidenceSha256: 'a'.repeat(64),
    scan: { keyword: 'lawyer', targetBusiness: 'Target', targetType: 'mobile_apple' },
  };
  const receipt = customerReceipt({ observedModel:'private-device', locationSource:'private-source' }, pin);
  assert.equal(receipt.result.rank, null);
  assert.deepEqual(receipt.result.topResults, []);
  assert.match(JSON.stringify(receipt), /"state":"unavailable"/);
  assert.doesNotMatch(JSON.stringify(receipt), /private-|aiOverview|googleLocation|namedInAi/i);
});

test('homepage results remain available on the receipt and never become a grid rank or geographic absence', async () => {
  const { appleReportPoint } = await import('../apps/nextjs/src/lib/appleReportPoint');
  const { customerReceipt } = await import('../apps/nextjs/src/lib/receipt');
  const proxyMeta = { appleSearchMethod: 'homepage_search', appleSearchArea: 'unverified', appleSessionRank: 2, privateKey: 'private/proxy' };
  const stored = {
    id: 'p1', rowIdx: 0, colIdx: 1, status: 'COMPLETED', startedAt: null,
    lat: 40, lng: -73, zip: '11743', city: 'Huntington', stateCode: 'NY', rankFound: null,
    topCompetitors: ['A', 'Target'], proxyMeta, videoUrl: 'private/video', metaJsonUrl: 'private/meta', dumpsTarUrl: 'private/bundle',
  };
  for (const token of [null, 'share-token']) {
    const point = appleReportPoint(stored, 'lawyer', token, false);
    assert.equal(appleRankObservation(point).state, 'unavailable');
    assert.equal(appleCaptureObservation(point).rank, 2);
    assert.deepEqual(appleCapturedResults(point).map(row => [row.name, row.isTarget]), [['A', false], ['Target', true]]);
    const summary = appleReportSummary([point]);
    assert.deepEqual([summary.completed, summary.observed, summary.notFound, summary.top3Rate], [1, 0, 0, null]);
    const csv = appleReportCsv({ id: 'scan', keyword: 'lawyer', targetBusiness: 'Target', pins: [point] });
    assert.match(csv, /"COMPLETED","","Apple Maps search area unverified",2,"Yes","unverified",2,"Position 2 in the captured Apple Maps results"/);
    assert.doesNotMatch(JSON.stringify(point), /proxyMeta|private\/|privateKey/);
  }
  const receipt = customerReceipt({ proxyCheck: proxyMeta }, {
    ...stored, evidenceSha256: null, hasAiOverview: false, targetCitedInAi: false,
    scan: { keyword: 'lawyer', targetBusiness: 'Target', targetType: 'mobile_apple' },
  });
  assert.equal(receipt.result.rank, null);
  assert.deepEqual(receipt.result.topResults, ['A', 'Target']);
  assert.ok('phoneSession' in receipt && receipt.phoneSession?.rank === 2);
  assert.ok('appleSearchArea' in receipt && receipt.appleSearchArea === 'unverified');
  assert.doesNotMatch(JSON.stringify(receipt), /private\/|privateKey/);
  for (const topCompetitors of [[], ['Other']]) {
    const absent = appleReportPoint({ ...stored, topCompetitors, proxyMeta: { ...proxyMeta, appleSessionRank: null } }, 'lawyer', null, false);
    assert.equal(appleCaptureObservation(absent).state, 'not_found');
    assert.equal(appleCaptureObservation(absent).noResults, !topCompetitors.length);
    assert.equal(appleReportSummary([absent]).notFound, 0);
  }
  for (const appleSessionRank of [undefined, '2', 3, -1]) {
    const invalid = appleReportPoint({ ...stored, proxyMeta: { ...proxyMeta, appleSessionRank } }, 'lawyer', null, false);
    assert.equal(appleCaptureObservation(invalid).state, 'unavailable');
    assert.deepEqual(appleCapturedResults(invalid), []);
    assert.equal(invalid.appleSessionRank, undefined);
  }
});
