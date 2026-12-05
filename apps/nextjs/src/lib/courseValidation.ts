import { InputError } from '@stakeout/core/grid';
import { LESSONS } from './courseOffer';
import { COURSE_FILE_TYPES, MAX_COURSE_DESCRIPTION, MAX_COURSE_FILE_BYTES } from './courseContent';

export function courseLessonNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > LESSONS.length) throw new InputError('Unknown lesson.', 400);
  return n;
}

export function courseResourceId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new InputError('Unknown resource.', 400);
  return value.toLowerCase();
}

export function courseResourceTitle(value: unknown): string {
  if (typeof value !== 'string') throw new InputError('Give each resource a name.');
  const title = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!title || title.length > 160) throw new InputError('Resource names must have 1–160 characters.');
  return title;
}

export function courseResourceUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value)) throw new InputError('Enter a valid HTTPS resource link.');
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) throw new Error('invalid');
    return url.toString();
  } catch {
    throw new InputError('Enter a valid HTTPS resource link.');
  }
}

export function courseDescription(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_COURSE_DESCRIPTION) throw new InputError('Keep the lesson description under 100,000 characters.');
  if (value.includes('\u0000')) throw new InputError('The description contains an unsupported character.');
  return value.replace(/\r\n?/g, '\n');
}

/** File type comes from the allowlisted extension, never from an arbitrary browser MIME string. */
export function courseFileDetails(filename: unknown, size: unknown, suppliedType: unknown) {
  if (typeof filename !== 'string' || !filename.trim() || filename.length > 200 || /[\/\\\u0000-\u001f\u007f]/.test(filename)) throw new InputError('Use a filename of 1–200 characters without slashes.');
  const name = filename.trim();
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = Object.prototype.hasOwnProperty.call(COURSE_FILE_TYPES, ext) ? COURSE_FILE_TYPES[ext] : undefined;
  if (!contentType) throw new InputError('Upload a PDF, document, spreadsheet, presentation, ZIP, text file, or image.');
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > MAX_COURSE_FILE_BYTES) throw new InputError('Choose a file between 1 byte and 50 MB.');
  const type = typeof suppliedType === 'string' ? suppliedType.split(';')[0].trim().toLowerCase() : '';
  const alternatives: Record<string, string[]> = { zip: ['application/x-zip-compressed'], csv: ['application/vnd.ms-excel', 'text/plain'], md: ['text/plain', 'text/x-markdown'] };
  if (type && type !== 'application/octet-stream' && type !== contentType && !alternatives[ext]?.includes(type)) throw new InputError('The file type does not match its filename.');
  return { filename: name, size, contentType };
}

/** These endpoints are cookie-authenticated; JSON and a same-origin check prevent cross-site writes. */
export function assertCourseMutationRequest(req: Request) {
  const origin = req.headers.get('origin');
  const target = new URL(req.url);
  if (origin && origin !== target.origin) throw new InputError('Reload the course page before saving.', 403);
  if (req.headers.get('sec-fetch-site') === 'cross-site') throw new InputError('Reload the course page before saving.', 403);
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new InputError('Send a JSON request.', 415);
}
