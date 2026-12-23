import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PREVIEWS, TOOLS, WRITES, callSummary, rpcAnswer, toolCall, undoOf, type Call } from '../packages/core/agentTools';
import { scanDiagnosis, type DiagPoint } from '../packages/core/scanDiagnosis';
import { firstLook } from '../packages/core/firstLook';

const C = { lat: 28.0, lng: -81.9 };
/** A point `miles` from the centre on a compass bearing (0 north, 90 east). */
const at = (miles: number, bearing: number, rank: number | null, first: string[] = ['Us Plumbing'], extra: Partial<DiagPoint> = {}): DiagPoint => {
  const r = Math.PI / 180, d = miles / 3958.8;
  const lat = Math.asin(Math.sin(C.lat * r) * Math.cos(d) + Math.cos(C.lat * r) * Math.sin(d) * Math.cos(bearing * r));
  const lng = C.lng * r + Math.atan2(Math.sin(bearing * r) * Math.sin(d) * Math.cos(C.lat * r), Math.cos(d) - Math.sin(C.lat * r) * Math.sin(lat));
  return { lat: lat / r, lng: lng / r, status: 'COMPLETED', rank, first, ...extra };
};

test('a scan’s diagnosis says where it is weak by direction and distance, and who is first there', () => {
  const pts: DiagPoint[] = [at(0, 0, 1)];
  for (const miles of [1, 2, 3, 4]) for (const b of [0, 45, 90, 135, 180, 270, 315]) pts.push(at(miles, b, 1));
  // Strong everywhere but the southwest, where a rival is first and the far points do not find it at all.
  pts.push(at(1, 225, 2), at(2, 225, 6, ['Rival Rooter', 'Other Co']), at(3, 225, null, ['Rival Rooter']), at(4, 225, null, ['Rival Rooter', 'Us Plumbing LLC']));
  const d = scanDiagnosis(C, pts, 'Us Plumbing')!;
  assert.equal(d.weakest?.direction, 'southwest');
  const sw = d.byDirection.find((x) => x.direction === 'southwest')!;
  assert.deepEqual([sw.points, sw.inTop3, sw.notFound, sw.averageRank], [4, 1, 2, 4]);
  assert.equal(d.byDirection.length, 8, 'the centre point has no direction');
  assert.equal(d.byDirection.reduce((n, x) => n + x.points, 0), 32);
  assert.equal(d.byDistance.length, 3);
  assert.equal(d.byDistance.reduce((n, x) => n + x.points, 0), 33);
  assert.ok(d.byDistance[2].band.startsWith('beyond ') && d.byDistance[2].notFound === 2);
  assert.deepEqual(d.firstWhereYouAreNot[0], { name: 'Rival Rooter', atPoints: 3, mostly: 'southwest' });
  assert.match(d.summary, /^In the top 3 at 30 of 33 points, not found at 2\. Weakest to the southwest: 3 of 4 points there are outside the top 3 \(2 not found\)\./);
  assert.match(d.summary, /Rival Rooter is first at 3 points, mostly to the southwest\./);

  // Strong everywhere: nothing is called weak. A page with no map pack, or a failed point, is left out.
  const good = scanDiagnosis(C, [...[0, 90, 180, 270].map((b) => at(2, b, 1)), at(1, 0, 2), at(3, 45, null, [], { noLocal: true }), at(3, 90, null, [], { status: 'FAILED' })], 'Us Plumbing')!;
  assert.equal(good.weakest, null);
  assert.equal(good.summary, 'In the top 3 at all 5 points.');
  assert.deepEqual(good.firstWhereYouAreNot, []);
  // Too little to say anything.
  assert.equal(scanDiagnosis(C, [at(1, 0, 1), at(1, 90, 4)], 'Us Plumbing'), null);
  // Weak points scattered evenly: said so, with no direction blamed.
  const even = scanDiagnosis(C, [0, 45, 90, 135, 180, 225, 270, 315].flatMap((b) => [at(1, b, 1), at(2, b, 8, ['Rival Rooter']), at(3, b, 1)]), 'Us Plumbing')!;
  assert.equal(even.weakest?.direction, undefined);
});

