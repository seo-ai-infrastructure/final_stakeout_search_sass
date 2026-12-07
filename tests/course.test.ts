import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import { COURSE, LESSONS } from '../apps/nextjs/src/lib/courseOffer';
import * as validation from '../apps/nextjs/src/lib/courseValidation';
import * as content from '../apps/nextjs/src/lib/courseContent';

// Execute the production modules with only their IO dependencies replaced. No test can
// contact the database, payment provider, or object store through this loader.
const root = join(__dirname, '..');
const nativeRequire = createRequire(join(root, 'package.json'));
function moduleWith<T = any>(path: string, dependencies: Record<string, unknown>): T {
  const filename = join(root, path);
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  const loaded = { exports: {} };
  const isolatedRequire = (id: string) => {
    if (Object.prototype.hasOwnProperty.call(dependencies, id)) return dependencies[id];
    if (id === 'crypto' || id === 'node:crypto' || id === 'node:util') return nativeRequire(id);
    throw new Error('Unstubbed dependency: ' + id);
  };
  new Function('require', 'module', 'exports', output)(isolatedRequire, loaded, loaded.exports);
  return loaded.exports as T;
}

const resourceId = '10000000-0000-4000-8000-000000000001';
const revisionId = '20000000-0000-4000-8000-000000000001';
const alternateId = '30000000-0000-4000-8000-000000000001';
const admin = { id: 'admin-1', email: 'owner@example.com', role: 'ADMIN' };
const student = { id: 'student-1', email: ' STUDENT@Example.com ', role: 'AGENCY' };
const isStatus = (status: number) => (e: unknown) => e instanceof InputError && e.status === status;
type Query = { sql: string; values: unknown[] };

function courseHarness(options: {
  user?: typeof admin | null;
  authError?: Error;
  free?: boolean;
  paid?: boolean;
  entitlementError?: Error;
  oldVideos?: (string | null)[];
  saved?: Record<number, Record<string, unknown>>;
  conflict?: boolean;
  session?: Record<string, unknown>;
} = {}) {
  const queries: Query[] = [], writes: Query[] = [], payments: unknown[][] = [], resolved: unknown[][] = [];
  const saved = new Map(Object.entries(options.saved ?? {}).map(([n, value]) => [Number(n), value]));
  const db = {
    async $queryRaw(parts: TemplateStringsArray, ...values: unknown[]) {
      const sql = parts.join('?');
      queries.push({ sql, values });
      if (sql.includes('FROM webinar_signups')) {
        if (options.entitlementError) throw options.entitlementError;
        return [{ free: options.free ?? false, paid: options.paid ?? false }];
      }
      if (sql.includes("scope = 'course_lesson'")) return [...saved].map(([n, value]) => ({ key: COURSE.slug + ':' + n, value: JSON.stringify(value) }));
      if (sql.includes("scope = 'course'")) return options.oldVideos ? [{ value: JSON.stringify(options.oldVideos) }] : [];
      throw new Error('Unexpected query: ' + sql);
    },
    async $executeRaw(parts: TemplateStringsArray, ...values: unknown[]) {
      const sql = parts.join('?');
      writes.push({ sql, values });
      if (sql.includes("'course_lesson'")) {
        if (options.conflict) return 0;
        const n = Number(String(values[0]).split(':').pop());
        const expected = values[2];
        if (saved.has(n) && saved.get(n)!.revision !== expected) return 0;
        saved.set(n, JSON.parse(String(values[1])));
      }
      return 1;
    },
  };
  const validSession = {
    id: 'cs_test_0123456789', status: 'complete', payment_status: 'paid', currency: 'usd', amount_total: 29700,
    client_reference_id: student.id, metadata: { kind: 'course', course: COURSE.slug, userId: student.id },
    payment_intent: 'pi_paid', ...options.session,
  };
  const course = moduleWith('apps/nextjs/src/lib/course.ts', {
    '@stakeout/db': { db },
    '@stakeout/core/grid': { InputError },
    '@/lib/auth': { async getSignedInUser() { if (options.authError) throw options.authError; if (options.user === null) throw new Error('UNAUTHORIZED'); return options.user ?? student; } },
    '@/lib/stripe': { stripeConfigured: () => true, async stripe(...args: unknown[]) { payments.push(args); return args[1] === 'POST' ? { id: 'cs_test_0123456789', url: 'https://checkout.example/297' } : validSession; } },
    '@/lib/webinar': { youtubeIdOf(value: unknown) { if (typeof value !== 'string') return null; return /^[A-Za-z0-9_-]{11}$/.test(value) ? value : /^https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})$/.exec(value)?.[1] ?? null; } },
    '@/lib/courseOffer': { COURSE, LESSONS },
    '@/lib/courseValidation': validation,
    '@/lib/courseResources': { async resolveCourseResources(...args: unknown[]) { resolved.push(args); return args[1]; } },
  });
  return { course, queries, writes, payments, resolved, saved };
}

