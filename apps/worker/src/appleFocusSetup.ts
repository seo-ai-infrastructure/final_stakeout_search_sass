import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { redis } from '@stakeout/core/redis';
import { appleStartUrl } from '@stakeout/core/appleMaps';
import { focusShowsExactAppleUrl } from './appleOrigin';
import { adbShellOnce } from './deviceShell';
import type { SurfaceActionContext } from './mobile';

// This is the single setup action Brock explicitly approved on Dec 6. It is not a
// fleet onboarding policy, and the environment token alone cannot widen its scope.
export const FOCUS_SETUP_APPROVAL = Object.freeze({
  token: 'brock-20261206-focus-saptq',
  phone: 'SAPtq',
  version: '161.0.1',
  scanId: 'cmxbal8910004zt4d4yxbahtt',
  pinId: 'cmxbal8910005zt4dnlqf0ws2',
  expiresAt: Date.parse('2026-12-07T15:13:00Z'),
});
const PACKAGE = 'org.mozilla.focus';
const AGREEMENT = 'By continuing, you agree to the Firefox Terms of Use.';
const WELCOME = 'Welcome to Firefox Focus';
const DEFAULT_PROMPT = [
  'Focus isn’t like other browsers',
  'We clear your history when you close the app for extra privacy.',
  'Make Focus your default to protect your data with every link you open.',
  'Set as default browser',
];
const DEFAULT_PROMPT_LABELS = ['Firefox Focus', ...DEFAULT_PROMPT, 'Skip'];
const approvalToken = () => process.env.APPLE_FOCUS_SETUP_APPROVAL;
export const focusSetupRequested = (p: { id: string }) => approvalToken() === FOCUS_SETUP_APPROVAL.token && p.id === FOCUS_SETUP_APPROVAL.pinId;

type UiNode = { node?: UiNode[]; [key: string]: unknown };
type Bounds = { left: number; top: number; right: number; bottom: number };
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (tag) => tag === 'node' });
const normalize = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const label = (n: UiNode) => normalize(n.text || n['content-desc']);
const descendants = (n: UiNode): UiNode[] => n['visible-to-user'] === 'false' ? [] : [n, ...(n.node ?? []).flatMap(descendants)];
const quote = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";
const digest = (xml: string) => createHash('sha256').update(xml).digest('hex');
function bounds(value: unknown): Bounds | null {
  const m = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(String(value ?? ''));
  if (!m) return null;
  const [left, top, right, bottom] = m.slice(1).map(Number);
  return right > left && bottom > top && right <= 10000 && bottom <= 10000 ? { left, top, right, bottom } : null;
}