test('a website’s first look picks what to fix first from Search Console', () => {
  const look = firstLook({
    recent: { a: 120, b: 9000, c: 14.2 }, before: { a: 160, b: 9500, c: 13.1 },
    queries: [
      { key: 'emergency plumber lakeland', a: 6, b: 900, c: 7.4, wasA: 8 },
      { key: 'stuarts plumbing', a: 70, b: 400, c: 1.1, wasA: 72 },
      { key: 'water heater repair', a: 1, b: 700, c: 2.8, wasA: 2 },
      { key: 'drain cleaning', a: 4, b: 300, c: 5.0, wasA: 20 },
      { key: 'tiny search', a: 0, b: 5, c: 9, wasA: 0 },
    ],
    pages: [{ key: 'https://x.com/water-heaters', a: 10, b: 800, c: 6, wasA: 44 }, { key: 'https://x.com/', a: 90, b: 5000, c: 4, wasA: 92 }],
  });
  assert.equal(look.clicksChange, '-25%');
  assert.deepEqual(look.closeToTheTop.map((r) => r.search), ['emergency plumber lakeland', 'drain cleaning'], 'position 4 to 15 with real demand, busiest first');
  assert.deepEqual(look.shownButNotClicked.map((r) => r.search), ['water heater repair']);
  assert.deepEqual(look.losingSearches.map((r) => r.search), ['drain cleaning']);
  assert.deepEqual(look.losingPages.map((r) => r.page), ['https://x.com/water-heaters']);
  assert.equal(look.whatIdFixFirst.length, 3);
  assert.match(look.whatIdFixFirst[0], /water-heaters lost the most clicks \(44 down to 10\)/);
  assert.equal(look.topSearches[0].search, 'stuarts plumbing');
  const empty = firstLook({ recent: { a: 0, b: 0, c: null }, before: { a: 0, b: 0, c: null }, queries: [], pages: [] });
  assert.equal(empty.clicksChange, 'no clicks before to compare with');
  assert.match(empty.whatIdFixFirst[0], /no searches for this site/);
});

