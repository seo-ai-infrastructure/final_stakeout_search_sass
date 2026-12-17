import test from 'node:test';
import assert from 'node:assert/strict';
import { reportAiStyle, reportLocalStyle, reportPackReading, reportPackStyle, REPORT_MAP_COLORS } from '../apps/nextjs/src/lib/reportMapStyle';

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

test('on the Pack rank map, 20+ is a red captured-list miss and only a competing OneBox is NF', () => {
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
  assert.equal(style(panel).text, 'NF');
  assert.equal(style(panel, 1).text, '1-Box');
  assert.equal(style(panel, null).text, 'NF');
  assert.equal(style({ ...panel, rankFound: 1 }).text, '1-Box');
  assert.equal(style({ ...panel, rankFound: 1 }, null).text, 'NF');
  assert.equal(style({ ...panel, topCompetitors: [] }).text, '?');

  const mixed = { ...panel, packRank: { kind: 'outside' as const } };
  assert.equal(style(mixed).text, '20+');
  assert.equal(style(mixed, 1).text, '?');
  assert.equal(style({ rankFound: null }).text, '?');
  assert.equal(style({ ...lists, proxyMeta: { finderShown: false, rankFrom: 'ai_overview_list' } }, 1).text, '–');
  assert.equal(style({ ...lists, status: 'FAILED' }).text, '×');
  assert.equal(style({ ...lists, status: 'RUNNING' }).text, '…');
});

test('the raw-false/parsed v288 regression remains no AIO, with no trigger ring or 10+', () => {
  const v = reportAiStyle(pin(false), { position: 3, projectedVisible: true });
  assert.equal(v.triggered, false);
  assert.equal(v.text, '–');
  assert.equal(v.fill, REPORT_MAP_COLORS.neutral);
  assert.equal(reportAiStyle(pin(true)).text, '10+');
  assert.equal(reportAiStyle(pin(true)).triggered, true);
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
