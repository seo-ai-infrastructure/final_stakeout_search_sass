import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { bucket, r2 } from '@stakeout/core/r2';
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { COURSE } from './courseOffer';
import { MAX_COURSE_RESOURCES, type CourseResource } from './courseContent';
import { courseFileDetails, courseResourceId, courseResourceTitle, courseResourceUrl } from './courseValidation';

type Admin = { id: string; role: string };
type FileRecord = {
  id: string;
  lesson: number;
  uploadedBy: string;
  createdAt: string;
  completedAt: string | null;
  filename: string;
  contentType: string;
  size: number;
  bucket: string;
  objectKey: string;
  stagingKey: string;
};
const scope = 'course_resource';
const recordKey = (lesson: number, id: string) => COURSE.slug + ':' + lesson + ':' + id;
const adminOnly = (u: Admin) => { if (u.role !== 'ADMIN') throw new InputError('Admins only.', 403); };

function parseRecord(raw: string): FileRecord {
  const r = JSON.parse(raw) as Partial<FileRecord>;
  if (!r.id || !r.filename || !r.contentType || !r.objectKey || !r.stagingKey || !r.bucket || typeof r.size !== 'number' || typeof r.lesson !== 'number' || !r.uploadedBy || !r.createdAt) throw new Error('Invalid stored course resource.');
  return r as FileRecord;
}

async function readFileSnapshot(lesson: number, id: string): Promise<{ record: FileRecord; raw: string } | null> {
  const rows = await db.$queryRaw<{ value: string }[]>`SELECT value FROM "Kept" WHERE scope = ${scope} AND key = ${recordKey(lesson, id)}`;
  const r = rows[0] ? parseRecord(rows[0].value) : null;
  if (r && (r.id !== id || r.lesson !== lesson)) throw new Error('Course resource identity mismatch.');
  return r ? { record: r, raw: rows[0].value } : null;
}

async function readFileRecord(lesson: number, id: string): Promise<FileRecord | null> {
  return (await readFileSnapshot(lesson, id))?.record ?? null;
}

function publicFile(r: FileRecord, title = r.filename): CourseResource {
  return { id: r.id, kind: 'file', title, filename: r.filename, size: r.size, contentType: r.contentType };
}

/** Upload bytes go directly to storage, so large workbooks do not hit the web request-body limit. */
export async function beginCourseUpload(u: Admin, lesson: number, input: Record<string, unknown>) {
  adminOnly(u);
  const file = courseFileDetails(input.filename, input.size, input.contentType);
  const id = randomUUID();
  const record: FileRecord = {
    ...file,
    id,
    lesson,
    uploadedBy: u.id,
    createdAt: new Date().toISOString(),
    completedAt: null,
    bucket: process.env.COURSE_R2_BUCKET_NAME?.trim() || bucket,
    objectKey: 'courses/' + COURSE.slug + '/lessons/' + lesson + '/' + id + '/' + file.filename,
    stagingKey: 'course-uploads/' + COURSE.slug + '/' + lesson + '/' + id + '/' + file.filename,
  };
  const uploadUrl = await getSignedUrl(r2(), new PutObjectCommand({
    Bucket: record.bucket,
    Key: record.stagingKey,
    ContentType: file.contentType,
    CacheControl: 'private, no-store',
  }), { expiresIn: 600, signableHeaders: new Set(['content-type']) });
  const value = JSON.stringify(record);
  await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") VALUES (${scope}, ${recordKey(lesson, id)}, ${value}, now())`;
  return { uploadId: id, uploadUrl, headers: { 'Content-Type': file.contentType, 'Cache-Control': 'private, no-store' } };
}