test('the new agent tools become the right requests, and say no to a bad call', () => {
  const L = { profile: 'p1', location: 'accounts/1/locations/2' };
  assert.deepEqual(toolCall('get_scan_point', { scanId: 'cmx0vzkv30005jvrp5x2', row: 2, col: 0 }), { route: 'scan-point', method: 'OP', query: { scanId: 'cmx0vzkv30005jvrp5x2', row: '2', col: '0' } });
  assert.equal(typeof toolCall('get_scan_point', { scanId: 'cmx0vzkv30005jvrp5x2', row: -1, col: 0 }), 'string');
  assert.equal((toolCall('wait_for_scan', { scanId: 'cmx0vzkv30005jvrp5x2', seconds: 900 }) as Call).query?.seconds, '50');
  assert.equal((toolCall('wait_for_scan', { scanId: 'cmx0vzkv30005jvrp5x2' }) as Call).query?.seconds, '40');
  assert.deepEqual((toolCall('share_scan', { scanId: 'cmx0vzkv30005jvrp5x2' }) as Call).body, { scanId: 'cmx0vzkv30005jvrp5x2', embed: false });
  assert.equal(typeof toolCall('share_scan', { scanId: '../x' }), 'string');
  assert.equal(typeof toolCall('website_first_look', { website: 'example.com' }), 'string');
  assert.equal((toolCall('website_first_look', { website: 'https://example.com' }) as Call).route, 'first-look');
  assert.equal((toolCall('list_agent_activity', { limit: 5000 }) as Call).query?.limit, '100');
  assert.equal(typeof toolCall('undo_change', { id: 'x' }), 'string');
  // A scan in the Maps app, when asked for; Google search otherwise.
  const scan = { keyword: 'plumber', business: 'Us', lat: 28, lng: -81 };
  assert.equal((toolCall('start_scan', scan) as Call).body?.targetType, 'mobile_chrome');
  assert.equal((toolCall('start_scan', { ...scan, searchIn: 'maps' }) as Call).body?.targetType, 'mobile_maps');
  assert.equal(typeof toolCall('start_scan', { ...scan, searchIn: 'bing' }), 'string');
  // The listing to follow, when it is given; left out, the scan's own handler looks for the saved one.
  assert.equal((toolCall('start_scan', { ...scan, googleId: ' /g/11c5wk8bxd ' }) as Call).body?.targetKgmid, '/g/11c5wk8bxd');
  assert.equal('targetKgmid' in (toolCall('start_scan', scan) as Call).body!, false);
  // Wording of its own goes only to a network the post is going to.
  const post = toolCall('create_post', { ...L, body: 'For Google', outlets: ['facebook'], captions: { facebook: ' For Facebook ', linkedin: 'Not going there' } }) as Call;
  assert.deepEqual(post.body?.captions, { facebook: 'For Facebook' });
  assert.equal((toolCall('create_post', { ...L, body: 'x', captions: { facebook: 'y' } }) as Call).body?.captions, undefined, 'no outlets, no captions');
  assert.match(toolCall('enqueue_post', { ...L, body: 'x', queue: 'q1', outlets: ['facebook'], captions: { facebook: 'y' } }) as string, /one text/);
  // The server lists them, says which change things, and which can be previewed.
  const listed = (rpcAnswer({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) as { result: { tools: { name: string; inputSchema: { properties: Record<string, unknown> }; annotations: { readOnlyHint: boolean } }[] } }).result.tools;
  for (const n of ['get_scan_point', 'wait_for_scan', 'website_first_look', 'list_agent_activity']) assert.equal(listed.find((t) => t.name === n)?.annotations.readOnlyHint, true, n);
  for (const n of ['share_scan', 'undo_change']) assert.equal(listed.find((t) => t.name === n)?.annotations.readOnlyHint, false, n);
  for (const t of listed) assert.equal('preview' in t.inputSchema.properties, PREVIEWS.has(t.name), t.name);
  for (const n of PREVIEWS) assert.ok(WRITES.has(n) && TOOLS.some((t) => t.name === n), n);
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length, 'no tool is listed twice');
});

test('the activity log says what a call did and what undoing it takes', () => {
  const L = { profile: 'p1', location: 'accounts/1/locations/2' };
  assert.equal(callSummary('update_listing', { ...L, description: 'x', regularHours: [] }, {}), 'Changed the description, the opening hours');
  assert.equal(callSummary('create_post', { ...L, body: 'x', scheduledAt: '2026-12-01T09:00:00-05:00', outlets: ['facebook', 'linkedin'] }, {}), 'Scheduled a post for 2026-12-01 09:00 (also Facebook and LinkedIn)');
  assert.equal(callSummary('start_scan', { keyword: 'plumber near me', gridSize: 7 }, {}), 'Started a 7×7 scan for “plumber near me”');
  assert.equal(callSummary('manage_action_links', { action: 'add', type: 'ONLINE_APPOINTMENT' }, {}), 'Added a online appointment link');
  assert.equal(callSummary('resolve_change', { action: 'revert' }, { done: false }), 'Left a change for a person to decide');
  assert.equal(callSummary('get_scan', {}, {}), null, 'a read needs no line');
  for (const n of WRITES) assert.equal(typeof callSummary(n, {}, {}), 'string', n + ' has a line');
  assert.deepEqual(undoOf('update_listing', L, { id: 'edit1', status: 'LIVE' }), { kind: 'edit', id: 'edit1' });
  assert.deepEqual(undoOf('create_post', L, { post: { id: 'a' }, alsoPosted: [{ outlet: 'facebook', id: 'b' }, { outlet: 'linkedin', error: 'x' }] }), { kind: 'post', ...L, ids: ['a', 'b'] });
  assert.equal(undoOf('create_post', L, { preview: true }), null);
  assert.equal(undoOf('update_attributes', L, {}), null, 'not something that can be put back from here');
});