test('course: signed-out outline never exposes videos, saved descriptions or resources', async () => {
  const h = courseHarness({ user: null, oldVideos: ['ABCDEFGHIJK'], saved: { 1: { revision: revisionId, youtubeId: 'ABCDEFGHIJK', description: 'Paid material', resources: [{ id: resourceId, kind: 'link', title: 'Private', url: 'https://example.com/private' }] } } });
  const view = await h.course.courseView();
  assert.equal(view.state, 'signin');
  assert.equal(view.price, 297);
  assert.equal(view.admin, false);
  assert.equal(h.queries.length, 0);
  assert.ok(view.lessons.every((l: any) => l.youtubeId === null && l.resources.length === 0 && l.revision === null));
  assert.doesNotMatch(JSON.stringify(view), /Paid material|example\.com\/private|ABCDEFGHIJK/);
  await assert.rejects(h.course.requireCourseAccess(), isStatus(401));
});

test('course: every registered webinar email opens all lessons free without a date cutoff and bypasses checkout', async () => {
  const h = courseHarness({ free: true, oldVideos: ['ABCDEFGHIJK'] });
  const view = await h.course.courseView();
  assert.equal(view.access, 'free');
  assert.equal(view.state, 'open');
  assert.equal(view.lessons.length, LESSONS.length);
  assert.equal(view.lessons[0].youtubeId, 'ABCDEFGHIJK');
  const entitlement = h.queries.find((q) => q.sql.includes('FROM webinar_signups'))!;
  assert.equal(entitlement.values[0], COURSE.webinar);
  assert.equal(entitlement.values[1], 'student@example.com');
  assert.doesNotMatch(entitlement.sql, /s\.created_at/);
  assert.match(entitlement.sql, /a\.paid_at IS NOT NULL/);
  assert.deepEqual(await h.course.courseCheckout('https://www.stakeoutsearch.com'), { open: true });
  assert.equal(h.payments.length, 0);
  assert.equal(h.writes.length, 0);
});

test('course: paid and admin users have access; nonregistrants are locked at $297', async () => {
  const paid = courseHarness({ paid: true });
  assert.equal((await paid.course.courseView()).access, 'paid');
  assert.deepEqual(await paid.course.courseCheckout('https://www.stakeoutsearch.com'), { open: true });
  assert.equal(paid.payments.length, 0);
  const owner = courseHarness({ user: admin });
  assert.equal((await owner.course.courseView()).access, 'admin');
  assert.equal(owner.queries.some((q) => q.sql.includes('FROM webinar_signups')), false);
  const locked = courseHarness();
  const view = await locked.course.courseView();
  assert.equal(view.state, 'pay');
  assert.equal(view.price, 297);
  assert.ok(view.lessons.every((l: any) => !l.youtubeId && l.resources.length === 0));
  await assert.rejects(locked.course.requireCourseAccess(), isStatus(403));
});

test('course: eligibility and authentication outages cannot turn into a new charge', async () => {
  const failure = new Error('database offline');
  const h = courseHarness({ entitlementError: failure });
  await assert.rejects(h.course.courseView(), (e) => e === failure);
  await assert.rejects(h.course.courseCheckout('https://www.stakeoutsearch.com'), (e) => e === failure);
  assert.equal(h.payments.length, 0);
  const auth = courseHarness({ authError: failure });
  await assert.rejects(auth.course.courseView(), (e) => e === failure);
  await assert.rejects(auth.course.courseCheckout('https://www.stakeoutsearch.com'), (e) => e === failure);
  assert.equal(auth.payments.length, 0);
});

