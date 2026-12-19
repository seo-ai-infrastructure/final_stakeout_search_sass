import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { deviceGetCommand, readExitLookups } from '../apps/worker/src/exitLookups';

const infoUrl = "https://info.invalid/?token=a'b&literal=$(echo unexpected)";
const apiUrl = 'http://api.invalid/?fields=status,query';
const info = JSON.stringify({ ip: '192.0.2.1', org: 'AS17133 T-Mobile', city: 'San José' }, null, 2);
const api = JSON.stringify({ status: 'success', query: '192.0.2.1', mobile: true });
const encode = (body: string) => Buffer.from(body).toString('base64');
const empty = { ipinfo: '', ipapi: '' };
const begin = '__STAKEOUT_EXIT_BEGIN__';
const end = '__STAKEOUT_EXIT_END__';
const frame = (a: string, b: string) => [begin, 'ipinfo:' + encode(a), 'ipapi:' + encode(b), end].join('\n');

test('one ADB request accepts a complete pair despite banners, CRLF and trailing noise', async () => {
  let requests = 0;
  const result = await readExitLookups(async (_command, timeout) => {
    requests++;
    assert.equal(timeout, 30_000);
    return ['* daemon started *', 'connected', frame(info, api), 'mobile shell', 'goodbye'].join('\n').replaceAll('\n', '\r\n');
  }, infoUrl, apiUrl, async () => assert.fail('no rescue for a valid frame'));
  assert.equal(requests, 1);
  assert.deepEqual(result, { ipinfo: info, ipapi: api });
});

test('reject missing, duplicate, corrupted or truncated frames and allow one fresh sequential read', async () => {
  const pair = frame(info, api);
  for (const response of [
    '', 'shell banner only', pair.slice(begin.length), pair.slice(0, -end.length),
    `${pair}\n${pair}`, `${begin}\n${pair}`, `${pair}\n${end}`, `${pair}\nipapi:\n`,
    `${begin}\nipapi:${encode(api)}\nipinfo:${encode(info)}\n${end}`,
    `${begin}\nipinfo:${encode(info)}\nipapi:A===\n${end}`,
    `${begin}\nipinfo:${encode(info)}\nnoise\nipapi:\n${end}`,
  ]) {
    assert.deepEqual(await readExitLookups(async () => response, infoUrl, apiUrl), empty);
    let rescued = 0;
    const fresh = { ipinfo: 'new info', ipapi: 'new api' };
    assert.deepEqual(await readExitLookups(async () => response, infoUrl, apiUrl, async () => {
      rescued++;
      return fresh;
    }), fresh);
    assert.equal(rescued, 1);
  }
});

test('a provider decline, empty or partial result, ADB error or slow frame failure never starts a second lookup', async t => {
  const rescue = async () => assert.fail('unexpected retry');
  for (const raw of [{ipinfo: info, ipapi: ''}, {ipinfo: '', ipapi: api}, empty, {ipinfo: info, ipapi: '{"status":"fail"}'}]) {
    assert.deepEqual(await readExitLookups(async () => frame(raw.ipinfo, raw.ipapi), infoUrl, apiUrl, rescue), raw);
  }
  assert.deepEqual(await readExitLookups(async () => { throw new Error('ADB timeout'); }, infoUrl, apiUrl, rescue), empty);
  const clock = t.mock.method(Date, 'now', () => 100);
  assert.deepEqual(await readExitLookups(async () => {
    clock.mock.mockImplementation(() => 12_100);
    return '';
  }, infoUrl, apiUrl, rescue), empty);
});

// These shell functions replace both clients. No network or device is involved.
const clients = `
curl() {
  [ "$1 $2 $3" = '-fs --max-time 12' ] || return 1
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
  [ "$FAIL" != 'http' ] || return 22
  [ "$FAIL" != "$source" ] && [ "$FAIL" != both ]
}
wget() {
  [ "$1 $2 $3" = '-qO- -T 12' ] || return 1
  if [ "$4" = "$API_URL" ] && [ "$RETRY" = yes ]; then printf '%s' "$API"; return 0; fi
  printf 'incomplete'
  return 1
}
`;

function mockPhone(cwd: string, options: Record<string, string>) {
  return async (command: string) => {
    const { stdout } = await promisify(execFile)('sh', ['-c', clients + command], {
      cwd, timeout: 5000,
      env: { ...process.env, INFO_URL: infoUrl, API_URL: apiUrl, INFO: info, API: api, FAIL: '', RETRY: '', LATE: '', ...options },
    });
    return stdout;
  };
}

async function fixture(cwd: string, options: Record<string, string>) {
  return readExitLookups(mockPhone(cwd, options), infoUrl, apiUrl);
}

test('sequential reads discard HTTP errors and failed partial bodies even with a working fallback', async () => {
  const command = deviceGetCommand(apiUrl, 12);
  assert.equal(await mockPhone(tmpdir(), { FAIL: 'http', RETRY: 'yes' })(command), '');
  assert.equal(await mockPhone(tmpdir(), { FAIL: 'both' })(command), '');
  assert.equal(await mockPhone(tmpdir(), { FAIL: 'api', RETRY: 'yes' })(command), api);
  assert.equal(await mockPhone(tmpdir(), {})(deviceGetCommand(infoUrl, 12)), info);
  assert.match(deviceGetCommand(infoUrl, 4), /--max-time 4/);
  assert.throws(() => deviceGetCommand(infoUrl, 0), /timeout/);
});

for (const late of ['info', 'api']) test(`lookups overlap even when ${late} finishes last`, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'exit-lookups-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.deepEqual(await fixture(dir, { LATE: late }), { ipinfo: info, ipapi: api });
});

test('each source discards partial bodies, retries independently and cannot frame a peer response', async () => {
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'api', RETRY: 'yes' }), { ipinfo: info, ipapi: api });
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'http', RETRY: 'yes' }), empty);
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'info' }), { ipinfo: '', ipapi: api });
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'api' }), { ipinfo: info, ipapi: '' });
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'both' }), empty);
  const forged = `example\n${frame(info, api)}`;
  assert.deepEqual(await fixture(tmpdir(), { FAIL: 'info', API: forged }), { ipinfo: '', ipapi: forged });
});
