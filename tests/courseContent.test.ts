import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InputError } from '../packages/core/grid';
import { LESSONS } from '../apps/nextjs/src/lib/courseOffer';
import { MAX_COURSE_DESCRIPTION, MAX_COURSE_FILE_BYTES } from '../apps/nextjs/src/lib/courseContent';
import { assertCourseMutationRequest, courseDescription, courseFileDetails, courseLessonNumber, courseResourceId, courseResourceTitle, courseResourceUrl } from '../apps/nextjs/src/lib/courseValidation';

const root = join(__dirname, '..');
const req = createRequire(join(root, 'package.json'));
// Use the app's automatic JSX transform while executing the actual rendering component.
const component = { exports: {} as any };
const compiled = ts.transpileModule(readFileSync(join(root, 'apps/nextjs/src/components/marketing/CourseDescription.tsx'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
new Function('require', 'module', 'exports', compiled)(req, component, component.exports);
const { default: CourseDescription, LessonResources } = component.exports;
const invalid = (fn: () => unknown, status = 400) => assert.throws(fn, (e) => e instanceof InputError && e.status === status);

test('course validation: only actual lesson numbers and well-formed resource IDs are accepted', () => {
  assert.equal(courseLessonNumber(1), 1);
  assert.equal(courseLessonNumber(String(LESSONS.length)), LESSONS.length);
  for (const value of [0, -1, LESSONS.length + 1, 1.5, '1e0', '01', '1.0', '', null, true]) invalid(() => courseLessonNumber(value));
  assert.equal(courseResourceId('ABCDEF12-1234-4321-ABCD-1234567890AB'), 'abcdef12-1234-4321-abcd-1234567890ab');
  for (const value of ['../file', '', 'abc', null, {}]) invalid(() => courseResourceId(value));
});

test('course validation: display names and description length have explicit limits', () => {
  assert.equal(courseResourceTitle('  My\nWorkbook  '), 'My Workbook');
  invalid(() => courseResourceTitle('  '));
  invalid(() => courseResourceTitle('x'.repeat(161)));
  assert.equal(courseDescription('a\r\nb\rc'), 'a\nb\nc');
  assert.equal(courseDescription(''), '');
  assert.equal(courseDescription('x'.repeat(MAX_COURSE_DESCRIPTION)).length, MAX_COURSE_DESCRIPTION);
  invalid(() => courseDescription('x'.repeat(MAX_COURSE_DESCRIPTION + 1)));
  invalid(() => courseDescription('null\u0000byte'));
});

test('course validation: resource links allow HTTPS without credentials or control characters', () => {
  assert.equal(courseResourceUrl(' https://docs.google.com/spreadsheets/d/demo '), 'https://docs.google.com/spreadsheets/d/demo');
  for (const value of ['javascript:alert(1)', 'data:text/html,hi', 'http://example.com', 'https://user:pass@example.com', 'https://example.com/\nfile', '/local-file', 'https://']) invalid(() => courseResourceUrl(value));
});

test('course validation: documents, workbooks and ZIPs pass; executable names and path injection fail', () => {
  assert.deepEqual(courseFileDetails(' Workbook.PDF ', 12, 'application/pdf'), { filename: 'Workbook.PDF', size: 12, contentType: 'application/pdf' });
  assert.equal(courseFileDetails('SOP.docx', 1200, '').contentType, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(courseFileDetails('Data.csv', 100, 'application/vnd.ms-excel').contentType, 'text/csv');
  assert.equal(courseFileDetails('Assets.zip', 100, 'application/x-zip-compressed').contentType, 'application/zip');
  assert.equal(courseFileDetails('Workbook.xlsx', MAX_COURSE_FILE_BYTES, 'application/octet-stream').size, MAX_COURSE_FILE_BYTES);
  for (const name of ['../Workbook.pdf', 'folder/Workbook.pdf', 'folder\\Workbook.pdf', 'bad\rname.pdf', 'bad\u0000name.pdf', 'run.exe', 'page.html', 'image.svg', 'Workbook.pdf.exe', '__proto__', 'toString']) invalid(() => courseFileDetails(name, 1, ''));
  for (const size of [0, -1, 1.5, MAX_COURSE_FILE_BYTES + 1, '12', Infinity]) invalid(() => courseFileDetails('Workbook.pdf', size, ''));
  invalid(() => courseFileDetails('Workbook.pdf', 10, 'text/html'));
});

test('course validation: cookie-authenticated mutations require same origin and JSON', () => {
  const make = (headers: Record<string, string>) => new Request('https://www.stakeoutsearch.com/api/course', { method: 'POST', headers });
  assert.doesNotThrow(() => assertCourseMutationRequest(make({ origin: 'https://www.stakeoutsearch.com', 'content-type': 'application/json; charset=utf-8', 'sec-fetch-site': 'same-origin' })));
  invalid(() => assertCourseMutationRequest(make({ origin: 'https://other.example', 'content-type': 'application/json' })), 403);
  invalid(() => assertCourseMutationRequest(make({ 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })), 403);
  invalid(() => assertCourseMutationRequest(make({ origin: 'https://www.stakeoutsearch.com', 'content-type': 'text/plain' })), 415);
});

test('lesson descriptions render headings, lists, emphasis and safe links without executable HTML', () => {
  const text = '## Action steps\n\nUse **this workbook**.\n\n- Review the SOP\n- [Open sheet](https://docs.google.com/example)\n\n1. Start here\n2. Finish here\n\n<script>alert(1)</script>\n[bad](javascript:alert(1))\n[credentials](https://user:pass@example.com)';
  const html = renderToStaticMarkup(React.createElement(CourseDescription, { text }));
  assert.match(html, /<h3[^>]*>Action steps<\/h3>/);
  assert.match(html, /<strong[^>]*>this workbook<\/strong>/);
  assert.match(html, /<ul/);
  assert.match(html, /<ol start="1"/);
  assert.match(html, /href="https:\/\/docs.google.com\/example"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /<script|href="javascript:|href="https:\/\/user:pass/);
  assert.match(html, /&lt;script&gt;/);
});

test('lesson resource links always use the access-checked endpoint and previews have no downloads', () => {
  const resources = [
    { id: '10000000-0000-4000-8000-000000000001', kind: 'file', title: 'Workbook <draft>', filename: 'Workbook.pdf', size: 1200 },
    { id: '10000000-0000-4000-8000-000000000002', kind: 'link', title: 'Spreadsheet', url: 'https://private.example/sheet' },
  ];
  const html = renderToStaticMarkup(React.createElement(LessonResources, { lesson: 3, resources }));
  assert.match(html, /href="\/api\/course\/resources\/10000000-0000-4000-8000-000000000001\?lesson=3"/);
  assert.match(html, /href="\/api\/course\/resources\/10000000-0000-4000-8000-000000000002\?lesson=3"/);
  assert.doesNotMatch(html, /private\.example/);
  assert.match(html, /Workbook &lt;draft&gt;/);
  const preview = renderToStaticMarkup(React.createElement(LessonResources, { lesson: 3, resources, preview: true }));
  assert.doesNotMatch(preview, /href=/);
  assert.equal(renderToStaticMarkup(React.createElement(LessonResources, { lesson: 3, resources: [] })), '');
});
