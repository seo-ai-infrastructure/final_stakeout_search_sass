import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { readFileSync } from 'node:fs';
import { cookieBelongsTo, decodeLocationCookie, describeCookieLooks } from '../packages/core/locationCookie';
import { readLocationCookie, watchLocationCookie } from '../apps/worker/src/locationCookieWatch';

const uule = (lat: number, lng: number, ms: number) =>
  'a+' + Buffer.from(`role:1\nproducer:12\nprovenance:6\ntimestamp:${ms * 1000}\nlatlng{\nlatitude_e7:${Math.round(lat * 1e7)}\nlongitude_e7:${Math.round(lng * 1e7)}\n}\nradius:-1`).toString('base64');
const HERE = { lat: 28.0395, lng: -81.9498 };
const LAST = { lat: 40.7501, lng: -74.0083 };

test('location cookie: coordinates and time are read, percent-encoded or not', () => {
  for (const v of [uule(HERE.lat, HERE.lng, 1_800_000_000_123), encodeURIComponent(uule(HERE.lat, HERE.lng, 1_800_000_000_123))])
    assert.deepEqual(decodeLocationCookie(v), { ...HERE, takenAtMs: 1_800_000_000_123 });
});

test('location cookie: anything else is not guessed at', () => {
  for (const v of [null, undefined, '', 'w+CAIQICIGUGFyaXM', 'a+', 'a+bm90aGluZyBoZXJl', '%E0%A4%A', uule(120, 10, 1)]) assert.equal(decodeLocationCookie(v), null);
});

test('location cookie: whose position it is', () => {
  assert.equal(cookieBelongsTo(HERE, HERE, LAST), 'this point');
  assert.equal(cookieBelongsTo(LAST, HERE, LAST), 'last point');
  assert.equal(cookieBelongsTo(HERE, HERE, HERE), 'both');
  assert.equal(cookieBelongsTo({ lat: 0, lng: 0 }, HERE, null), 'neither');
});

test('location cookie: the log line holds distances and ages, never coordinates or the cookie', () => {
  const start = 1_800_000_000_000;
  const line = describeCookieLooks(
    [
      { moment: 'opened', atMs: start + 6000, cookie: { ...LAST, takenAtMs: start - 300_000 } },
      { moment: 'warm-up', atMs: start + 14_000, cookie: 'unreadable' },
      { moment: 'keyword', atMs: start + 75_000, cookie: { ...HERE, takenAtMs: start + 52_000 } },
      { moment: 'end', atMs: start + 140_000, cookie: undefined },
    ],
    HERE, LAST, start, start + 50_000,
  );
  assert.match(line, /opened \(6 s\): last point, \d+ km from this point, 0 m from the last, taken 5 min before this run/);
  assert.match(line, /keyword \(75 s\): this point, 0 m from this point, .* taken 52 s into this run/);
  assert.match(line, /warm-up \(14 s\): written another way/);
  assert.match(line, /end \(140 s\): Chrome did not answer · refresh tapped at 50 s$/);
  assert.doesNotMatch(line, /28\.0|81\.9|40\.75|74\.0|a\+/);
});

// A stand-in for Chrome: /json/list, and a page that answers one DevTools question.
type Chrome = { port: number; server: Server; sockets: Set<Duplex>; asked: string[]; lists: number; url: string | null; cookies: { name: string; value: string }[] };
async function chrome(): Promise<Chrome> {
  const c: Chrome = { port: 0, server: null as unknown as Server, sockets: new Set(), asked: [], lists: 0, url: null, cookies: [] };
  c.server = createServer((_, res) => {
    c.lists++;
    res.end(JSON.stringify(c.url ? [{ id: 'w', type: 'worker', url: '' }, { id: 'p1', type: 'page', url: c.url }] : []));
  });
  c.server.on('upgrade', (req, socket) => {
    c.sockets.add(socket);
    socket.on('error', () => {});
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on('data', (d: Buffer) => {
      if ((d[0] & 15) !== 1) return;
      const n = d[1] & 127, at = n === 126 ? 4 : 2, len = n === 126 ? d.readUInt16BE(2) : n;
      const text = Buffer.from(d.subarray(at + 4, at + 4 + len).map((b, i) => b ^ d[at + (i % 4)])).toString();
      c.asked.push(JSON.parse(text).method);
      const body = Buffer.from(JSON.stringify({ id: 1, result: { cookies: c.cookies } }));
      const head = body.length < 126 ? Buffer.from([129, body.length]) : Buffer.from([129, 126, body.length >> 8, body.length & 255]);
      socket.write(Buffer.concat([head, body]));
    });
  });
  await new Promise<void>((r) => c.server.listen(0, '127.0.0.1', r));
  c.port = (c.server.address() as AddressInfo).port;
  return c;
}
const close = (c: Chrome) => {
  c.sockets.forEach((s) => s.destroy());
  c.server.close();
};

