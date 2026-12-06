import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { appleCards } from './appleParser';
import { adbShellOnce } from './deviceShell';
import type { SurfaceActionContext } from './mobile';

export const APPLE_CHROME_RUNNER = Object.freeze({
  kind: 'adb_chrome',
  version: '1.0.1',
  sha256: createHash('sha256').update(readFileSync(new URL('./appleChromeCapture.ts', import.meta.url))).digest('hex'),
  browserPackage: 'com.android.chrome',
});

type Bounds = { left: number; top: number; right: number; bottom: number };
type UiNode = { node?: UiNode[]; [key: string]: unknown };
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (tag) => tag === 'node' });
const children = (n: UiNode): UiNode[] => [n, ...(n.node ?? []).flatMap(children)];
const label = (n: UiNode) => String(n.text || n['content-desc'] || '').trim();
const quote = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";

// Fixed, read-only probes after Chrome itself reports a network error. No page body,
// cookies, proxy credentials, redirects, user-agent override or TLS exceptions are used.
const VERSION_DIAGNOSTIC = "v=$(dumpsys package com.android.chrome | sed -n 's/^[[:space:]]*versionName=//p' | head -1); printf 'chrome_version=%s\\n' \"$v\"; printf 'android_release='; getprop ro.build.version.release; printf 'phone_utc='; date -u '+%Y-%m-%dT%H:%M:%SZ'";
export const APPLE_HTTPS_DIAGNOSTIC = "curl -q --silent --show-error --head --connect-timeout 4 --max-time 8 --proto '=https' --output /dev/null --write-out '\\nhttp_status=%{http_code}\\nremote_ip=%{remote_ip}\\ntls_verify=%{ssl_verify_result}\\nconnect_s=%{time_connect}\\nhandshake_s=%{time_appconnect}\\ntotal_s=%{time_total}\\n' 'https://maps.apple.com/' 2>&1; result=$?; printf 'curl_exit=%s\\n' \"$result\"";
const networkError = (labels: string[]) => labels.find((text) => /^ERR_(?:CONNECTION_[A-Z_]+|NAME_NOT_RESOLVED|TIMED_OUT|SSL_[A-Z_]+|CERT_[A-Z_]+|INTERNET_DISCONNECTED|NETWORK_CHANGED|TUNNEL_CONNECTION_FAILED|PROXY_CONNECTION_FAILED)$/.test(text)) ?? null;

function diagnosticFields(text: string) {
  return Object.fromEntries(text.slice(0, 4096).split(/\r?\n/).flatMap((line) => {
    const match = /^([a-z_]+)=(.*)$/.exec(line);
    return match ? [[match[1], match[2].trim()]] : [];
  }));
}

/** The phone's curl result is transport evidence, not proof that Chrome loaded Apple Maps. */
export function appleHttpsDiagnostic(raw: string) {
  const fields = diagnosticFields(raw);
  const numeric = (key: string) => /^\d+(?:\.\d+)?$/.test(fields[key] ?? '') ? Number(fields[key]) : null;
  const curlExit = numeric('curl_exit'), httpStatus = numeric('http_status'), tlsVerifyResult = numeric('tls_verify');
  return {
    kind: 'phone_shell_https_head', url: 'https://maps.apple.com/', method: 'HEAD',
    followsRedirects: false, certificateValidation: true,
    curlExit, httpStatus, tlsVerifyResult,
    tlsVerified: curlExit === 0 && httpStatus !== null && httpStatus > 0 && tlsVerifyResult === 0,
    remoteIp: /^[0-9a-f:.]{2,60}$/i.test(fields.remote_ip ?? '') ? fields.remote_ip : null,
    connectSeconds: numeric('connect_s'), handshakeSeconds: numeric('handshake_s'), totalSeconds: numeric('total_s'),
    error: raw.slice(0, 4096).split(/\r?\n/).find((line) => /^curl: \(\d+\)/.test(line))?.slice(0, 300) ?? (curlExit === 127 ? 'curl unavailable on phone' : null),
  };
}

