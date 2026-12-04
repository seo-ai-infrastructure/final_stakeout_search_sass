/**
 * Apple Maps on a phone: its own runner. An Apple search never goes through the Google search
 * (measureMobile); it shares only the phone, the proxy, the recording and the evidence
 * (capturePoint). Everything Apple needs is here: the address the map opens on, the browser it
 * needs on the phone, its reader, and what its failures mean for the phone.
 */
import { appleStartUrl } from '@stakeout/core/appleMaps';
import { businessKey } from '@stakeout/core/locations';
import type { LeasedDevice } from './duoplus';
import { shell } from './deviceShell';
import { parseAppleMaps } from './appleParser';
import { screenDigest } from './xmlParser';
import { capturePoint, type Pin, type RunContext, type SurfaceRunner } from './mobile';

export const isAppleScan = (targetType: string) => targetType === 'mobile_apple';

const APPLE: SurfaceRunner = {
  surface: 'apple',
  rankSource: 'apple_maps_list',
  async prepare({ p, d, rpaMode, templateVars }) {
    // Apple Maps searches the part of the map on screen, not the phone's GPS: the template opens one
    // address holding this point's coordinates and the keyword (its start_url). A template without
    // that variable would search wherever the proxy's address happens to be, which is not a
    // measurement at this point: it is not run.
    const url = appleStartUrl(p.lat, p.lng, p.scan.keyword);
    if (rpaMode && !templateVars.includes('start_url'))
      throw new Error('RPA_TEMPLATE_NO_START_URL the Apple Maps template has no start_url variable, so it cannot open the map on a grid point');
    // Apple Maps runs in Firefox Focus: a phone without it cannot do the search (the point goes to another phone).
    if (!(await shell(d, 'pm path org.mozilla.focus 2>/dev/null | head -n 1').catch(() => 'unknown')).trim())
      throw new Error('PHONE_APP_MISSING Firefox Focus (org.mozilla.focus) is not installed on phone ' + d.imageId);
    return { vars: { start_url: url }, proof: { appleCenter: `${p.lat.toFixed(6)},${p.lng.toFixed(6)}` } };
  },
  // While this kind of scan is new, every run also logs what its snapshots said (the first, and the
  // one with the most on it), read or not, so the reader can be fitted to what the phones really show.
  read(dumps, scan, tag) {
    const fullest = dumps.reduce((a, x) => (x.length > a.length ? x : a), '');
    console.log('[apple]', tag, 'first:', screenDigest(dumps[0] ?? '', 500));
    console.log('[apple]', tag, 'fullest:', screenDigest(fullest, 3200, false));
    // Apple's name for a business can differ a little from Google's (LLC, "&" and "and").
    const r = parseAppleMaps(dumps, scan.targetBusiness, (x, y) => businessKey(x) === businessKey(y), scan.keyword);
    console.log('[apple]', tag, 'read', r.orderedBusinesses.length, 'business(es):', r.orderedBusinesses.slice(0, 8).join(' | '), '· rank', r.targetRank ?? 'none');
    return r;
  },
};

/** One Apple Maps search on a phone. */
export const measureApple = (p: Pin, d: LeasedDevice, run: RunContext) => capturePoint(p, d, run, APPLE);

/**
 * Apple Maps is a new kind of scan: while its template and reader are being fitted, a page it
 * could not use is not held against the phone (a phone is paused for failing Google searches).
 */
export const appleStillFitting = (targetType: string, failureCode: string) =>
  isAppleScan(targetType) && /^(RPA_|UNRECOGNIZED_RESULT_LAYOUT|NO_RESULT_DUMPS|PHONE_APP_MISSING)/.test(failureCode);