test('course: checkout is a server-priced one-time USD $297 payment for the signed-in account', async () => {
  const h = courseHarness();
  assert.deepEqual(await h.course.courseCheckout('https://www.stakeoutsearch.com'), { url: 'https://checkout.example/297' });
  const [path, method, body] = h.payments[0] as [string, string, any];
  assert.equal(path, '/checkout/sessions');
  assert.equal(method, 'POST');
  assert.equal(body.mode, 'payment');
  assert.equal(body.line_items[0].quantity, 1);
  assert.equal(body.line_items[0].price_data.unit_amount, 29700);
  assert.equal(body.line_items[0].price_data.currency, 'usd');
  assert.equal(body.client_reference_id, student.id);
  assert.equal(body.metadata.course, COURSE.slug);
  assert.equal(body.metadata.userId, student.id);
  const anonymous = courseHarness({ user: null });
  await assert.rejects(anonymous.course.courseCheckout('https://www.stakeoutsearch.com'), isStatus(401));
  assert.equal(anonymous.payments.length, 0);
});

test('course: fulfillment requires exact amount, currency, paid state and account identity', async () => {
  for (const session of [
    { amount_total: 9600 }, { amount_total: 9800 }, { amount_total: 29600 }, { amount_total: 29800 }, { currency: 'eur' }, { payment_status: 'unpaid' }, { status: 'open' },
  ]) {
    const h = courseHarness({ session });
    await assert.rejects(h.course.confirmCourse('cs_test_0123456789'), isStatus(409));
    assert.equal(h.writes.length, 0);
  }
  for (const session of [
    { client_reference_id: 'someone-else' },
    { metadata: { kind: 'webinar_replay', course: COURSE.slug, userId: student.id } },
    { metadata: { kind: 'course', course: COURSE.slug, userId: 'someone-else' }, client_reference_id: 'someone-else' },
  ]) {
    const h = courseHarness({ session });
    await assert.rejects(h.course.confirmCourse('cs_test_0123456789'), isStatus(404));
    assert.equal(h.writes.length, 0);
  }
  const h = courseHarness();
  assert.deepEqual(await h.course.confirmCourse('cs_test_0123456789'), { open: true, cents: 29700 });
  assert.equal(h.writes.length, 1);
  assert.match(h.writes[0].sql, /coalesce\(course_access\.paid_at, now\(\)\)/);
});

test('course: a previously issued $97 checkout still grants access and reports the amount actually paid', async () => {
  const h = courseHarness({ session: { amount_total: 9700 } });
  assert.deepEqual(await h.course.confirmCourse('cs_test_0123456789'), { open: true, cents: 9700 });
  assert.equal(h.writes.length, 1);
  for (const session of [{ amount_total: 9700, payment_status: 'unpaid' }, { amount_total: 9700, currency: 'eur' }]) {
    const invalid = courseHarness({ session });
    await assert.rejects(invalid.course.confirmCourse('cs_test_0123456789'), isStatus(409));
    assert.equal(invalid.writes.length, 0);
  }
});

test('course: anonymous and student users cannot save lesson content', async () => {
  const input = { lesson: 1, youtube: '', description: 'changed', resources: [], revision: null };
  for (const [user, status] of [[null, 401], [student, 403]] as const) {
    const h = courseHarness({ user });
    await assert.rejects(h.course.saveCourseLesson(input), isStatus(status));
    assert.equal(h.writes.length, 0);
    assert.equal(h.resolved.length, 0);
  }
});

test('course: saving one lesson retains old video IDs and does not alter another lesson', async () => {
  const other = { revision: alternateId, youtubeId: 'LMNOPQRSTUV', description: 'Keep lesson two', resources: [] };
  const h = courseHarness({ user: admin, oldVideos: ['ABCDEFGHIJK', 'LMNOPQRSTUV'], saved: { 2: other } });
  const resources = [{ id: resourceId, kind: 'link', title: 'Workbook', url: 'https://docs.google.com/example' }];
  const view = await h.course.saveCourseLesson({ lesson: 1, youtube: 'https://youtu.be/ABCDEFGHIJK', description: '## Actions\r\n- First step', resources, revision: null });
  assert.equal(view.lessons[0].youtubeId, 'ABCDEFGHIJK');
  assert.equal(view.lessons[0].description, '## Actions\n- First step');
  assert.deepEqual(view.lessons[0].resources, resources);
  assert.match(view.lessons[0].revision, /^[0-9a-f-]{36}$/);
  assert.equal(view.lessons[1].description, 'Keep lesson two');
  assert.deepEqual(h.saved.get(2), other);
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].values[0], COURSE.slug + ':1');
  assert.match(h.writes[0].sql, /WHERE \("Kept"\.value::jsonb ->> 'revision'\) =/);
});

