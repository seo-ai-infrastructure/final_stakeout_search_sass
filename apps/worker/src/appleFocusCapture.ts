import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { appleStartUrl } from '@stakeout/core/appleMaps';
import { APPLE_HTTPS_DIAGNOSTIC, appleHttpsDiagnostic, appleListSwipe } from './appleChromeCapture';
import { validatedAppleFocusScreen } from './appleOrigin';
import { appleCards } from './appleParser';
import { adbShellOnce } from './deviceShell';
import { normalizeName } from './xmlParser';
import type { SurfaceActionContext } from './mobile';

export const APPLE_FOCUS_RUNNER = Object.freeze({
  kind: 'adb_focus',
  version: '1.0.0',
  sha256: createHash('sha256').update(readFileSync(new URL('./appleFocusCapture.ts', import.meta.url))).digest('hex'),
  browserPackage: 'org.mozilla.focus',
});

type UiNode = ReturnType<typeof validatedAppleFocusScreen>['nodes'][number];
type Bounds = { left: number; top: number; right: number; bottom: number };
const quote = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
const label = (n: UiNode) => String(n.text || n['content-desc'] || '').replace(/\s+/g, ' ').trim();
const descendants = (n: UiNode): UiNode[] => n['visible-to-user'] === 'false' ? [] : [n, ...(n.node ?? []).flatMap(descendants)];
const digest = (xml: string) => createHash('sha256').update(xml).digest('hex');
function bounds(value: unknown): Bounds | null {
  const m = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(String(value ?? ''));
  if (!m) return null;
  const [left, top, right, bottom] = m.slice(1).map(Number);
  return right > left && bottom > top && right <= 10000 && bottom <= 10000 ? { left, top, right, bottom } : null;
}

/** A verified Focus page supplies both the cards and its observed scrollable list. */
export function appleFocusScreen(xml: string, keyword: string, previouslyVerifiedOrigin = false) {
  const observed = validatedAppleFocusScreen(xml, previouslyVerifiedOrigin);
  const web = new Set(observed.webNodes);
  const labels = observed.webNodes.map(label).filter(Boolean);
  const visibleNames = new Set(labels.map(normalizeName));
  const typed = normalizeName(keyword);
  const names = observed.originVerified ? [...new Set(appleCards(xml)
    .filter((card) => !card.ad && normalizeName(card.name) !== typed).map((card) => card.name))] : [];
  // The rank parser reads the original XML later. Reject any card name that only
  // appeared in hidden/native UI rather than quietly filtering it from this pass.
  if (names.some((name) => !visibleNames.has(normalizeName(name)))) throw new Error('APPLE_FOCUS_UNOBSERVED_RESULTS a parsed card is outside the visible web page');
  const empty = observed.originVerified && names.length === 0 && labels.some((s) => /^no results\b/i.test(s));
  const candidates = observed.originVerified && names.length ? observed.webNodes.flatMap((n) => {
    if (n.package !== APPLE_FOCUS_RUNNER.browserPackage || n.scrollable !== 'true') return [];
    const box = bounds(n.bounds);
    const contained = descendants(n).filter((child) => web.has(child) && names.includes(label(child))).length;
    return box && contained && box.bottom - box.top >= 120 && box.right - box.left >= 80 ? [{ ...box, contained }] : [];
  }).sort((a, b) => (a.right - a.left) * (a.bottom - a.top) - (b.right - b.left) * (b.bottom - b.top)) : [];
  return {
    ready: observed.originVerified && (names.length > 0 || empty), empty, names,
    listBounds: candidates[0] ?? null, originVerified: observed.originVerified,
    nativeUrls: observed.nativeUrls, labels: observed.labels.slice(0, 12),
  };
}

