import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { x as unpack } from 'tar';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { r2, bucket } from '@stakeout/core/r2';

/**
 * The recording, whole: when the phone's recorder ended by itself and went on in another file
 * (observe.sh), the parts are joined as they are, without encoding them again. The first part alone
 * when they cannot be joined: a shorter video never costs a point its result.
 */
async function wholeVideo(folder: string, entries: string[], tag: string) {
  const first = await readFile(join(folder, 'video.mp4'));
  const parts = ['video.mp4', ...entries.filter((f) => /^video_[2-4]\.mp4$/.test(f)).sort()];
  if (parts.length === 1) return first;
  try {
    const list = join(folder, 'parts.txt'), out = join(folder, 'whole.mp4');
    const sizes = await Promise.all(parts.map(async (f) => (await readFile(join(folder, f))).length));
    await writeFile(list, parts.filter((_, i) => sizes[i]).map((f) => `file '${f}'\n`).join(''));
    await new Promise<void>((resolve, reject) => execFile('ffmpeg',
      ['-v', 'error', '-y', '-f', 'concat', '-i', list, '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', out],
      { timeout: 20_000, killSignal: 'SIGKILL' }, (e) => (e ? reject(e) : resolve())));
    const whole = await readFile(out);
    if (whole.length < first.length / 2) throw new Error('the joined file is too short');
    console.log('[recording]', tag, 'joined', parts.length, 'parts');
    return whole;
  } catch (e) {
    console.warn('[recording]', tag, 'parts not joined, the first one is kept:', (e as Error).message.slice(0, 160));
    return first;
  }
}

/** Downloads a bundle the phone uploaded to R2 (phone-upload mode), then reads it. */
export async function readBundle(key: string, tag: string, dir: string) {
  const obj = await r2().send(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
  );
  if (!obj.ContentLength || obj.ContentLength > 64 * 1024 ** 2)
    throw new Error('INVALID_BUNDLE_SIZE');
  await writeFile(join(dir, 'raw.tgz'), await obj.Body!.transformToByteArray());
  return readBundleFile(join(dir, 'raw.tgz'), tag, dir);
}

/**
 * Reads a capture bundle from a local .tar.gz. Only expected files are unpacked,
 * with size limits, and every file is fingerprinted (SHA-256) for the receipt.
 */
export async function readBundleFile(tgzPath: string, tag: string, dir: string) {
  const raw = await readFile(tgzPath);
  if (!raw.length || raw.length > 64 * 1024 ** 2) throw new Error('INVALID_BUNDLE_SIZE');
  let bytes = 0,
    files = 0;
  await unpack({
    file: tgzPath,
    cwd: dir,
    strict: true,
    filter: (name, entry) => {
      if (!('type' in entry)) return false;
      if (name === tag || name === tag + '/') return entry.type === 'Directory';
      if (!name.startsWith(tag + '/') || entry.type !== 'File') return false;
      const leaf = name.slice(tag.length + 1);
      if (
        !/^(video(_[2-4])?\.mp4|dump_\d{1,2}\.xml|final\.xml|serp\.xml|aio_(initial|expanded)\.xml|shot_(top|ai|pack|finder)\.png|first_screen\.xml|aio_copy\.txt|pack\.xml|apple_query\.xml|location\.xml|error\.xml|rpa_status\.json|rpa_events\.tsv|finder_top\.xml|capture\.json|events\.tsv|captures\.tsv|flags\.txt|meta\.txt)$/.test(
          leaf,
        )
      )
        return false;
      const allowed = leaf.startsWith('video') ? 40 * 1024 ** 2 : 4000000;
      bytes += entry.size;
      files++;
      return entry.size <= allowed && bytes <= 64 * 1024 ** 2 && files <= 24;
    },
  });
  const folder = join(dir, tag),
    entries = await readdir(folder);
  console.log('[evidence]', tag, 'files:', [...entries].sort().join(', '));
  const xml = async (pattern: RegExp) =>
    Promise.all(
      entries
        .filter((f) => pattern.test(f))
        .sort()
        .map((f) => readFile(join(folder, f), 'utf8')),
    );
  const finalXml = entries.includes('final.xml')
    ? await readFile(join(folder, 'final.xml'), 'utf8')
    : null;
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const fingerprints: Record<string, string> = { 'raw.tar.gz': sha(raw) };
  for (const f of entries.sort()) fingerprints[f] = sha(await readFile(join(folder, f)));
  const meta = entries.includes('meta.txt') ? await readFile(join(folder, 'meta.txt'), 'utf8') : '';
  const xmlOnlyFailure = !entries.includes('video.mp4') && entries.includes('error.xml') &&
    /^mode=apple_rpa$/m.test(meta) && /^(?:done_status=failed|surface_error=.+|blocked=.+)$/m.test(meta);
  return {
    raw,
    fingerprints,
    appleQuery: entries.includes('apple_query.xml') ? await readFile(join(folder, 'apple_query.xml'), 'utf8') : null,
    serp: entries.includes('serp.xml') ? await readFile(join(folder, 'serp.xml'), 'utf8') : null,
    aiCopy: entries.includes('aio_copy.txt') ? await readFile(join(folder, 'aio_copy.txt'), 'utf8') : null,
    finderTop: entries.includes('finder_top.xml') ? await readFile(join(folder, 'finder_top.xml'), 'utf8') : null,
    meta,
    final: finalXml,
    // Numeric order: dump_10 must come after dump_9, not after dump_1.
    scroll: await Promise.all(
      entries
        .filter((f) => /^dump_\d+\.xml$/.test(f))
        .sort((x, y) => Number(x.match(/\d+/)![0]) - Number(y.match(/\d+/)![0]))
        .map((f) => readFile(join(folder, f), 'utf8')),
    ),
    ai: await xml(/^aio_.*\.xml$/),
    /** The AI Overview as first shown, before "Show more". */
    aiInitial: entries.includes('aio_initial.xml') ? await readFile(join(folder, 'aio_initial.xml'), 'utf8') : null,
    flags: entries.includes('flags.txt') ? await readFile(join(folder, 'flags.txt'), 'utf8') : '',
    video: xmlOnlyFailure ? Buffer.alloc(0) : await wholeVideo(folder, entries, tag),
  };
}