test('course: stale drafts and saves losing the database race return a conflict', async () => {
  const h = courseHarness({ user: admin, saved: { 1: { revision: revisionId, youtubeId: null, description: 'Current', resources: [] } } });
  await assert.rejects(h.course.saveCourseLesson({ lesson: 1, youtube: '', description: 'Stale', resources: [], revision: alternateId }), isStatus(409));
  assert.equal(h.writes.length, 0);
  const racing = courseHarness({ user: admin, conflict: true });
  await assert.rejects(racing.course.saveCourseLesson({ lesson: 1, youtube: '', description: 'Racing', resources: [], revision: null }), isStatus(409));
  assert.equal(racing.writes.length, 1);
});

test('course: a download must still be published in the requested lesson', async () => {
  const resource = { id: resourceId, kind: 'link', title: 'Workbook', url: 'https://docs.google.com/example' };
  const h = courseHarness({ free: true, saved: { 1: { revision: revisionId, youtubeId: null, description: 'Actions', resources: [resource] } } });
  assert.deepEqual(await h.course.publishedCourseResource(1, resourceId), resource);
  await assert.rejects(h.course.publishedCourseResource(2, resourceId), isStatus(404));
  await assert.rejects(h.course.publishedCourseResource(1, alternateId), isStatus(404));
  h.saved.set(1, { revision: alternateId, youtubeId: null, description: 'Actions', resources: [] });
  await assert.rejects(h.course.publishedCourseResource(1, resourceId), isStatus(404));
  const locked = courseHarness();
  await assert.rejects(locked.course.publishedCourseResource(1, resourceId), isStatus(403));
});