type Dependencies = { command: typeof adbShellOnce; sleep: (ms: number) => Promise<void>; now: () => number };
export function createAppleFocusCapture(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = { command: adbShellOnce, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now, ...overrides };
  return async (c: SurfaceActionContext): Promise<Record<string, unknown>> => {
    const expectedUrl = appleStartUrl(c.p.lat, c.p.lng, c.p.scan.keyword);
    if (c.vars.start_url !== expectedUrl) throw new Error('APPLE_FOCUS_URL_INVALID the prepared Apple URL does not match this point');
    if (!/^[a-f0-9]{12}_\d+_\d+$/.test(c.tag)) throw new Error('APPLE_FOCUS_RUN_ID_INVALID');
    const base = '/sdcard/stakeout/' + c.tag;
    const folder = '/data/local/tmp/rt/' + c.tag;
    let snapshot = 0, swipes = 0, verifiedOrigin = false;
    let launchOutput: string | undefined, lastScreenSha256: string | undefined, nativeUrls: string[] = [];
    let diagnostics: Record<string, unknown> | undefined;
    const check = async () => {
      await c.checkpoint();
      if (deps.now() >= c.deadlineAt - 1000) throw new Error('POINT_TIME_CAP Apple capture budget expired');
    };
    const cmd = async (text: string, maxMs?: number) => {
      await check();
      const commandDeadline = maxMs ? Math.min(c.deadlineAt, deps.now() + maxMs) : c.deadlineAt;
      const out = await deps.command(c.d, text, commandDeadline, check);
      await check();
      return out;
    };
    const pause = async (ms: number) => { await check(); await deps.sleep(Math.min(ms, Math.max(0, c.deadlineAt - deps.now() - 1000))); await check(); };
    const metadata = (state: string, stopReason?: string) => cmd(`printf %s ${quote(JSON.stringify({
      ...APPLE_FOCUS_RUNNER, state, startUrl: expectedUrl, snapshots: snapshot, swipes,
      stopReason: stopReason ?? null, launchOutput, lastScreenSha256, nativeUrls,
      ...(diagnostics ? { diagnostics } : {}),
    }))} > ${quote(base + '.capture.json')}`);
    const dump = async () => {
      // Loading, onboarding and security pages stay diagnostic evidence. Only a
      // verified result list (or explicit no-results page) is copied to _list_.
      const path = base + '_error.xml';
      const xml = await cmd(`uiautomator dump ${quote(path)} >/dev/null && cat ${quote(path)}`);
      lastScreenSha256 = digest(xml);
      const screen = appleFocusScreen(xml, c.p.scan.keyword, verifiedOrigin);
      verifiedOrigin = screen.originVerified;
      nativeUrls = screen.nativeUrls;
      if (screen.ready) {
        // VIEW can resume a stale tab. The first saved result frame must itself
        // show this exact requested URL, not just the Apple host or a loading URL.
        if (snapshot === 0 && (screen.nativeUrls.length !== 1 || screen.nativeUrls[0] !== expectedUrl))
          throw new Error('APPLE_FOCUS_RESULT_URL_MISMATCH the first result snapshot does not show the exact requested native URL');
        const list = base + '_list_' + String(snapshot).padStart(3, '0') + '.xml';
        await cmd(`cp ${quote(path)} ${quote(list)}`);
        snapshot++;
      }
      return screen;
    };
    const diagnoseTransport = async (transportError: string) => {
      diagnostics = { focusError: transportError.slice(0, 200) };
      if (deps.now() >= c.deadlineAt - 12000) {
        diagnostics.skipped = 'insufficient_action_budget';
        return;
      }
      try {
        // Fixed HTTPS HEAD only, with normal certificate validation and no redirects.
        // It is transport evidence, never evidence that Apple search results loaded.
        diagnostics.https = appleHttpsDiagnostic(await cmd(APPLE_HTTPS_DIAGNOSTIC, 10000));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/^(?:CANCELLED|DEVICE_LEASE|POINT_TIME_CAP)/.test(message)) throw error;
        diagnostics.unavailable = message.split(/[ :]/)[0].slice(0, 80);
      }
    };

    try {
      const installed = (await cmd('pm list packages org.mozilla.focus')).split(/\r?\n/).map((s) => s.trim());
      if (!installed.includes('package:org.mozilla.focus')) throw new Error('PHONE_APP_MISSING Firefox Focus is required for this Apple capture mode');
      if ((await cmd(`test -s ${quote(folder + '/meta.txt')} && echo recorder_ready`)).trim() !== 'recorder_ready')
        throw new Error('APPLE_FOCUS_RECORDER_MISSING');
      await cmd('mkdir -p /sdcard/stakeout');
      await metadata('starting');
      await cmd(`touch ${quote(base + '.rec')}`);
      const recorderUntil = Math.min(deps.now() + 5000, c.deadlineAt - 1000);
      let recording = false;
      do {
        recording = /^rec_start=\d+$/m.test(await cmd(`cat ${quote(folder + '/meta.txt')}`));
        if (recording) break;
        await pause(300);
      } while (deps.now() < recorderUntil);
      if (!recording) throw new Error('APPLE_FOCUS_RECORDER_NOT_STARTED');
      try {
        // One explicit HTTPS URL, containing this exact point and keyword. No UI
        // typing, onboarding action, HTTP fallback, restart or navigation retry.
        launchOutput = (await cmd(`am start -W -a android.intent.action.VIEW -d ${quote(expectedUrl)} -p org.mozilla.focus`)).replace(/\s+/g, ' ').trim().slice(0, 600);
      } catch (error) {
        launchOutput = String(error instanceof Error ? error.message : error).replace(/\s+/g, ' ').slice(0, 600);
        throw error;
      }
      if (/\bError:|Exception|unable to resolve|does not exist/i.test(launchOutput)) throw new Error('APPLE_FOCUS_OPEN_FAILED');
      await metadata('loading');
      await pause(2000);
      const loadUntil = Math.min(deps.now() + 30000, c.deadlineAt - 15000);
      let current = await dump();
      while (!current.ready && deps.now() < loadUntil) {
        await pause(1500);
        current = await dump();
      }
      if (!current.ready) {
        const error = new Error('APPLE_FOCUS_UNKNOWN_SCREEN ' + current.labels.join(' | ').slice(0, 150));
        // A blank page at the exact requested native URL may never render a Gecko
        // error. A bounded HEAD is diagnostic only; the capture still fails.
        if (current.nativeUrls.length === 1 && current.nativeUrls[0] === expectedUrl)
          Object.assign(error, { transportError: 'load_timeout_at_requested_url' });
        throw error;
      }
      let stopReason = current.empty ? 'no_results' : 'snapshot_limit';
      let unchanged = 0;
      const seen = new Set(current.names.map(normalizeName));
      while (!current.empty && swipes < 7 && seen.size < 25) {
        if (!current.listBounds) throw new Error('APPLE_FOCUS_LIST_BOUNDS_UNKNOWN the result list has no observed scrollable bounds');
        const swipe = appleListSwipe(current.listBounds);
        await cmd(`input swipe ${swipe.x} ${swipe.fromY} ${swipe.x} ${swipe.toY} 650`);
        swipes++;
        await pause(1200);
        const next = await dump();
        if (!next.ready || next.empty) throw new Error('APPLE_FOCUS_RESULTS_LOST ' + next.labels.join(' | ').slice(0, 150));
        unchanged = next.names.join('\n') === current.names.join('\n') ? unchanged + 1 : 0;
        next.names.forEach((name) => seen.add(normalizeName(name)));
        current = next;
        if (unchanged >= 2) { stopReason = 'unchanged_list'; break; }
      }
      if (seen.size >= 25) stopReason = '25_business_limit';
      if (stopReason === 'snapshot_limit') throw new Error('APPLE_FOCUS_COVERAGE_INCOMPLETE the bounded list pass did not reach an unchanged list or 25 businesses');
      await metadata('completed', stopReason);
      await cmd(`touch ${quote(base + '.done')}`);
      return { snapshots: snapshot, swipes, stopReason, observedBusinesses: seen.size };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Lost ownership, cancellation and deadline exhaustion forbid further phone
      // commands. Shared capturePoint stops its recorder and retains the evidence.
      if (!/^(?:CANCELLED|DEVICE_LEASE|POINT_TIME_CAP)/.test(message)) {
        const transportError = (error as { transportError?: unknown } | null)?.transportError;
        if (typeof transportError === 'string') await diagnoseTransport(transportError);
        await metadata('failed', message.split(/[ :]/)[0]).catch((writeError) => {
          const writeMessage = writeError instanceof Error ? writeError.message : String(writeError);
          if (/^(?:CANCELLED|DEVICE_LEASE|POINT_TIME_CAP)/.test(writeMessage)) throw writeError;
        });
      }
      throw error;
    }
  };
}

export const captureAppleInFocus = createAppleFocusCapture();