/** A completed upload is only a draft resource until an administrator saves it into a lesson. */
export async function finishCourseUpload(u: Admin, lesson: number, uploadId: unknown): Promise<CourseResource> {
  adminOnly(u);
  const id = courseResourceId(uploadId);
  const snapshot = await readFileSnapshot(lesson, id);
  const record = snapshot?.record;
  if (!record || record.uploadedBy !== u.id) throw new InputError('That upload was not found.', 404);
  if (record.completedAt) return publicFile(record);
  if (Date.now() - new Date(record.createdAt).getTime() > 30 * 60 * 1000) throw new InputError('This upload expired. Choose the file again.', 410);
  let head;
  try {
    head = await r2().send(new HeadObjectCommand({ Bucket: record.bucket, Key: record.stagingKey }));
  } catch (e) {
    // Another completion may already have published the resource and removed its staging copy.
    const completed = await readFileRecord(lesson, id);
    if (completed?.completedAt) return publicFile(completed);
    const error = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (error.$metadata?.httpStatusCode === 404 || error.name === 'NotFound') throw new InputError('The file has not finished uploading. Try again.', 409);
    throw e;
  }
  if (head.ContentLength !== record.size || head.ContentType !== record.contentType) throw new InputError('The uploaded file did not match its declared size or type. Choose the file again.', 400);
  // Every attempt gets its own immutable object. Only the first compare-and-swap may publish it,
  // so concurrent completion requests can never overwrite the winning attachment's bytes.
  const completed: FileRecord = {
    ...record,
    objectKey: 'courses/' + COURSE.slug + '/lessons/' + lesson + '/' + id + '/' + randomUUID() + '/' + record.filename,
    completedAt: new Date().toISOString(),
  };
  try {
    await r2().send(new CopyObjectCommand({
      Bucket: record.bucket,
      Key: completed.objectKey,
      CopySource: record.bucket + '/' + record.stagingKey.split('/').map(encodeURIComponent).join('/'),
      CopySourceIfMatch: head.ETag,
      MetadataDirective: 'REPLACE',
      ContentType: record.contentType,
      CacheControl: 'private, no-store',
    }));
  } catch (e) {
    const winner = await readFileRecord(lesson, id);
    if (winner?.completedAt) return publicFile(winner);
    throw e;
  }
  const value = JSON.stringify(completed);
  const changed = await db.$executeRaw`UPDATE "Kept" SET value = ${value}, "updatedAt" = now() WHERE scope = ${scope} AND key = ${recordKey(lesson, id)} AND value = ${snapshot!.raw}`;
  if (changed !== 1) {
    const winner = await readFileRecord(lesson, id);
    if (winner?.objectKey !== completed.objectKey) await r2().send(new DeleteObjectCommand({ Bucket: record.bucket, Key: completed.objectKey })).catch(() => undefined);
    if (winner?.completedAt) return publicFile(winner);
    throw new InputError('This upload changed while completing. Try again.', 409);
  }
  await r2().send(new DeleteObjectCommand({ Bucket: record.bucket, Key: record.stagingKey })).catch(() => undefined);
  return publicFile(completed);
}

/** Trust only resource IDs from the browser; file names, types, sizes and storage paths come from our records. */
export async function resolveCourseResources(lesson: number, value: unknown): Promise<CourseResource[]> {
  if (!Array.isArray(value) || value.length > MAX_COURSE_RESOURCES) throw new InputError('Use up to 25 resources per lesson.');
  const ids = new Set<string>();
  const inputs = value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new InputError('Invalid lesson resource.');
    const row = item as Record<string, unknown>;
    const id = courseResourceId(row.id);
    if (ids.has(id)) throw new InputError('A resource appears more than once.');
    ids.add(id);
    const title = courseResourceTitle(row.title);
    if (row.kind === 'link') return { id, kind: 'link' as const, title, url: courseResourceUrl(row.url) };
    if (row.kind !== 'file') throw new InputError('Choose a file or resource link.');
    return { id, kind: 'file' as const, title };
  });
  return Promise.all(inputs.map(async (row): Promise<CourseResource> => {
    if (row.kind === 'link') return row;
    const record = await readFileRecord(lesson, row.id);
    if (!record?.completedAt) throw new InputError('One of the files has not finished uploading. Upload it again.', 400);
    return publicFile(record, row.title);
  }));
}

function attachmentName(filename: string) {
  const plain = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return 'attachment; filename="' + plain + '"; filename*=UTF-8\'\'' + encoded;
}

/** The caller must check both course entitlement and membership in the current, saved lesson. */
export async function courseResourceDestination(lesson: number, resource: CourseResource): Promise<string> {
  if (resource.kind === 'link') return courseResourceUrl(resource.url);
  const record = await readFileRecord(lesson, courseResourceId(resource.id));
  if (!record?.completedAt) throw new InputError('That resource is no longer available.', 404);
  return getSignedUrl(r2(), new GetObjectCommand({
    Bucket: record.bucket,
    Key: record.objectKey,
    ResponseContentType: record.contentType,
    ResponseContentDisposition: attachmentName(record.filename),
    ResponseCacheControl: 'private, no-store',
  }), { expiresIn: 60 });
}