test('course identity: an agency member keeps their own course identity while dashboard ownership stays intact', async () => {
  const member = { ...student, teamOf: 'agency-owner', teamAddedAt: new Date() };
  const owner = { id: 'agency-owner', email: 'owner@example.com', role: 'AGENCY' };
  let cookie = '';
  const auth = moduleWith('apps/nextjs/src/lib/auth.ts', {
    'next/headers': { async cookies() { return { get: () => ({ value: cookie }) }; } },
    '@stakeout/db': { db: { user: { async findUnique({ where }: any) { return where.id === member.id ? member : where.id === owner.id ? owner : null; } }, gbpSub: { async findUnique() { return { accountPlan: 'P_AGENCY', status: 'active', subscriptionId: 'sub_test' }; } } } },
    './acting': { acting: { getStore: () => null } },
    '@stakeout/core/grid': { InputError },
    '@stakeout/core/gbpPlans': { isAccountPlan: () => true, memberSeats: () => Infinity },
  });
  const originalSecret = process.env.AUTH_SECRET;
  try {
    process.env.AUTH_SECRET = 'course-test-only-secret-0000000000000000000000000000';
    cookie = auth.signSessionToken(member.id);
    assert.equal((await auth.getSignedInUser()).id, member.id);
    assert.equal((await auth.getAuthenticatedUser()).id, owner.id);
  } finally {
    if (originalSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalSecret;
  }
});

function resourceHarness() {
  const records = new Map<string, string>();
  const objects = new Map<string, { ContentLength: number; ContentType: string; ETag: string }>();
  const commands: { kind: string; input: any }[] = [], signatures: { kind: string; input: any; options: any }[] = [];
  const command = (kind: string) => class { kind = kind; constructor(public input: any) {} };
  const s3 = Object.fromEntries(['CopyObject', 'DeleteObject', 'GetObject', 'HeadObject', 'PutObject'].map((name) => [name + 'Command', command(name)]));
  const db = {
    async $queryRaw(_parts: TemplateStringsArray, ...values: unknown[]) { const value = records.get(String(values[1])); return value ? [{ value }] : []; },
    async $executeRaw(parts: TemplateStringsArray, ...values: unknown[]) {
      if (parts.join('?').includes('INSERT')) records.set(String(values[1]), String(values[2]));
      else {
        const key = String(values[2]);
        if (values[3] !== undefined && records.get(key) !== values[3]) return 0;
        records.set(key, String(values[0]));
      }
      return 1;
    },
  };
  const storage = { async send(c: { kind: string; input: any }) {
    commands.push(c);
    if (c.kind === 'HeadObject') {
      const found = objects.get(c.input.Key);
      if (!found) throw Object.assign(new Error('Not found'), { name: 'NotFound' });
      return found;
    }
    if (c.kind === 'DeleteObject') objects.delete(c.input.Key);
    return {};
  } };
  const resources = moduleWith('apps/nextjs/src/lib/courseResources.ts', {
    '@stakeout/db': { db }, '@stakeout/core/grid': { InputError },
    '@stakeout/core/r2': { bucket: 'test-bucket', r2: () => storage },
    '@aws-sdk/client-s3': s3,
    '@aws-sdk/s3-request-presigner': { async getSignedUrl(_client: unknown, c: any, options: any) { signatures.push({ ...c, options }); return 'https://storage.example/signed'; } },
    './courseOffer': { COURSE }, './courseContent': content, './courseValidation': validation,
  });
  return { resources, records, objects, commands, signatures };
}

test('course resources: upload requires admin and signs only a private staging path', async () => {
  const h = resourceHarness();
  const file = { filename: 'Lesson workbook.pdf', size: 1234, contentType: 'application/pdf' };
  await assert.rejects(h.resources.beginCourseUpload(student, 1, file), isStatus(403));
  assert.equal(h.records.size, 0);
  const upload = await h.resources.beginCourseUpload(admin, 1, file);
  const record = JSON.parse([...h.records.values()][0]);
  assert.equal(record.uploadedBy, admin.id);
  assert.equal(record.lesson, 1);
  assert.equal(record.completedAt, null);
  assert.notEqual(record.stagingKey, record.objectKey);
  assert.equal(h.signatures[0].kind, 'PutObject');
  assert.equal(h.signatures[0].input.Key, record.stagingKey);
  assert.equal(h.signatures[0].input.ContentType, 'application/pdf');
  assert.equal(h.signatures[0].input.CacheControl, 'private, no-store');
  assert.equal(h.signatures[0].options.expiresIn, 600);
  assert.equal(upload.uploadId, record.id);
});

test('course resources: unfinished, mismatched, cross-lesson and foreign uploads are rejected', async () => {
  const h = resourceHarness();
  const upload = await h.resources.beginCourseUpload(admin, 1, { filename: 'Workbook.pdf', size: 1234, contentType: 'application/pdf' });
  const record = JSON.parse([...h.records.values()][0]);
  await assert.rejects(h.resources.finishCourseUpload(admin, 1, upload.uploadId), isStatus(409));
  await assert.rejects(h.resources.finishCourseUpload({ ...admin, id: 'another-admin' }, 1, upload.uploadId), isStatus(404));
  await assert.rejects(h.resources.finishCourseUpload(admin, 2, upload.uploadId), isStatus(404));
  await assert.rejects(h.resources.resolveCourseResources(1, [{ id: upload.uploadId, kind: 'file', title: 'Workbook' }]), isStatus(400));
  for (const head of [
    { ContentLength: 1235, ContentType: 'application/pdf', ETag: 'v1' },
    { ContentLength: 1234, ContentType: 'text/html', ETag: 'v1' },
  ]) {
    h.objects.set(record.stagingKey, head);
    await assert.rejects(h.resources.finishCourseUpload(admin, 1, upload.uploadId), isStatus(400));
  }
  assert.equal(h.commands.filter((c) => c.kind === 'CopyObject').length, 0);
});

test('course resources: final files use storage metadata and short attachment downloads', async () => {
  const h = resourceHarness();
  const upload = await h.resources.beginCourseUpload(admin, 1, { filename: 'Workbook.pdf', size: 1234, contentType: 'application/pdf' });
  const record = JSON.parse([...h.records.values()][0]);
  h.objects.set(record.stagingKey, { ContentLength: 1234, ContentType: 'application/pdf', ETag: 'v1' });
  const finished = await h.resources.finishCourseUpload(admin, 1, upload.uploadId);
  assert.equal(finished.filename, 'Workbook.pdf');
  assert.equal('objectKey' in finished, false);
  assert.equal('bucket' in finished, false);
  const copy = h.commands.find((c) => c.kind === 'CopyObject')!;
  assert.equal(copy.input.CopySourceIfMatch, 'v1');
  assert.equal(copy.input.CacheControl, 'private, no-store');
  assert.deepEqual(await h.resources.finishCourseUpload(admin, 1, upload.uploadId), finished);
  assert.equal(h.commands.filter((c) => c.kind === 'CopyObject').length, 1);
  const [resolved] = await h.resources.resolveCourseResources(1, [{ ...finished, title: 'Custom label', filename: 'forged.html', size: 1, contentType: 'text/html', objectKey: 'elsewhere' }]);
  assert.equal(resolved.title, 'Custom label');
  assert.equal(resolved.filename, 'Workbook.pdf');
  assert.equal(resolved.size, 1234);
  assert.equal('objectKey' in resolved, false);
  await assert.rejects(h.resources.resolveCourseResources(2, [resolved]), isStatus(400));
  await h.resources.courseResourceDestination(1, resolved);
  const download = h.signatures.at(-1)!;
  assert.equal(download.kind, 'GetObject');
  assert.equal(download.options.expiresIn, 60);
  assert.match(download.input.ResponseContentDisposition, /^attachment;/);
  assert.equal(download.input.ResponseContentType, 'application/pdf');
  assert.equal(download.input.ResponseCacheControl, 'private, no-store');
});

test('course resources: simultaneous completion publishes one immutable object and removes the losing copy', async () => {
  const h = resourceHarness();
  const upload = await h.resources.beginCourseUpload(admin, 1, { filename: 'Workbook.pdf', size: 1234, contentType: 'application/pdf' });
  const recordKey = [...h.records.keys()][0];
  const original = JSON.parse(h.records.get(recordKey)!);
  h.objects.set(original.stagingKey, { ContentLength: 1234, ContentType: 'application/pdf', ETag: 'v1' });
  const [first, second] = await Promise.all([
    h.resources.finishCourseUpload(admin, 1, upload.uploadId),
    h.resources.finishCourseUpload(admin, 1, upload.uploadId),
  ]);
  assert.deepEqual(first, second);
  const published = JSON.parse(h.records.get(recordKey)!);
  const copies = h.commands.filter((c) => c.kind === 'CopyObject');
  assert.equal(copies.length, 2, 'both requests observed the incomplete upload');
  assert.notEqual(copies[0].input.Key, copies[1].input.Key, 'each attempt must have a unique destination');
  assert.ok(copies.some((c) => c.input.Key === published.objectKey));
  const loser = copies.find((c) => c.input.Key !== published.objectKey)!;
  const deletes = h.commands.filter((c) => c.kind === 'DeleteObject').map((c) => c.input.Key);
  assert.ok(deletes.includes(loser.input.Key));
  assert.ok(deletes.includes(original.stagingKey));
  assert.equal(deletes.includes(published.objectKey), false);
  assert.ok(published.completedAt);
});

test('course resources: duplicate resource IDs and unsafe links fail before saving', async () => {
  const h = resourceHarness();
  const link = { id: resourceId, kind: 'link', title: 'Spreadsheet', url: 'https://docs.google.com/example' };
  assert.deepEqual(await h.resources.resolveCourseResources(1, [link]), [link]);
  await assert.rejects(h.resources.resolveCourseResources(1, [link, link]), isStatus(400));
  await assert.rejects(h.resources.resolveCourseResources(1, [{ ...link, url: 'javascript:alert(1)' }]), isStatus(400));
  await assert.rejects(h.resources.resolveCourseResources(1, Array(26).fill(link)), isStatus(400));
});

test('course API: unknown actions cannot create checkout; cross-site requests and malformed bodies fail', async () => {
  const calls: unknown[] = [];
  const api = moduleWith('apps/nextjs/src/app/api/course/route.ts', {
    '@/lib/api': { errorResponse(e: any) { return Response.json({ error: e.message }, { status: e.status ?? 400 }); } },
    '@stakeout/core/grid': { InputError },
    '@/lib/courseValidation': validation,
    '@/lib/course': {
      async courseCheckout() { calls.push('checkout'); return { url: 'https://checkout.example' }; },
      async courseView() { return { state: 'signin' }; },
      async saveCourseLesson() { calls.push('save'); }, async setVideo() { calls.push('video'); }, async confirmCourse() { calls.push('confirm'); },
    },
  });
  const request = (body: string, origin = 'https://www.stakeoutsearch.com') => new Request('https://www.stakeoutsearch.com/api/course', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body });
  assert.equal((await api.POST(request('{}'))).status, 400);
  assert.equal((await api.POST(request('null'))).status, 400);
  assert.equal((await api.POST(request('{'))).status, 400);
  assert.equal((await api.POST(request('{"checkout":true}', 'https://other.example'))).status, 403);
  assert.equal(calls.length, 0);
  const response = await api.POST(request('{"checkout":true}'));
  assert.equal(response.status, 200);
  assert.deepEqual(calls, ['checkout']);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('vary'), 'Cookie');
});

