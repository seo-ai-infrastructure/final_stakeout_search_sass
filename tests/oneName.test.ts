import test from 'node:test';
import assert from 'node:assert/strict';
import { asScanned, reportNames, swapName, underReportName } from '../packages/core/clientNames';
import { historyQuery } from '../apps/nextjs/src/lib/visibilityHistory';

// One listing Google renamed twice, and another branch of the same company.
const first = { targetBusiness: 'Example Guard Security Springfield', targetKgmid: null };
const second = { targetBusiness: 'Springfield Security Example Guard', targetKgmid: '/g/one' };
const now = { targetBusiness: 'Springfield Security Patrol Example Guard', targetKgmid: '/g/one' };
const branch = { targetBusiness: 'Example Guard Shelbyville', targetKgmid: '/g/two' };
const merges = {
  'example guard security springfield': 'Springfield Security Example Guard',
  'springfield security example guard': 'Springfield Security Patrol Example Guard',
};
const known = [now, second, first, branch];
const names = reportNames(known, merges);

test('every earlier name of a merged listing reads as the newest one, through a chain of merges', () => {
  for (const s of [first, second, now]) assert.equal(names.name(s), now.targetBusiness);
  assert.equal(names.id(first), '/g/one');
  assert.deepEqual(names.aliases(now).sort(), [first, second, now].map((s) => s.targetBusiness).sort());
  assert.ok(names.same(first, now) && names.same(second, first));
});

test('another branch keeps its name and its own scans, even filed under the same client', () => {
  assert.equal(names.name(branch), branch.targetBusiness);
  const filed = reportNames(known, { ...merges, 'example guard shelbyville': now.targetBusiness });
  assert.equal(filed.name(branch), branch.targetBusiness);
  assert.equal(filed.same(branch, now), false);
  assert.equal(filed.aliases(now).includes(branch.targetBusiness), false);
  // The same name at another place, under its own Google ID.
  assert.equal(filed.same({ ...second, targetKgmid: '/g/two' }, now), false);
});

test('an account with no merges reads exactly as before', () => {
  assert.equal(reportNames(known, {}), asScanned);
  const scan = { ...first, pins: [{ topCompetitors: ['x'] }] };
  assert.equal(underReportName(scan, asScanned), scan);
  assert.equal(underReportName({ ...now, pins: [] }, names).recordedBusiness, undefined);
});

test('lists take the new name, ranks and Google’s own sentences do not change', () => {
  const pin = {
    rankFound: 2, aiOverviewText: `${first.targetBusiness} offers patrols.`,
    topCompetitors: ['Rival Co', first.targetBusiness.toUpperCase()],
    insights: { ai: { named: [first.targetBusiness], presence: { evidence: [{ text: `${first.targetBusiness} offers patrols.` }] } } },
    proxyMeta: { panel: { name: first.targetBusiness }, rankFrom: 'finder' }, startedAt: new Date(0),
  };
  const out = underReportName({ ...first, pins: [pin] }, names);
  const p = out.pins[0] as typeof pin;
  assert.equal(out.recordedBusiness, first.targetBusiness);
  assert.equal(out.targetKgmid, '/g/one');
  assert.deepEqual(p.topCompetitors, ['Rival Co', now.targetBusiness]);
  assert.deepEqual(p.insights.ai.named, [now.targetBusiness]);
  assert.equal(p.proxyMeta.panel.name, now.targetBusiness);
  assert.equal(p.rankFound, 2);
  assert.equal(p.aiOverviewText, pin.aiOverviewText);
  assert.equal(p.insights.ai.presence.evidence[0].text, pin.aiOverviewText);
  assert.equal(pin.topCompetitors[1], first.targetBusiness.toUpperCase(), 'the saved scan is not touched');
  assert.equal(swapName(p.startedAt, 'a', 'b'), p.startedAt);
});

test('the client report’s history asks for every name of the listing, and for shared scans only on a share link', () => {
  const scope = { userId: 'u', business: now.targetBusiness, names: names.aliases(now), anchorId: 'a', sharedOnly: true };
  const where = historyQuery(scope, new Date(0)).where;
  assert.deepEqual(where.targetBusiness, { in: names.aliases(now), mode: 'insensitive' });
  assert.deepEqual((where as { shareToken?: unknown }).shareToken, { not: null });
  assert.deepEqual(historyQuery({ ...scope, names: [now.targetBusiness] }, new Date(0)).where.targetBusiness, { equals: now.targetBusiness, mode: 'insensitive' });
});
