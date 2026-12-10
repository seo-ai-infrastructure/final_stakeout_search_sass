import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { c as pack } from 'tar';
import { shellQuote } from '@stakeout/core/runner';
import { pull, shell } from './deviceShell';
import type { LeasedDevice } from './duoplus';

/** Recover only the failed attempt's saved diagnostic frame. Never sample the live screen. */
export async function recoverAppleFailureBundle(d: LeasedDevice, folder: string, tag: string, dir: string, local: string, reason: string) {
  const sources = [folder + '/error.xml', '/sdcard/stakeout/' + tag + '_error.xml'];
  await d.assertOwned();
  const source = (await shell(d, `for f in ${sources.map(shellQuote).join(' ')}; do
    [ -s "$f" ] && [ "$(wc -c < "$f")" -le 4000000 ] && { echo "$f"; break; }
  done; true`)).trim();
  if (!sources.includes(source)) return false;
  const staging = join(dir, 'apple-failure'), point = join(staging, tag);
  await mkdir(point, { recursive: true });
  const frame = join(point, 'error.xml');
  await d.assertOwned();
  await pull(d, source, frame, 15000);
  const { size } = await stat(frame);
  if (!size || size > 4_000_000) return false;
  const detail = reason.replace(/[\r\n]+/g, ' ').slice(0, 160);
  await writeFile(join(point, 'meta.txt'), 'mode=apple_rpa\nevidence=recovered_error_frame\ndone_status=failed\nsurface_error=' + detail + '\n');
  await pack({ cwd: staging, file: local, gzip: true }, [tag]);
  return true;
}