function proofApiHarness(options: Parameters<typeof courseHarness>[0] = {}) {
  const h = courseHarness(options);
  const reads: string[] = [];
  const caseStudy = { title: 'Supplied case study', reportedCalls: 206 };
  const original = { filename: 'BJB_Proof_Screenshot_Studio.html', html: '<!doctype html><html><body>Original supplied studio</body></html>' };
  const route = moduleWith('apps/nextjs/src/app/api/course/proof/bjb/route.ts', {
    '@stakeout/core/grid': { InputError },
    '@/lib/api': { errorResponse(e: any) { return Response.json({ error: e.message }, { status: e.status ?? 500 }); } },
    '@/lib/course': h.course,
    '@/lib/courseProof': {
      getBjbProofCaseStudy() { reads.push('case-study'); return caseStudy; },
      getBjbProofOriginal() { reads.push('original'); return original; },
    },
  });
  return { ...h, route, reads, caseStudy, original };
}

const proofRequest = (query = '') => new Request('https://www.stakeoutsearch.com/api/course/proof/bjb' + query);

test('course proof: signed-out and locked accounts cannot read the case study or original file', async () => {
  for (const [options, expected] of [[{ user: null }, 401], [{}, 403]] as const) {
    const h = proofApiHarness(options);
    for (const query of ['', '?download=original']) {
      const response = await h.route.GET(proofRequest(query));
      assert.equal(response.status, expected);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('vary'), 'Cookie');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.doesNotMatch(await response.text(), /Original supplied studio|reportedCalls/);
    }
    assert.deepEqual(h.reads, []);
    assert.equal(h.writes.length, 0);
    assert.equal(h.payments.length, 0);
  }
});

