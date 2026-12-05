import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadOrganicReport,
  organicDomainMatches,
  organicPositionLabel,
  organicReportSummary,
  type OrganicPoint,
  type OrganicReportPage,
} from '../apps/nextjs/src/lib/reportOrganicClient';

function point(id: string, patch: Partial<OrganicPoint> = {}): OrganicPoint {
  return {
    id, r: Number(id.replace(/\D/g, '')) || 0, c: 0, area: 'Lakeland, FL', at: '2026-12-05T12:00:00.000Z',
    organic: { v: 1, state: 'captured', source: 'serp.xml', positionBasis: 'captured_web_results', depth: 3, results: [
      { position: 1, domain: 'rival.com', url: 'rival.com', title: 'A rival website' },
      { position: 2, domain: 'example.com', url: 'example.com › services', title: 'Business services' },
      { position: 3, domain: 'another.com', url: 'https://another.com/services', title: 'Another website' },
    ] },
    target: { domain: 'example.com', status: 'found', position: 2, depth: 3 },
    ...patch,
  };
}
const unavailable = (id: string, state: 'not_captured' | 'unreadable' | 'unsupported') => point(id, {
  organic: { v: 1, state, source: state === 'unreadable' ? 'serp.xml' : null, positionBasis: 'captured_web_results', depth: 0, results: [] },
  target: { domain: 'example.com', status: 'unavailable', position: null, depth: 0 },
});
const page = (index: number, points: OrganicPoint[], total = points.length): OrganicReportPage => ({
  scanId: 'authorized-scan', keyword: 'plumber near me', domain: 'example.com', domainSource: 'scan', targetType: 'mobile_chrome',
  totalPoints: total, page: index, nextPage: (index + 1) * 8 < total ? index + 1 : null, revision: 'a'.repeat(64), pins: points,
});
const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => value });

test('organic headline totals exclude unavailable evidence and missing identity from their proper denominators', () => {
  const first = point('1');
  const second = point('2', { target: { ...first.target, position: 6, depth: 8 }, organic: { ...first.organic, depth: 8 } });
  const absent = point('3', { target: { ...first.target, status: 'not_found_in_capture', position: null } });
  const missingDomain = point('4', { target: { domain: null, status: 'domain_missing', position: null, depth: 3 } });
  const pins = [first, second, absent, missingDomain, unavailable('5', 'not_captured'), unavailable('6', 'unreadable'), unavailable('7', 'unsupported')];
  const totals = organicReportSummary({ pins, totalPoints: pins.length });
  assert.deepEqual(totals, { total: 7, captured: 4, assessed: 3, found: 2, notCaptured: 1, unreadable: 1, unsupported: 1, best: 2, average: 4 });
});

test('organic absence is limited to captured depth and is never a 10+ or fabricated ranking', () => {
  const captured = point('1');
  assert.equal(organicPositionLabel(captured), '#2');
  assert.equal(organicPositionLabel(point('2', { target: { ...captured.target, status: 'not_found_in_capture', position: null } })), 'Not in 3 captured results');
  assert.equal(organicPositionLabel(point('3', { target: { domain: null, status: 'domain_missing', position: null, depth: 3 } })), 'Domain not set');
  for (const state of ['not_captured', 'unreadable', 'unsupported'] as const) {
    assert.equal(organicPositionLabel(unavailable('4', state)), 'Unknown');
    const totals = organicReportSummary({ pins: [unavailable('4', state)], totalPoints: 1 });
    assert.equal(totals.assessed, 0);
    assert.equal(totals.best, null);
    assert.equal(totals.average, null);
  }
});

test('tracked website highlighting accepts its subdomains without accepting lookalikes', () => {
  assert.equal(organicDomainMatches('www.EXAMPLE.com', 'example.com'), true);
  assert.equal(organicDomainMatches('services.example.com', 'www.example.com'), true);
  assert.equal(organicDomainMatches('notexample.com', 'example.com'), false);
  assert.equal(organicDomainMatches('example.com.other.test', 'example.com'), false);
  assert.equal(organicDomainMatches('example.com', null), false);
});