test('location cookie: only UULE leaves the reader, whatever else google.com has', async () => {
  const c = await chrome();
  c.cookies = [{ name: 'SESSION_LIKE', value: 'keep-out' }, { name: 'UULE', value: 'the-one' }];
  assert.equal(await readLocationCookie(c.port, 'p1'), 'the-one');
  c.cookies = [{ name: 'SESSION_LIKE', value: 'keep-out' }];
  assert.equal(await readLocationCookie(c.port, 'p1'), null);
  assert.deepEqual([...new Set(c.asked)], ['Network.getCookies']);
  close(c);
  assert.equal(await readLocationCookie(c.port, 'p1', 500), undefined);
});

const RUN = 'abc_1';
function phone(port: number) {
  const files = new Set<string>();
  const freed: number[] = [];
  return {
    freed,
    add: (n: string) => files.add(`/sdcard/stakeout/${RUN}${n}`),
    deps: {
      phoneSeconds: async () => Date.now() / 1000,
      forward: async () => port,
      unforward: async (p: number) => void freed.push(p),
      refreshedAt: async () => Math.round(Date.now() / 1000),
      waitForFile: async (paths: string[]) => {
        const end = Date.now() + 150;
        while (Date.now() < end) {
          const hit = paths.find((x) => files.has(x));
          if (hit) return hit;
          await new Promise((r) => setTimeout(r, 10));
        }
        return null;
      },
    },
  };
}

test('location cookie: looked at as Chrome opens, on the warm-up results, at the keyword and at the end', async () => {
  const c = await chrome();
  const p = phone(c.port);
  // The last point's Chrome is still up until the template has closed it: it must not be looked at.
  c.url = 'https://www.google.com/search?q=last+point';
  c.cookies = [{ name: 'UULE', value: uule(LAST.lat, LAST.lng, Date.now() - 300_000) }];
  setTimeout(() => {
    assert.equal(c.lists, 0);
    c.url = 'chrome-native://newtab/';
    p.add('_fb.sh');
  }, 300);
  setTimeout(() => (c.url = 'https://www.google.com/search?q=weather'), 900);
  setTimeout(() => {
    c.cookies = [{ name: 'UULE', value: uule(HERE.lat, HERE.lng, Date.now()) }];
    p.add('.rec');
  }, 3600);
  setTimeout(() => p.add('.done'), 4000);
  const r = await watchLocationCookie({ phone: { imageId: 'x', adbAddr: null }, run: RUN, done: () => false, until: Date.now() + 15000, deps: p.deps });
  close(c);
  assert.deepEqual(r.looks.map((l) => l.moment), ['opened', 'warm-up', 'keyword', 'end']);
  assert.deepEqual(r.looks.map((l) => l.cookie && l.cookie !== 'unreadable' && cookieBelongsTo(l.cookie, HERE, LAST)), ['last point', 'last point', 'this point', 'this point']);
  assert.ok(r.refreshedMs);
  assert.deepEqual(p.freed, [c.port]);
});

test('location cookie: a run that ends early, or a phone that will not answer, only ends the watch', async () => {
  const c = await chrome();
  const p = phone(c.port);
  p.add('.done');
  assert.deepEqual((await watchLocationCookie({ phone: { imageId: 'x', adbAddr: null }, run: RUN, done: () => false, until: Date.now() + 3000, deps: p.deps })).looks, []);
  const q = phone(c.port);
  q.add('_fb.sh');
  const failing = { ...q.deps, forward: async () => { throw new Error('ADB_FORWARD_FAILED'); }, phoneSeconds: async () => { throw new Error('gone'); } };
  assert.deepEqual((await watchLocationCookie({ phone: { imageId: 'x', adbAddr: null }, run: RUN, done: () => false, until: Date.now() + 3000, deps: failing })).looks, []);
  close(c);
});

test('location cookie: a tab still listed as the new-tab page is looked at during the warm-up too', async () => {
  const c = await chrome();
  const p = phone(c.port);
  c.url = 'chrome-native://newtab/';
  p.add('_fb.sh');
  setTimeout(() => p.add('.done'), 9500);
  const r = await watchLocationCookie({ phone: { imageId: 'x', adbAddr: null }, run: RUN, done: () => false, until: Date.now() + 15000, deps: p.deps });
  close(c);
  assert.deepEqual(r.looks.map((l) => [l.moment, l.cookie]), [['opened', null], ['warm-up', null]]);
});

test('location cookie: the watch never uses the shell that reconnects, which would cut the search off', () => {
  const watch = readFileSync(new URL('../apps/worker/src/locationCookieWatch.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(watch, /\bshell\(/);
  const file = readFileSync(new URL('../apps/worker/src/deviceShell.ts', import.meta.url), 'utf8');
  const peek = file.slice(file.indexOf('export async function adbPeek'), file.indexOf('/** Removes a forward'));
  assert.ok(peek.length > 100);
  assert.doesNotMatch(peek, /disconnect|connected\.delete/);
});
