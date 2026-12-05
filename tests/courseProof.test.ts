import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { CourseProofCaseStudy, CourseProofSource } from '../apps/nextjs/src/lib/courseProofContent';

const content: CourseProofCaseStudy = JSON.parse(readFileSync(new URL('../apps/nextjs/src/content/course/bjb-proof-case-study.json', import.meta.url), 'utf8'));
const source: CourseProofSource = JSON.parse(readFileSync(new URL('../apps/nextjs/src/content/course/bjb-proof-source.json', import.meta.url), 'utf8'));

test('the gated original preserves the exact uploaded source, separate from display content', () => {
  const bytes = Buffer.from(source.html, 'utf8');
  assert.equal(bytes.byteLength, 47143);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '9cca56c3069c1af88ddbb160e686a9b769fbd85b3b210affefd330defbc28920');
  assert.equal(source.sha256, content.source.sha256);
  assert.equal(source.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(source.filename, 'BJB_Proof_Screenshot_Studio.html');
  assert.equal(content.source.filename, source.filename);
  assert.equal((source.html.match(/contenteditable="true"/g) ?? []).length, 171, 'download preserves the supplied editable studio');
  assert.ok(!('html' in content.source), 'case-study payload contains source metadata, never executable HTML');
});

test('all eleven call rows retain source values and disclose the unreconciled headline scope', () => {
  const firstTable = source.html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const rows = [...firstTable.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((match) =>
    [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => cell[1].replace(/<[^>]*>/g, '').trim()),
  );
  assert.equal(rows.length, 11);
  assert.equal(content.callPages.rows.length, rows.length);
  for (let i = 0; i < rows.length; i++) {
    const row = content.callPages.rows[i], saved = rows[i];
    assert.equal(row.activeUsers, Number(saved[3].replaceAll(',', '')));
    assert.equal(row.views, Number(saved[4].replaceAll(',', '')));
    assert.equal(row.calls, Number(saved[5].replaceAll(',', '')));
    assert.equal(row.callRatePct, Number(saved[6].replace('%', '')));
    assert.equal(row.averageEngagement, saved[7]);
    assert.equal(row.callRatePct, Math.round(row.calls / row.activeUsers * 1000) / 10);
  }
  const total = content.callPages.rows.reduce((sum, row) => sum + row.calls, 0);
  assert.equal(total, 214);
  assert.equal(content.callPages.tableCalls, total);
  assert.equal(content.callPages.reportedCalls, 206);
  assert.equal(total - content.callPages.rows.find((row) => row.path === '/results')!.calls, 206);
  assert.match(content.callPages.totalNote, /206.*214/);
  assert.match(content.callPages.totalNote, /scope was not specified/);
  assert.match(content.callPages.rateNote, /not verified unique-caller/);
});

test('relative windows, mixed channels and intake uncertainty stay explicit', () => {
  assert.match(content.callPages.period, /^30-day/);
  assert.match(content.valueContext.mobile.period, /^60-day/);
  assert.match(content.signedCases.period, /^Six-week/);
  assert.match(content.scanVisibility.period, /dates not supplied/);
  assert.match(content.provenance.description, /not an original GA4 export or an independent audit/);
  assert.match(content.provenance.channelNote, /do not isolate AI Overview traffic/);
  assert.equal(content.signedCases.rows.length, 6);
  assert.equal(content.signedCases.reportedRetainers, 34);
  assert.equal(content.signedCases.rows.reduce((sum, row) => sum + row.cases, 0), 34);
  const nyc = content.signedCases.rows.find((row) => row.market === 'New York City, NY')!;
  assert.equal(nyc.cases, 5);
  assert.equal(nyc.atLeast, true, '5+ is a lower bound, not exactly five');
  assert.match(content.signedCases.reconciliationNote, /at least 34/);
  assert.match(content.signedCases.attributionNote, /do not establish an AI or GBP origin/);
  assert.match(content.signedCases.attributionNote, /11 of the reported 34/);
  assert.equal(content.scanVisibility.rows.length, 4);
  assert.deepEqual(content.scanVisibility.aio, { keyword: 'personal injury lawyer near me', shown: 25, total: 25 });
  assert.match(content.scanVisibility.note, /separate measurements/);
});

test('benchmark comparisons use supplied arithmetic without turning values into realized savings', () => {
  const value = content.valueContext;
  assert.equal(value.benchmark.sampleSpend / value.benchmark.sampleLeads, value.benchmark.perCall);
  assert.equal(value.benchmark.perCall, 353);
  assert.equal(value.benchmark.reportedSpend, 160789);
  for (const row of value.rows) assert.equal(row.equivalent, row.calls * value.benchmark.perCall);
  assert.match(value.comparisonNote, /not demonstrated savings, revenue/);
  assert.match(value.settlementNote, /not linked to this six-week intake cohort/);
  assert.deepEqual(value.settlementExamples.map((row) => row.amount), [2100000, 985000, 900000]);
  assert.equal(value.mobile.users, 1846);
  assert.equal(value.mobile.total, 2690);
  assert.equal(Math.round(value.mobile.users / value.mobile.total * 1000) / 10, value.mobile.percentage);
});