test('course proof: registrants, paid buyers and admins receive the same protected case study', async () => {
  for (const options of [{ free: true }, { paid: true }, { user: admin }]) {
    const h = proofApiHarness(options);
    const response = await h.route.GET(proofRequest());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), h.caseStudy);
    assert.deepEqual(h.reads, ['case-study']);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
    assert.equal(h.writes.length, 0);
    assert.equal(h.payments.length, 0);
  }
});

test('course proof: original HTML downloads as a private inert attachment and unknown formats fail', async () => {
  const h = proofApiHarness({ free: true });
  const response = await h.route.GET(proofRequest('?download=original'));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), h.original.html);
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="BJB_Proof_Screenshot_Studio.html"');
  assert.match(response.headers.get('content-security-policy') ?? '', /^sandbox;/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(h.reads, ['original']);
  const invalid = await h.route.GET(proofRequest('?download=../../some-file'));
  assert.equal(invalid.status, 400);
  assert.deepEqual(h.reads, ['original']);
});

test('course proof: revoked access and authorization failures cannot reuse an earlier successful response', async () => {
  const access = { paid: true };
  const h = proofApiHarness(access);
  assert.equal((await h.route.GET(proofRequest())).status, 200);
  access.paid = false;
  assert.equal((await h.route.GET(proofRequest('?download=original'))).status, 403);
  assert.deepEqual(h.reads, ['case-study']);
  for (const options of [{ authError: new Error('auth offline') }, { entitlementError: new Error('entitlement offline') }]) {
    const broken = proofApiHarness(options);
    const response = await broken.route.GET(proofRequest());
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(broken.reads, []);
  }
});
