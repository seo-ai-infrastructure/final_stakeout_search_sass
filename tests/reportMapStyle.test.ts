import test from 'node:test';
import assert from 'node:assert/strict';
import { reportAiStyle, reportLocalStyle, reportOneBox, reportPackReading, reportPackStyle, REPORT_MAP_COLORS } from '../apps/nextjs/src/lib/reportMapStyle';
import { aiKind, aiLabels } from '../apps/nextjs/private-studio/overview.mjs';

const parsed = { v: 288, status: 'parsed', featured: null, named: false, listingCitedAsSource: false, listingInSources: null, websiteCited: false, citedSites: ['example.com'] };
const pin = (hasAiOverview: boolean, presence = parsed) => ({ hasAiOverview, targetCitedInAi: false, insights: { ai: { shown: hasAiOverview, presence } } });

test('report map uses the reference palette without changing observed local ranks', () => {
  for (const rank of [1, 2, 3, 4, 5, 9, 10, 11, 20]) {
    const v = reportLocalStyle('COMPLETED', rank);
    assert.equal(v.text, String(rank));
    assert.equal(v.fill, rank === 1 ? REPORT_MAP_COLORS.first : rank <= 3 ? REPORT_MAP_COLORS.top3 : rank <= 10 ? REPORT_MAP_COLORS.lower : REPORT_MAP_COLORS.absent);
  }
  assert.equal(reportLocalStyle('COMPLETED', null).text, 'NF');
  assert.equal(reportLocalStyle('FAILED', null).text, '×');
});

test('pack map distinguishes captured-list misses and both OneBox outcomes for targets and projections', () => {
  const style = (p: Parameters<typeof reportPackReading>[0], projected?: number | null) =>
    reportPackStyle(p.status ?? 'COMPLETED', reportPackReading(p, projected));
  const lists = { rankFound: null, topCompetitors: ['Rival', 'Second'], proxyMeta: { finderShown: true } };
  const miss = style(lists);
  assert.equal(miss.text, '20+');
  assert.equal(miss.detail, 'No top-20 rank recorded in the captured local results');
  assert.equal(miss.fill, REPORT_MAP_COLORS.absent);
  assert.equal(style(lists, 2).text, '2');
  assert.equal(style(lists, 21).text, '20+');
  assert.equal(style(lists, null).text, '20+');

  const panel = { rankFound: null, topCompetitors: ['Rival'], proxyMeta: { finderShown: false, rankFrom: 'single_business' } };
  const other = style(panel);
  const own = style({ ...panel, rankFound: 1 });
  assert.equal(own.text, '1-Box');
  assert.equal(other.text, '1-Box');
  assert.notEqual(other.fill, own.fill);
  assert.notEqual(other.fill, miss.fill);
  assert.match(own.detail, /This business held the OneBox/);
  assert.match(other.detail, /Another business held the OneBox/);
  assert.deepEqual(style(panel, 1), own);
  assert.deepEqual(style(panel, null), other);
  assert.deepEqual(style({ ...panel, rankFound: 1 }, null), other);
  assert.equal(style({ ...panel, topCompetitors: [] }).text, '?');

  const mixed = { ...panel, packRank: { kind: 'outside' as const } };
  assert.equal(style(mixed).text, '20+');
  assert.equal(style(mixed, 1).text, '?');
  assert.equal(style({ rankFound: null }).text, '?');
  assert.equal(style({ ...lists, proxyMeta: { finderShown: false, rankFrom: 'ai_overview_list' } }, 1).text, '–');
  assert.equal(style({ ...lists, status: 'FAILED' }).text, '×');
  assert.equal(style({ ...lists, status: 'RUNNING' }).text, '…');
});

test('OneBox evidence identifies the holder only for confirmed, completed local results', () => {
  const panel = { status: 'COMPLETED', rankFound: null, topCompetitors: ['Rival'], proxyMeta: { finderShown: false, rankFrom: 'single_business' } };
  const view = (p: Parameters<typeof reportOneBox>[0], surface = 'mobile_chrome') => reportOneBox(p, surface, 'Target');
  assert.equal(view(panel)?.holder, 'Rival');
  assert.equal(view(panel)?.own, false);
  assert.equal(view({ ...panel, rankFound: 1, topCompetitors: [] })?.holder, 'Target');
  assert.equal(view({ ...panel, topCompetitors: ['Target'] }, 'mobile_google')?.own, true);
  assert.equal(view({ ...panel, topCompetitors: ['Rival', 'Second'] }), null);
  assert.equal(view({ ...panel, topCompetitors: [] }), null);
  assert.equal(view({ ...panel, topCompetitors: ['   '] }), null);
  assert.equal(view({ ...panel, packRank: { kind: 'unknown' } }), null);
  assert.equal(view({ ...panel, packRank: { kind: 'outside' } }), null);
  assert.equal(view({ ...panel, packRank: { kind: 'ranked', rank: 1 } }), null);
  assert.equal(view({ ...panel, status: 'FAILED', packRank: { kind: 'own_onebox' } }), null);
  assert.equal(view({ ...panel, status: 'RUNNING' }), null);
  assert.equal(view(panel, 'mobile_maps'), null);
  assert.equal(view(panel, 'mobile_apple'), null);
});

test('the raw-false/parsed v288 regression remains no AIO, with no trigger ring or cross', () => {
  const v = reportAiStyle(pin(false), { position: 3, projectedVisible: true });
  assert.equal(v.triggered, false);
  assert.equal(v.text, '–');
  assert.equal(v.fill, REPORT_MAP_COLORS.neutral);
  assert.equal(reportAiStyle(pin(true)).text, '×');
  assert.equal(reportAiStyle(pin(true)).triggered, true);
});

test('an AI Overview without the business reads as it does in Reporting 2.0', () => {
  assert.equal(aiLabels.missing, 'Not included');
  assert.ok(reportAiStyle(pin(true)).detail.startsWith(aiLabels.missing + ':'));
  assert.equal(aiKind({ shown: true, ai: false }), 'missing');
});

test('AI reference symbols keep placement and overlapping evidence distinct', () => {
  const featured = (position: number, after_expansion: boolean) => ({ ...pin(true), insights: { ai: { presence: { ...parsed, featured: { kind: 'card', card_position: position, after_expansion }, named: true, websiteCited: 'verified' } } } });
  assert.equal(reportAiStyle(featured(1, false)).fill, REPORT_MAP_COLORS.first);
  assert.equal(reportAiStyle(featured(1, true)).fill, REPORT_MAP_COLORS.lower);
  assert.equal(reportAiStyle(featured(8, false)).text, '8');
  assert.equal(reportAiStyle({ ...pin(true), insights: { ai: { presence: { ...parsed, named: true, websiteCited: 'verified' } } } }).text, 'TXT');
  assert.equal(reportAiStyle({ ...pin(true), insights: { ai: { presence: { ...parsed, status: 'unparsed' } } } }).text, '?');
});

test('on a partial Finder page only observed competitor positions are known', () => {
  const partial = { status: 'COMPLETED', finderTruncated: true, topCompetitors: ['First', 'Second'] };
  const absent = { ...partial, packRank: { kind: 'unknown' as const } };
  assert.deepEqual(reportPackReading(absent), { kind: 'unknown' });
  assert.deepEqual(reportPackReading(absent, 2), { kind: 'ranked', rank: 2 });
  assert.deepEqual(reportPackReading({ ...partial, packRank: { kind: 'ranked', rank: 1 } }, null), { kind: 'unknown' });
  assert.deepEqual(reportPackReading({ ...absent, status: 'FAILED' }, 2), { kind: 'unknown' });
});
