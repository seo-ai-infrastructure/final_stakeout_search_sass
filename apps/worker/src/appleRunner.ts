/**
 * Apple Maps on a phone: its own runner. An Apple search never goes through the Google search
 * (measureMobile); it shares only the phone, the proxy, the recording and the evidence
 * (capturePoint). Everything Apple needs is here: the address the map opens on, the browser it
 * needs on the phone, its reader, and what its failures mean for the phone.
 */
import { appleStartUrl } from '@stakeout/core/appleMaps';
import { businessKey } from '@stakeout/core/locations';
import { db } from '@stakeout/db';
import type { LeasedDevice } from './duoplus';
import { ensureAppleBrowser } from './appleBrowser';
import { parseAppleMaps } from './appleParser';
import { screenDigest } from './xmlParser';
import { capturePoint, type Pin, type RunContext, type SurfaceRunner } from './mobile';
import { appleCaptureMode, assertAppleCaptureReady } from './appleReadiness';
import { APPLE_CHROME_RUNNER, captureAppleInChrome } from './appleChromeCapture';
import { APPLE_FOCUS_RUNNER, captureAppleInFocus } from './appleFocusCapture';
import { completeApprovedFocusSetup, focusSetupRequested } from './appleFocusSetup';
import { validatedAppleFocusDumps } from './appleOrigin';

export const isAppleScan = (targetType: string) => targetType === 'mobile_apple';

const APPLE: SurfaceRunner = {
  surface: 'apple',
  rankSource: 'apple_maps_list',
  async prepare({ p, d, rpaMode, templateVars, capAt }) {
    const mode = appleCaptureMode();
    assertAppleCaptureReady(rpaMode, templateVars, mode);
    // Apple Maps searches the part of the map on screen, not the phone's GPS: the template opens one
    // address holding this point's coordinates and the keyword (its start_url). A template without
    // that variable would search wherever the proxy's address happens to be, which is not a
    // measurement at this point: it is not run.
    const url = appleStartUrl(p.lat, p.lng, p.scan.keyword);
    // Under this point's existing phone lease, provision the pinned official browser if absent.
    if (mode === 'rpa' || mode === 'adb_focus') await ensureAppleBrowser(d, capAt);
    return { vars: { start_url: url }, proof: { appleCenter: `${p.lat.toFixed(6)},${p.lng.toFixed(6)}` } };
  },
  // While this kind of scan is new, every run also logs what its snapshots said (the first, and the
  // one with the most on it), read or not, so the reader can be fitted to what the phones really show.
  read(dumps, scan, tag) {
    // A completed capture is not proof of an Apple page. Native Firefox origin
    // evidence must precede every snapshot allowed to contribute businesses.
    const mode = appleCaptureMode();
    const source = mode === 'rpa' || mode === 'adb_focus' ? validatedAppleFocusDumps(dumps)
      : { dumps, originalIndices: dumps.map((_, i) => i) };
    const fullest = dumps.reduce((a, x) => (x.length > a.length ? x : a), '');
    console.log('[apple]', tag, 'first:', screenDigest(dumps[0] ?? '', 500));
    console.log('[apple]', tag, 'fullest:', screenDigest(fullest, 3200, false));
    // Apple's name for a business can differ a little from Google's (LLC, "&" and "and").
    const parsed = parseAppleMaps(source.dumps, scan.targetBusiness, (x, y) => businessKey(x) === businessKey(y), scan.keyword);
    // The parser assigns its match inside a forEach callback; retain its runtime
    // number-or-null contract before remapping into the original capture batch.
    const r = { ...parsed, matchedDumpIndex: parsed.matchedDumpIndex as number | null };
    if (r.matchedDumpIndex !== null) r.matchedDumpIndex = source.originalIndices[r.matchedDumpIndex];
    console.log('[apple]', tag, 'read', r.orderedBusinesses.length, 'business(es):', r.orderedBusinesses.slice(0, 8).join(' | '), '· rank', r.targetRank ?? 'none');
    return r;
  },
};

/** One Apple Maps search on a phone. */
export const measureApple = (p: Pin, d: LeasedDevice, run: RunContext) => capturePoint(p, d, run,
  appleCaptureMode() === 'adb_chrome' ? { ...APPLE, execute: { provenance: APPLE_CHROME_RUNNER, run: captureAppleInChrome } }
    : appleCaptureMode() === 'adb_focus' ? { ...APPLE, execute: { provenance: APPLE_FOCUS_RUNNER, run: captureAppleInFocus } }
    : focusSetupRequested(p) ? { ...APPLE, beforeRemote: async (c) => {
      await c.checkpoint();
      const owner = await db.user.findUnique({ where: { id: p.scan.userId }, select: { role: true } });
      if (owner?.role !== 'ADMIN') throw new Error('APPLE_FOCUS_FORBIDDEN the approved test owner is no longer an admin');
      return completeApprovedFocusSetup(c);
    } } : APPLE);

/**
 * Apple Maps is a new kind of scan: while its template and reader are being fitted, a page it
 * could not use is not held against the phone (a phone is paused for failing Google searches).
 */
export const appleStillFitting = (targetType: string, failureCode: string) =>
  isAppleScan(targetType) && /^(APPLE_CHROME_|APPLE_CAPTURE_|APPLE_FOCUS_|RPA_|UNRECOGNIZED_RESULT_LAYOUT|NO_RESULT_DUMPS|PHONE_APP_(MISSING|SETUP_FAILED))/.test(failureCode);