test('all organic pages load serially through the authorized route with revision and cancellation signal', async () => {
  const points = Array.from({ length: 17 }, (_, index) => point(String(index)));
  const calls: string[] = [], progress: number[] = [];
  const controller = new AbortController();
  let active = 0;
  const result = await loadOrganicReport('approved-share-token', true, {
    expectedScanId: 'authorized-scan', signal: controller.signal,
    onProgress: (count) => progress.push(count),
    request: async (url, options) => {
      calls.push(url); active++;
      assert.equal(active, 1);
      assert.equal(options.signal, controller.signal);
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'same-origin');
      assert.equal(options.method, undefined, 'only the default read-only GET is used');
      const index = Number(new URL(url, 'https://stakeout.test').searchParams.get('page'));
      await Promise.resolve(); active--;
      return ok(page(index, points.slice(index * 8, index * 8 + 8), points.length));
    },
  });
  assert.equal(result.pins.length, 17);
  assert.deepEqual(progress, [8, 16, 17]);
  assert.equal(calls[0], '/api/share/approved-share-token/organic?page=0');
  assert.equal(calls[1], '/api/share/approved-share-token/organic?page=1&revision=' + 'a'.repeat(64));
  assert.equal(calls.length, 3);
  assert.equal(result.domainSource, 'scan');
});

test('private organic reports retain the scan route and reject a response for another scan', async () => {
  await assert.rejects(loadOrganicReport('owned-scan', false, {
    expectedScanId: 'authorized-scan', request: async (url) => {
      assert.equal(url, '/api/scans/owned-scan/organic?page=0');
      return ok({ ...page(0, [point('1')]), scanId: 'another-scan' });
    },
  }), /does not match this report/);
});

test('cancelling a tab load stops pagination even if the completed fetch ignores abort', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(loadOrganicReport('owned-scan', false, {
    expectedScanId: 'authorized-scan', signal: controller.signal,
    onProgress: () => controller.abort(),
    request: async () => { calls++; return ok(page(0, Array.from({ length: 8 }, (_, i) => point(String(i))), 9)); },
  }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('revision or identity changes while paging cannot produce mixed organic totals', async () => {
  for (const patch of [
    { revision: 'b'.repeat(64) }, { totalPoints: 10 }, { domain: 'changed.test' }, { domainSource: 'account' },
  ]) {
    let calls = 0;
    await assert.rejects(loadOrganicReport('owned-scan', false, {
      expectedScanId: 'authorized-scan', request: async () => ++calls === 1
        ? ok(page(0, Array.from({ length: 8 }, (_, i) => point(String(i))), 9))
        : ok({ ...page(1, [point('8')], 9), ...patch }),
    }), /changed while/);
  }
});

test('duplicate points and an incomplete final page cannot become successful organic reports', async () => {
  for (const tail of [[point('0')], []]) {
    let calls = 0;
    await assert.rejects(loadOrganicReport('owned-scan', false, {
      expectedScanId: 'authorized-scan', request: async () => ok(++calls === 1 ? page(0, Array.from({ length: 8 }, (_, i) => point(String(i))), 9) : page(1, tail, 9)),
    }), /repeated point|incomplete/);
  }
});

test('nonsequential continuations and failures reject without a partial snapshot', async () => {
  await assert.rejects(loadOrganicReport('owned-scan', false, {
    expectedScanId: 'authorized-scan', request: async () => ok({ ...page(0, [point('0')], 9), nextPage: 0 }),
  }), /incomplete/);
  let calls = 0;
  await assert.rejects(loadOrganicReport('owned-scan', false, {
    expectedScanId: 'authorized-scan', request: async () => ++calls === 1
      ? ok(page(0, Array.from({ length: 8 }, (_, i) => point(String(i))), 9))
      : { ok: false, status: 409, json: async () => ({}) },
  }), /changed while/);
});

test('malformed or contradictory found evidence cannot invent a numbered website result', async () => {
  const captured = point('1');
  for (const pin of [
    { ...captured, organic: { ...captured.organic, state: 'unreadable' } },
    { ...captured, target: { ...captured.target, position: null } },
    { ...captured, organic: { ...captured.organic, results: [{ position: '1', domain: 'example.com', url: 'example.com', title: 'Title' }] } },
  ]) {
    await assert.rejects(loadOrganicReport('owned-scan', false, {
      expectedScanId: 'authorized-scan', request: async () => ok(page(0, [pin as OrganicPoint])),
    }), /could not be read/);
  }
});

test('an empty completed-point set is valid but provides no measured website position', async () => {
  const result = await loadOrganicReport('owned-scan', false, {
    expectedScanId: 'authorized-scan', request: async () => ok(page(0, [])),
  });
  const totals = organicReportSummary(result);
  assert.equal(totals.total, 0);
  assert.equal(totals.captured, 0);
  assert.equal(totals.best, null);
  assert.equal(totals.average, null);
});