function bounds(value: unknown): Bounds | null {
  const m = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(String(value ?? ''));
  if (!m) return null;
  const [left, top, right, bottom] = m.slice(1).map(Number);
  if (right <= left || bottom <= top || right > 10000 || bottom > 10000) return null;
  return { left, top, right, bottom };
}

/** Only observed Chrome/Apple result nodes can provide a list swipe area. Never tap consent UI. */
export function appleChromeScreen(xml: string, keyword: string, previouslyVerifiedOrigin = false) {
  if (xml.length > 4000000 || /<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error('APPLE_CHROME_INVALID_XML');
  const roots = parser.parse(xml)?.hierarchy?.node as UiNode[] | undefined;
  if (!Array.isArray(roots) || !roots.length) throw new Error('APPLE_CHROME_EMPTY_XML');
  const nodes = roots.flatMap(children);
  const labels = nodes.map(label).filter(Boolean);
  const chrome = nodes.some((n) => n.package === 'com.android.chrome');
  if (nodes.some((n) => /^com\.android\.chrome:id\/(?:terms_accept|fre_tos_and_privacy|fre_browser_signin_container|signin_fre_dismiss_button|sync_consent)/.test(String(n['resource-id'] ?? ''))))
    throw new Error('APPLE_CHROME_ONBOARDING Chrome requires a first-run or account choice');
  if (nodes.some((n) => /(?:permissioncontroller|packageinstaller)$/.test(String(n.package ?? '')) ||
    (/^com\.android\.chrome:id\//.test(String(n['resource-id'] ?? '')) && /^(?:allow|allow this time|allow while visiting the site|don't allow)$/i.test(label(n)))))
    throw new Error('APPLE_CHROME_PERMISSION_PROMPT an unresolved permission choice is on screen');
  if (labels.some((s) => /captcha|verify (?:that )?you(?: are|'re) human|unusual traffic|not a robot|access denied/i.test(s)))
    throw new Error('FLAG_CAPTCHA_DETECTED Apple capture stopped on a verification or block page');
  if (labels.some((s) => /^cannot complete request$/i.test(s))) throw new Error('RPA_SURFACE_ERROR apple_page_error');
  // A page heading can be repeated on support/legal pages. Establish the first origin from
  // Chrome's actual address bar, then keep it only while the toolbar is hidden by scrolling.
  const displayed = nodes.filter((n) => n['resource-id'] === 'com.android.chrome:id/url_bar').map(label).filter(Boolean);
  const origins = displayed.map((value) => {
    let url: URL;
    try { url = new URL(/^[a-z]+:\/\//i.test(value) ? value : 'https://' + value); }
    catch { throw new Error('APPLE_CHROME_ORIGIN_UNREADABLE Chrome address bar could not be verified'); }
    if (url.username || url.password || url.origin !== 'https://maps.apple.com')
      throw new Error('APPLE_CHROME_FOREIGN_ORIGIN Chrome is not displaying https://maps.apple.com');
    return url.origin;
  });
  const originVerified = origins.includes('https://maps.apple.com') || (!displayed.length && previouslyVerifiedOrigin);
  const onApple = chrome && originVerified;
  const typed = keyword.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const names = [...new Set(appleCards(xml).filter((c) => !c.ad && c.name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() !== typed).map((c) => c.name))];
  if (onApple && (names.some((name) => /^(?:terms (?:and conditions|of use|of service)|privacy (?:policy|notice))$/i.test(name)) ||
    labels.some((text) => /^(?:please review .{0,100} (?:terms|agreement).{0,80} to continue|by continuing,? you agree|agree and continue|accept and continue|i agree to)/i.test(text))))
    throw new Error('APPLE_CHROME_LEGAL_PROMPT a legal agreement screen is not a result list');
  const empty = onApple && labels.some((s) => /^no results\b/i.test(s));
  const candidates = onApple && names.length ? nodes.filter((n) => n.scrollable === 'true' && n.package === 'com.android.chrome').flatMap((n) => {
    const box = bounds(n.bounds);
    const contained = children(n).filter((child) => names.includes(label(child))).length;
    return box && contained && box.bottom - box.top >= 120 && box.right - box.left >= 80 ? [{ ...box, contained }] : [];
  }).sort((a, b) => (a.right - a.left) * (a.bottom - a.top) - (b.right - b.left) * (b.bottom - b.top)) : [];
  return { ready: onApple && (names.length > 0 || empty), empty, names, listBounds: candidates[0] ?? null, originVerified, labels: labels.slice(0, 12) };
}

export function appleListSwipe(box: Bounds) {
  const x = Math.round((box.left + box.right) / 2);
  const height = box.bottom - box.top;
  return { x, fromY: Math.round(box.top + height * 0.82), toY: Math.round(box.top + height * 0.25) };
}

type Dependencies = { command: typeof adbShellOnce; sleep: (ms: number) => Promise<void>; now: () => number };
export function createAppleChromeCapture(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = { command: adbShellOnce, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now, ...overrides };
  return async (c: SurfaceActionContext) => {
    const url = new URL(c.vars.start_url ?? '');
    if (url.origin !== 'https://maps.apple.com' || url.username || url.password || url.hash || url.pathname !== '/search' || url.searchParams.get('query') !== c.p.scan.keyword.trim().replace(/\s+/g, ' ') || url.searchParams.get('center') !== `${c.p.lat.toFixed(6)},${c.p.lng.toFixed(6)}`)
      throw new Error('APPLE_CHROME_URL_INVALID the Apple URL does not match this point');
    if (!/^[a-f0-9]{12}_\d+_\d+$/.test(c.tag)) throw new Error('APPLE_CHROME_RUN_ID_INVALID');
    const base = '/sdcard/stakeout/' + c.tag;
    let snapshot = 0, swipes = 0, verifiedOrigin = false;
    let diagnostics: Record<string, unknown> | undefined;
    const cmd = async (command: string, maxMs?: number) => {
      await c.checkpoint();
      if (deps.now() >= c.deadlineAt - 1000) throw new Error('POINT_TIME_CAP Apple capture budget expired');
      const commandDeadline = maxMs ? Math.min(c.deadlineAt, deps.now() + maxMs) : c.deadlineAt;
      const result = await deps.command(c.d, command, commandDeadline, c.checkpoint);
      await c.checkpoint();
      return result;
    };
    const pause = async (ms: number) => {
      await c.checkpoint();
      await deps.sleep(Math.min(ms, Math.max(0, c.deadlineAt - deps.now())));
      await c.checkpoint();
    };
    const dump = async () => {
      // Unknown/loading/browser UI is diagnostic evidence only. Never promote it into the
      // result-list files, which the unchanged Apple rank parser will later merge in order.
      const path = base + '_error.xml';
      const xml = await cmd(`uiautomator dump ${quote(path)} >/dev/null && cat ${quote(path)}`);
      const screen = appleChromeScreen(xml, c.p.scan.keyword, verifiedOrigin);
      verifiedOrigin = screen.originVerified;
      if (screen.ready) {
        const list = base + '_list_' + String(snapshot++).padStart(3, '0') + '.xml';
        await cmd(`cp ${quote(path)} ${quote(list)}`);
      }
      return { xml, screen };
    };
    const metadata = (state: string, stopReason?: string) => cmd(`printf %s ${quote(JSON.stringify({ ...APPLE_CHROME_RUNNER, state, startUrl: url.href, snapshots: snapshot, swipes, stopReason: stopReason ?? null, ...(diagnostics ? { diagnostics } : {}) }))} > ${quote(base + '.capture.json')}`);
    const diagnoseNetwork = async (code: string) => {
      diagnostics = { chromeError: code };
      if (deps.now() >= c.deadlineAt - 18000) {
        diagnostics.skipped = 'insufficient_action_budget';
        return;
      }
      try {
        const version = diagnosticFields(await cmd(VERSION_DIAGNOSTIC, 5000));
        diagnostics.chromeVersion = /^\d+(?:\.\d+){1,4}$/.test(version.chrome_version ?? '') ? version.chrome_version : null;
        diagnostics.androidRelease = /^\d+(?:\.\d+){0,2}$/.test(version.android_release ?? '') ? version.android_release : null;
        diagnostics.phoneUtc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(version.phone_utc ?? '') ? version.phone_utc : null;
        diagnostics.https = appleHttpsDiagnostic(await cmd(APPLE_HTTPS_DIAGNOSTIC, 10000));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Cancellation and ownership loss always win; a diagnostic must never continue after either.
        if (/^(?:CANCELLED|DEVICE_LEASE)/.test(message)) throw error;
        diagnostics.unavailable = message.split(/[ :]/)[0].slice(0, 80);
      }
      console.info('[apple-chrome] network diagnostic', c.tag, JSON.stringify(diagnostics));
    };

    await c.checkpoint();
    const installed = (await cmd('pm list packages com.android.chrome')).split(/\r?\n/).map((s) => s.trim());
    if (!installed.includes('package:com.android.chrome')) throw new Error('PHONE_APP_MISSING Existing Chrome is required for this Apple capture mode');
    await cmd('mkdir -p /sdcard/stakeout');
    await metadata('starting');
    await cmd(`touch ${quote(base + '.rec')}`);
    await pause(600);
    const opened = await cmd(`am start -W -a android.intent.action.VIEW -d ${quote(url.href)} -p com.android.chrome --ez create_new_tab true`);
    if (/\bError:|unable to resolve|does not exist/i.test(opened)) throw new Error('APPLE_CHROME_OPEN_FAILED ' + opened.replace(/\s+/g, ' ').slice(0, 140));
    await pause(2000);
    const loadUntil = Math.min(deps.now() + 30000, c.deadlineAt - 15000);
    let current = await dump();
    while (!current.screen.ready && deps.now() < loadUntil) {
      await pause(1500);
      current = await dump();
    }
    if (!current.screen.ready) {
      const code = networkError(current.screen.labels);
      if (code) {
        await diagnoseNetwork(code);
        await metadata('failed', code);
      }
      throw new Error('APPLE_CHROME_UNKNOWN_SCREEN ' + current.screen.labels.join(' | ').slice(0, 150));
    }
    let stopReason = current.screen.empty ? 'no_results' : 'snapshot_limit';
    let unchanged = 0;
    const seen = new Set(current.screen.names);
    while (!current.screen.empty && swipes < 7 && seen.size < 25) {
      const box = current.screen.listBounds;
      if (!box) throw new Error('APPLE_CHROME_LIST_BOUNDS_UNKNOWN the result list has no observed scrollable bounds');
      const swipe = appleListSwipe(box);
      await cmd(`input swipe ${swipe.x} ${swipe.fromY} ${swipe.x} ${swipe.toY} 650`);
      swipes++;
      await pause(1200);
      const next = await dump();
      if (!next.screen.ready) throw new Error('APPLE_CHROME_RESULTS_LOST ' + next.screen.labels.join(' | ').slice(0, 150));
      unchanged = next.screen.names.join('\n') === current.screen.names.join('\n') ? unchanged + 1 : 0;
      next.screen.names.forEach((n) => seen.add(n));
      current = next;
      if (unchanged >= 2) { stopReason = 'unchanged_list'; break; }
    }
    if (seen.size >= 25) stopReason = '25_business_limit';
    if (stopReason === 'snapshot_limit') throw new Error('APPLE_CHROME_COVERAGE_INCOMPLETE the bounded list pass did not reach an observed end or 25 businesses');
    await metadata('completed', stopReason);
    // .done is a success marker only. Shared capturePoint handles abort/stop and retains all
    // original XML/video on errors, with no onboarding, permission, Terms or CAPTCHA interaction.
    await cmd(`touch ${quote(base + '.done')}`);
    return { snapshots: snapshot, swipes, stopReason, observedBusinesses: seen.size };
  };
}

export const captureAppleInChrome = createAppleChromeCapture();
