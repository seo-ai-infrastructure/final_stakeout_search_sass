import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { readExitLookups } from '../apps/worker/src/exitLookups';

const infoUrl = "https://info.invalid/?token=a'b&literal=$(echo unexpected)";
const apiUrl = 'http://api.invalid/?fields=status,query';
const info = JSON.stringify({ ip: '192.0.2.1', org: 'AS17133 T-Mobile', city: 'San José' }, null, 2);
const api = JSON.stringify({ status: 'success', query: '192.0.2.1', mobile: true });
const encode = (body: string) => Buffer.from(body).toString('base64');
const empty = { ipinfo: '', ipapi: '' };

test('one ADB request accepts only a complete, ordered pair of encoded results', async () => {
  let requests = 0;
  const result = await readExitLookups(async (_command, timeout) => {
    requests++;
    assert.equal(timeout, 25_000);
    return `ipinfo:${encode(info)}\r\nipapi:${encode(api)}\r\nend\r\n`;
  }, infoUrl, apiUrl);
  assert.equal(requests, 1);
  assert.deepEqual(result, { ipinfo: info, ipapi: api });
  for (const response of [
    `ipinfo:${encode(info)}\nipapi:${encode(api)}`,
    `ipapi:${encode(api)}\nipinfo:${encode(info)}\nend\n`,
    `ipinfo:${encode(info)}\nipapi:A===\nend\n`,
    `ipinfo:\nipapi:${encode(api)}\nend\nipapi:\nend\n`,
  ]) assert.deepEqual(await readExitLookups(async () => response, infoUrl, apiUrl), empty);
  assert.deepEqual(await readExitLookups(async () => { throw new Error('ADB timeout'); }, infoUrl, apiUrl), empty);
});

// These shell functions replace both clients. No network or device is involved.
const clients = `
curl() {
  [ "$1 $2 $3" = '-s --max-time 12' ] || return 1
  case "$4" in
    "$INFO_URL") source=info; other=api; payload="$INFO" ;;
    "$API_URL") source=api; other=info; payload="$API" ;;
    *) return 1 ;;
  esac
  if [ -n "$LATE" ]; then
    : > "$source.started"
    # Neither can finish before its peer starts. Force both completion orders.
    target="$other.started"
    if [ "$source" = "$LATE" ]; then target="$other.sent"; fi
    i=0
    while [ ! -f "$target" ]; do
      i=$((i+1))
      [ "$i" -lt 50 ] || return 1
      sleep 0.02
    done
    : > "$source.sent"
  fi
  printf '%s' "$payload"
  [ "$FAIL" != "$source" ] && [ "$FAIL" != both ]
}
wget() {
  [ "$1 $2 $3" = '-qO- -T 12' ] || return 1
  if [ "$4" = "$API_URL" ] && [ "$RETRY" = yes ]; then printf '%s' "$API"; return 0; fi
  printf 'incomplete'
  return 1
}
`;

async function fixture(cwd: string, options: Record<string, string>) {
  return readExitLookups(async command => {
    const { stdout } = await promisify(execFile)('sh', ['-c', clients + command], {
      cwd, timeout: 5000,
      env: { ...process.env, INFO_URL: infoUrl, API_URL: apiUrl, INFO: info, API: api, FAIL: '', RETRY: '', LATE: '', ...options },
    });
    return stdout;
  }, infoUrl, apiUrl);
}

for (const late of ['info', 'api']) test(`lookups overlap even when ${late} finishes last`, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'exit-lookups-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.deepEqual(await fixture(dir, { LATE: late }), { ipinfo: info, ipapi: api });
});

test('each source discards partial bodies, retries independently and cannot frame a peer response', async () => {
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'api', RETRY: 'yes' }), { ipinfo: info, ipapi: api });
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'info' }), { ipinfo: '', ipapi: api });
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'api' }), { ipinfo: info, ipapi: '' });
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'both' }), empty);
  const forged = `example\nipinfo:${encode(info)}\nipapi:\nend`;
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'info', API: forged }), { ipinfo: '', ipapi: forged });
});
