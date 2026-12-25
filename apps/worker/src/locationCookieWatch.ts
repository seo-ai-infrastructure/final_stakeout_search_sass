import { decodeLocationCookie, type CookieLook, type CookieMoment } from '@stakeout/core/locationCookie';
import { isResultsPage } from '@stakeout/core/aioSources';
import { shellQuote } from '@stakeout/core/runner';
import { adbForward, adbForwardRemove, adbPeek } from './deviceShell';

/**
 * Looks at Google's location cookie up to four times while the search template runs, for the log
 * only (see packages/core/locationCookie.ts). Nothing is tapped, typed, set or cleared, no result
 * depends on it, it never throws, and a slow phone never makes it reconnect (adbPeek).
 *
 * Each look is one short DevTools session with one question, over the ADB link the AI Overview
 * reader already uses. Chrome answers with google.com's cookies; the one named UULE is kept and the
 * rest dropped on the spot: never logged, stored or returned from readLocationCookie.
 */

type Phone = { imageId: string; adbAddr: string | null };
type Target = { id: string; type: string; url: string };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The UULE cookie's value: null when google.com has none, undefined when Chrome gave no answer. */
export function readLocationCookie(port: number, targetId: string, timeoutMs = 2000): Promise<string | null | undefined> {
  return new Promise((resolve) => {
    let settled = false;
    let ws: WebSocket | null = null;
    const finish = (v: string | null | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        /* already closed */
      }
      resolve(v);
    };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    try {
      ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${encodeURIComponent(targetId)}`);
    } catch {
      finish(undefined);
      return;
    }
    ws.addEventListener('open', () => ws?.send(JSON.stringify({ id: 1, method: 'Network.getCookies', params: { urls: ['https://www.google.com/search'] } })));
    ws.addEventListener('message', (m) => {
      try {
        const msg = JSON.parse(String(m.data)) as { id?: number; result?: { cookies?: { name?: string; value?: string }[] } };
        if (msg.id !== 1) return;
        if (!Array.isArray(msg.result?.cookies)) return finish(undefined);
        finish(msg.result.cookies.find((c) => c.name === 'UULE')?.value ?? null);
      } catch {
        finish(undefined);
      }
    });
    ws.addEventListener('error', () => finish(undefined));
    ws.addEventListener('close', () => finish(undefined));
  });
}

/** What the watch needs from the outside, replaceable in tests (default: the phone over ADB). */
export type CookieWatchDeps = {
  forward: () => Promise<number>;
  unforward: (port: number) => Promise<void>;
  /** The phone's clock, in seconds. */
  phoneSeconds: () => Promise<number>;
  /** Holds on the phone until one of the files exists: the one found, or null after about `ms`. */
  waitForFile: (paths: string[], ms: number) => Promise<string | null>;
  /** When the template tapped "Update location" (the phone's clock, in seconds), or null. */
  refreshedAt: () => Promise<number | null>;
  read: (port: number, targetId: string) => Promise<string | null | undefined>;
};

export type CookieWatch = { looks: CookieLook[]; startMs: number; refreshedMs: number | null };

export async function watchLocationCookie(opts: {
  phone: Phone;
  /** The template's name for this point's files on the phone (/sdcard/stakeout/<run>.rec ...). */
  run: string;
  done: () => boolean;
  until: number;
  deps?: Partial<CookieWatchDeps>;
}): Promise<CookieWatch> {
  const { phone, run, done, until } = opts;
  const base = '/sdcard/stakeout/' + run;
  const deps: CookieWatchDeps = {
    forward: () => adbForward(phone, 'localabstract:chrome_devtools_remote'),
    unforward: (port) => adbForwardRemove(phone, port),
    phoneSeconds: async () => Number((await adbPeek(phone, 'date +%s', 8000)).trim()),
    // The phone answers on its own before the ADB call times out.
    waitForFile: async (paths, ms) => {
      const rounds = Math.max(1, Math.ceil(ms / 300));
      const out = await adbPeek(
        phone,
        `i=0; while [ $i -lt ${rounds} ]; do for f in ${paths.map(shellQuote).join(' ')}; do [ -e "$f" ] && { echo "found=$f"; exit 0; }; done; sleep 0.3; i=$((i+1)); done; echo found=`,
        ms + 10000,
      );
      const hit = (/found=(.*)/.exec(out)?.[1] ?? '').trim();
      return paths.includes(hit) ? hit : null;
    },
    refreshedAt: async () => {
      const m = /^(\d{9,11})\b/m.exec(await adbPeek(phone, `head -n 1 ${shellQuote(base + '.location_refreshed')} 2>/dev/null; true`, 8000));
      return m ? Number(m[1]) : null;
    },
    read: readLocationCookie,
    ...opts.deps,
  };
  const looks: CookieLook[] = [];
  const phoneNow = await deps.phoneSeconds().catch(() => NaN);
  const offset = Number.isFinite(phoneNow) && phoneNow > 0 ? phoneNow * 1000 - Date.now() : 0;
  const now = () => Date.now() + offset;
  const startMs = now();
  let refreshedMs: number | null = null;
  const over = () => done() || Date.now() >= until;
  const waitFor = async (paths: string[]) => {
    let hit: string | null = null;
    while (!hit && !over()) hit = await deps.waitForFile(paths, Math.min(10000, Math.max(1000, until - Date.now()))).catch(async () => (await pause(1000), null));
    return hit;
  };
  // The template's helper file: written after it has closed the Chrome the last point left open, so
  // whatever answers from here on is this point's Chrome.
  const files = { closed: base + '_fb.sh', typing: base + '.rec', done: base + '.done' };

  let port = 0;
  // Attaches to nothing: a plain page list.
  const pages = async (): Promise<Target[]> => {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
    const list = (await res.json()) as unknown;
    return Array.isArray(list) ? (list as Target[]).filter((t) => t.type === 'page') : [];
  };
  const look = async (moment: CookieMoment, page: Target | undefined) => {
    const atMs = now();
    const value = page ? await deps.read(port, page.id).catch(() => undefined) : undefined;
    looks.push({ moment, atMs, cookie: value === undefined || value === null ? value : (decodeLocationCookie(value) ?? 'unreadable') });
  };

  try {
    const first = await waitFor([files.closed, files.typing, files.done]);
    if (!first || first === files.done) return { looks, startMs, refreshedMs };
    port = await deps.forward();
    if (first === files.closed) {
      // As soon as Chrome is up, then once its warm-up results have had a moment to load. The time
      // limit keeps both ahead of the keyword; a page that never came is simply not looked at.
      const limit = Math.min(until, Date.now() + 40000);
      let opened = 0;
      while (!over() && Date.now() < limit) {
        const list = await pages().catch(() => [] as Target[]);
        if (list.length && !opened) {
          opened = Date.now();
          await look('opened', list[0]);
        }
        const results = list.find((t) => isResultsPage(t.url));
        // Chrome can go on listing the tab under the address it had before the search (see aioWatch):
        // the cookie is the same from any tab, so after 8 s it is looked at all the same.
        if (results || (opened && list.length && Date.now() - opened > 8000)) {
          if (results) await pause(1500);
          await look('warm-up', results ?? list[0]);
          break;
        }
        await pause(500);
      }
    }
    if ((await waitFor([files.typing, files.done])) === files.typing) {
      await look('keyword', (await pages().catch(() => [] as Target[]))[0]);
      refreshedMs = await deps.refreshedAt().then((s) => (s === null ? null : s * 1000)).catch(() => null);
      if ((await waitFor([files.done])) === files.done) await look('end', (await pages().catch(() => [] as Target[]))[0]);
    }
  } catch {
    /* only for the log: whatever was seen is kept */
  } finally {
    if (port) await deps.unforward(port).catch(() => {});
  }
  return { looks, startMs, refreshedMs };
}