/** Native consent controls only; a web page that repeats the wording is never actionable. */
export function focusSetupScreen(xml: string) {
  if (xml.length > 4000000 || /<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error('APPLE_FOCUS_INVALID_XML');
  const roots = parser.parse(xml)?.hierarchy?.node as UiNode[] | undefined;
  if (!Array.isArray(roots) || !roots.length) throw new Error('APPLE_FOCUS_EMPTY_XML');
  const nodes = roots.flatMap(descendants);
  const own = nodes.filter((n) => n.package === PACKAGE && n['visible-to-user'] !== 'false');
  const labels = own.map(label).filter(Boolean);
  const foreign = nodes.some((n) => n.package && n.package !== PACKAGE && n.package !== 'com.android.systemui');
  const web = own.some((n) => /WebView|GeckoView/.test(String(n.class ?? '')) || n['resource-id'] === PACKAGE + ':id/engineView');
  const blocked = foreign || labels.some((s) => /captcha|verify (?:that )?you(?: are|'re) human|access denied/i.test(s));
  const native = own.length > 0 && !web && !blocked;
  const welcome = native && labels.includes(WELCOME) && labels.join(' ').includes(AGREEMENT);
  const buttons = welcome ? own.filter((n) => {
    if (n.clickable !== 'true' || n.enabled !== 'true') return false;
    const texts = descendants(n).map(label).filter(Boolean);
    return texts.length > 0 && texts.every((s) => s === 'Continue') && bounds(n.bounds);
  }) : [];
  const continueBounds = buttons.length === 1 ? bounds(buttons[0].bounds) : null;
  const defaultPrompt = native && !welcome && DEFAULT_PROMPT_LABELS.every((s) => labels.includes(s)) &&
    labels.every((s) => DEFAULT_PROMPT_LABELS.includes(s));
  const skipButtons = defaultPrompt ? own.filter((n) => {
    if (n.clickable !== 'true' || n.enabled !== 'true') return false;
    const texts = descendants(n).map(label).filter(Boolean);
    return texts.length > 0 && texts.every((s) => s === 'Skip') && bounds(n.bounds);
  }) : [];
  const skipBounds = skipButtons.length === 1 ? bounds(skipButtons[0].bounds) : null;
  // These toolbar IDs and this page identity were observed in the original failed
  // recording/XML. One Back returns from the Terms page, without accepting it.
  const termsToolbar = own.some((n) => n['resource-id'] === PACKAGE + ':id/mozac_browser_toolbar_url_view' && /^(?:https:\/\/)?www\.mozilla\.org\/?$/.test(label(n))) &&
    labels.includes('Firefox Focus and Klar Terms of Use') && labels.includes('Return to previous app');
  // The original final XML shows the same page scrolled until its native toolbar
  // is hidden. This identity permits Back only; it never authorizes a consent tap.
  const scrolledTerms = own.some((n) => n['resource-id'] === PACKAGE + ':id/engineView') &&
    own.some((n) => n.class === 'android.webkit.WebView' && label(n) === 'Firefox: About Your Rights — Mozilla') &&
    labels.includes('Firefox Focus and Klar Privacy Notice') && labels.includes('Mozilla Gives You Certain Rights and Permissions') && labels.includes('Firefox is Open Source Software');
  const termsPage = !blocked && (termsToolbar || scrolledTerms);
  // A native URL editor is evidence that the single welcome step has completed.
  // Unknown defaults, permissions or other onboarding pages remain blocked.
  const ready = native && !labels.includes(WELCOME) && !labels.some((s) => /terms of use|by continuing|set as default|make .{0,40}default|allow|permission/i.test(s)) &&
    own.some((n) => n.class === 'android.widget.EditText' && n.enabled === 'true' &&
      (/^Search or enter (?:an )?address$/i.test(label(n)) || /^Search or enter (?:an )?address$/i.test(normalize(n.hint))));
  return { kind: welcome ? 'welcome' : defaultPrompt ? 'default_prompt' : termsPage ? 'terms' : ready ? 'ready' : 'unknown', continueBounds, skipBounds, labels: labels.slice(0, 12) };
}

type Dependencies = {
  command: typeof adbShellOnce;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  token: () => string | undefined;
  claim: (key: string, value: string) => Promise<boolean>;
};

export function createApprovedFocusSetup(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = {
    command: adbShellOnce, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now, token: approvalToken,
    // No TTL: an ambiguous consent tap must never be repeated by a retry/restart.
    claim: async (key, value) => (await redis().set(key, value, 'NX')) === 'OK',
    ...overrides,
  };
  return async (c: SurfaceActionContext): Promise<Record<string, unknown>> => {
    const a = FOCUS_SETUP_APPROVAL;
    if (deps.token() !== a.token || c.p.id !== a.pinId || c.p.scanId !== a.scanId || c.p.scan.targetType !== 'mobile_apple' || c.d.imageId !== a.phone)
      throw new Error('APPLE_FOCUS_SCOPE this setup has no approval for this point and phone');
    if (deps.now() >= a.expiresAt) throw new Error('APPLE_FOCUS_APPROVAL_EXPIRED');
    if (!/^[a-f0-9]{12}_\d+_\d+$/.test(c.tag)) throw new Error('APPLE_FOCUS_RUN_ID_INVALID');
    const startUrl = appleStartUrl(c.p.lat, c.p.lng, c.p.scan.keyword);
    if (c.vars.start_url !== startUrl) throw new Error('APPLE_FOCUS_URL_INVALID the prepared URL does not match this point');
    const folder = '/data/local/tmp/rt/' + c.tag;
    const receipt: Record<string, unknown> = { approval: a.token, phone: a.phone, pinId: a.pinId, browserPackage: PACKAGE, version: a.version, state: 'inspecting' };
    const check = async () => {
      await c.checkpoint();
      if (deps.now() >= a.expiresAt) throw new Error('APPLE_FOCUS_APPROVAL_EXPIRED');
      if (deps.now() >= c.deadlineAt - 1000) throw new Error('APPLE_FOCUS_TIME_CAP');
    };
    const command = async (text: string) => {
      await check();
      const out = await deps.command(c.d, text, c.deadlineAt, check);
      await check();
      return out;
    };
    const pause = async (ms: number) => { await check(); await deps.sleep(ms); await check(); };
    const save = () => command(`printf %s ${quote(JSON.stringify(receipt))} > ${quote(folder + '/focus-setup.json')}`);
    const dump = async (name: string) => {
      const path = folder + '/focus-' + name + '.xml';
      const xml = await command(`uiautomator dump ${quote(path)} >/dev/null && cat ${quote(path)}`);
      return { xml, path, screen: focusSetupScreen(xml) };
    };
    const skipDefaultPrompt = async (current: Awaited<ReturnType<typeof dump>>) => {
      const box = current.screen.skipBounds;
      if (current.screen.kind !== 'default_prompt' || !box) throw new Error('APPLE_FOCUS_DEFAULT_SKIP_UNAVAILABLE');
      await command(`cp ${quote(current.path)} ${quote(folder + '/focus-default-before.xml')}`);
      Object.assign(receipt, {
        state: 'skipping_default_prompt', optionalAction: 'skip_default_browser', skipBeforeSha256: digest(current.xml),
        skipBounds: box, skipRequestedAt: new Date(deps.now()).toISOString(), skipCommandReturned: false,
      });
      await save();
      // This is the observed optional Skip control, never the default-browser action.
      await command(`input tap ${Math.floor((box.left + box.right) / 2)} ${Math.floor((box.top + box.bottom) / 2)}`);
      receipt.skipCommandReturned = true;
      await pause(800);
      const after = await dump('default-after');
      const atRequestedUrl = focusShowsExactAppleUrl(after.xml, startUrl);
      const ready = after.screen.kind === 'ready' || atRequestedUrl;
      Object.assign(receipt, {
        skipAfterSha256: digest(after.xml), state: ready ? 'default_prompt_skipped' : 'needs_review',
        observedAfterSkip: atRequestedUrl ? 'requested_url' : after.screen.kind,
      });
      if (ready) receipt.verifiedAt = new Date(deps.now()).toISOString();
      if (atRequestedUrl) receipt.observedUrl = startUrl;
      await save();
      if (!ready) throw new Error('APPLE_FOCUS_POST_SKIP_REVIEW ' + after.screen.labels.join(' | ').slice(0, 160));
    };
    try {
      const version = await command("dumpsys package org.mozilla.focus | sed -n 's/^[[:space:]]*versionName=//p'");
      const versions = version.trim().split(/\r?\n/).map((s) => s.trim());
      if (versions.length !== 1 || versions[0] !== a.version) throw new Error('APPLE_FOCUS_VERSION the installed Focus version is not the approved 161.0.1');
      if ((await command(`test -s ${quote(folder + '/meta.txt')} && echo recorder_ready`)).trim() !== 'recorder_ready')
        throw new Error('APPLE_FOCUS_RECORDER_MISSING');
      await save();
      await command(`touch ${quote('/sdcard/stakeout/' + c.tag + '.rec')}`);
      const recorderUntil = Math.min(deps.now() + 5000, c.deadlineAt - 1000);
      let recording = false;
      do {
        recording = /^rec_start=\d+$/m.test(await command(`cat ${quote(folder + '/meta.txt')}`));
        if (recording) break;
        await pause(300);
      } while (deps.now() < recorderUntil);
      if (!recording) throw new Error('APPLE_FOCUS_RECORDER_NOT_STARTED');
      let opened: string;
      receipt.launchMode = 'native_launcher';
      try {
        // Resume the observed native MainActivity without an unnecessary restart.
        // External VIEW intents can bypass the welcome screen used by remote RPA.
        opened = await command('am start -W -n org.mozilla.focus/.activity.MainActivity -a android.intent.action.MAIN -c android.intent.category.LAUNCHER');
      } catch (e) {
        receipt.launchOutput = String(e instanceof Error ? e.message : e).replace(/\s+/g, ' ').slice(0, 600);
        throw e;
      }
      receipt.launchOutput = opened.replace(/\s+/g, ' ').trim().slice(0, 600);
      await save();
      if (/\bError:|unable to resolve|does not exist/i.test(opened)) throw new Error('APPLE_FOCUS_OPEN_FAILED');
      await pause(800);
      let current = await dump('initial');
      if (current.screen.kind === 'terms') {
        await command('input keyevent KEYCODE_BACK');
        await pause(600);
        current = await dump('returned');
      }
      const alreadyAtRequestedUrl = focusShowsExactAppleUrl(current.xml, startUrl);
      if (current.screen.kind === 'ready' || alreadyAtRequestedUrl) {
        Object.assign(receipt, { state: alreadyAtRequestedUrl ? 'already_at_requested_url' : 'already_ready', verifiedAt: new Date(deps.now()).toISOString(), screenSha256: digest(current.xml) });
        if (alreadyAtRequestedUrl) receipt.observedUrl = startUrl;
        await save();
        return receipt;
      }
      if (current.screen.kind === 'default_prompt') {
        await skipDefaultPrompt(current);
        return receipt;
      }
      if (current.screen.kind !== 'welcome' || !current.screen.continueBounds)
        throw new Error('APPLE_FOCUS_UNEXPECTED_SCREEN ' + current.screen.labels.join(' | ').slice(0, 160));
      // Persist the exact matched screen as evidence immediately before the claim.
      await command(`cp ${quote(current.path)} ${quote(folder + '/focus-before.xml')}`);
      const box = current.screen.continueBounds;
      Object.assign(receipt, { state: 'claimed', screenSha256: digest(current.xml), continueBounds: box, claimedAt: new Date(deps.now()).toISOString() });
      await check();
      if (!(await deps.claim('stakeout:focus-terms:' + a.token, JSON.stringify(receipt))))
        throw new Error('APPLE_FOCUS_APPROVAL_USED the one consent action was already claimed; inspect its evidence');
      await check();
      Object.assign(receipt, { consentAction: 'accept_firefox_first_run_terms', tapRequestedAt: new Date(deps.now()).toISOString(), tapCommandReturned: false });
      await save();
      await command(`input tap ${Math.floor((box.left + box.right) / 2)} ${Math.floor((box.top + box.bottom) / 2)}`);
      receipt.tapCommandReturned = true;
      await pause(800);
      const after = await dump('after');
      if (after.screen.kind === 'default_prompt') {
        Object.assign(receipt, { afterSha256: digest(after.xml), observedAfter: 'default_prompt' });
        await save();
        await skipDefaultPrompt(after);
        receipt.state = 'accepted';
        await save();
        return receipt;
      }
      const afterAtRequestedUrl = focusShowsExactAppleUrl(after.xml, startUrl);
      const afterReady = after.screen.kind === 'ready' || afterAtRequestedUrl;
      Object.assign(receipt, { afterSha256: digest(after.xml), state: afterReady ? 'accepted' : 'needs_review', observedAfter: afterAtRequestedUrl ? 'requested_url' : after.screen.kind });
      if (afterAtRequestedUrl) receipt.observedUrl = startUrl;
      await save();
      if (!afterReady) throw new Error('APPLE_FOCUS_POST_ACCEPT_REVIEW ' + after.screen.labels.join(' | ').slice(0, 160));
      return receipt;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!/^(?:DEVICE_LEASE|CANCELLED)/.test(message)) {
        Object.assign(receipt, { state: 'failed', reason: message.split(/[ :]/)[0], at: new Date(deps.now()).toISOString() });
        await save().catch(() => {});
      }
      if (/^(?:APPLE_FOCUS_|DEVICE_LEASE|CANCELLED|POINT_TIME_CAP)/.test(message)) throw e;
      throw new Error('APPLE_FOCUS_SETUP_FAILED ' + message.slice(0, 160));
    }
  };
}

export const completeApprovedFocusSetup = createApprovedFocusSetup();
