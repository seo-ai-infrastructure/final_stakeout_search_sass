/** Public course content types. Storage keys and upload credentials never belong in this view. */
export type CourseResource = {
  id: string;
  kind: 'file' | 'link';
  title: string;
  filename?: string;
  size?: number;
  contentType?: string;
  url?: string;
};
export type CourseLesson = {
  n: number;
  title: string;
  blurb: string;
  youtubeId: string | null;
  description: string;
  resources: CourseResource[];
  revision: string | null;
};
export type CourseView = {
  state: 'open' | 'pay' | 'signin';
  access: 'admin' | 'free' | 'paid' | null;
  admin: boolean;
  price: number;
  lessons: CourseLesson[];
};

export const MAX_COURSE_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_COURSE_RESOURCES = 25;
export const MAX_COURSE_DESCRIPTION = 100_000;
export const COURSE_FILE_TYPES: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  txt: 'text/plain',
  md: 'text/markdown',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};
export const COURSE_FILE_ACCEPT = Object.keys(COURSE_FILE_TYPES).map((ext) => '.' + ext).join(',');

export function formatCourseFileSize(size?: number): string {
  if (!size || size < 0) return '';
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return Math.ceil(size / 1024) + ' KB';
  return (size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
}

