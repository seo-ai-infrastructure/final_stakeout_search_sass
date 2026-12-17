import { mobileRefreshKey, nextMobileRefreshHistory, parseMobileRefreshHistory, preferHealthyMobilePhones, MOBILE_REFRESH_HISTORY_MS } from '@stakeout/core/mobilePhoneRecovery';
import { phoneUsable, phoneInScope, expiresWithin, adbWhitelist, readPhoneStatus, ADB_RESTART, adbFleetWide, refusedAddresses, stuckOnAdb, easternDayHour, nightlyRestartDue } from '@stakeout/core/fleetHealth';
import { nudgeAlerts, pushAlert } from '@stakeout/core/alerts';
import { randomUUID, createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import { redis, duoplusPost } from '@stakeout/core/redis';
import { leasableDeviceWhere } from '@stakeout/core/hardware';
import { setAdbPassword } from './deviceShell';
import { autoResumeDecision, autoResumeKey, fleetWideFailure, isDeviceAttributable, nextOutcomes, pauseReason, probationKey, probationReason } from '@stakeout/core/fleetHealth';
import { RUN_PIN_SH_V2 } from '@stakeout/core/runner';
import { push, shell } from './deviceShell';
import { idleGroupProxyIds } from './idleProxy';
export { duoplusPost } from '@stakeout/core/redis';

let lastAutoSyncAt = 0;
const PAGE_SIZE = 100;

/**
 * Refreshes connectivity for the fleet from DuoPlus. It never assigns hardware,
 * never marks a phone bootstrapped and never invents proxy IDs: hardware comes
 * only from the admin bootstrap (Android getprop), and proxies only from DuoPlus.
 * Phones missing from a complete listing are marked offline (admin's isEnabled is untouched).
 */
/** Auto power-on only when the fleet is limited to your own phones (DUOPLUS_PHONE_IDS), never account-wide. */
/** The fleet is one DuoPlus group (DUOPLUS_GROUP_ID): its phones that are on and ready are used. */
const fleetGroup = () => (process.env.DUOPLUS_GROUP_ID ?? '').trim();
let groupDescribed = false;
async function describeGroup() {
  const id = fleetGroup();
  if (groupDescribed || !id) return;
  groupDescribed = true;
  const res = await duoplusPost('/api/v1/cloudPhone/groupList', { page: 1, pagesize: 100 }).catch(() => null);
  const list: any[] = res?.data?.list ?? [];
  const g = list.find((x) => String(x?.id) === id);
  console.log('[duoplus] fleet = DuoPlus group', id, g ? '"' + String(g.name ?? '') + '"' : '(not in groupList: check DUOPLUS_GROUP_ID)');
}
/** Auto power-on only for a chosen set (a group or DUOPLUS_PHONE_IDS), never account-wide. */
// With power saving on, power.ts alone decides when phones start: the fleet check must not switch
// a phone back on that was switched off on purpose.
let powerManaged = false;
export const setPowerManaged = (on: boolean) => void (powerManaged = on);
export const fleetGroupId = () => fleetGroup();
const powerOnAllowed = () =>
  !powerManaged && process.env.DUOPLUS_AUTO_POWER_ON !== 'false' && (Boolean(fleetGroup()) || Boolean((process.env.DUOPLUS_PHONE_IDS ?? '').trim()));
const lastPowerOn = new Map<string, number>();
// Phones on and ready at the last complete fleet check (null until there has been one). The
// worker runs one point at a time per ready phone.
let readyPhones: number | null = null;
export const readyPhoneCount = () => readyPhones;

export async function syncDuoPlusDevicePool() {
  if (!process.env.DUOPLUS_API_KEY) return;
  await describeGroup().catch(() => {});
  await ensureAdbWhitelist().catch((e) => console.warn('[duoplus] ADB whitelist not updated:', e instanceof Error ? e.message : e));
  try {
    // Only phones that are powered on, ADB-ready and not about to expire are used.
    // Anything else (off, expired, renewal overdue, booting, configuring) is ignored,
    // and a phone registered earlier that is no longer usable is marked offline below.
    const online: any[] = [];
    const skipped: Record<string, number> = {};
    const needAdb: string[] = [];
    const needPower: string[] = [];
    const scopedSkips: string[] = [];
    // Phones DuoPlus reports as "powering on" or "configuring": it shows that for a few seconds
    // every time a point changes the phone's proxy or GPS. They are busy, not gone.
    const settling: string[] = [];
    const autoSetup = process.env.DUOPLUS_AUTO_PROVISION !== 'false';
    let listed = 0;
    let complete = false;
    for (let page = 1; page <= 20; page++) {
      // Every phone on the account, so the summary can say why each unusable one is skipped.
      const group = fleetGroup();
      const res = await duoplusPost('/api/v1/cloudPhone/list', { page, pagesize: PAGE_SIZE, ...(group ? { group_id: group } : {}) });
      const list: any[] = res?.data?.list ?? [];
      listed += list.length;
      for (const i of list) {
        if (!i?.id) continue;
        if (!phoneInScope(String(i.id))) {
          skipped['not in DUOPLUS_PHONE_IDS'] = (skipped['not in DUOPLUS_PHONE_IDS'] ?? 0) + 1;
          continue;
        }
        // Double-check group membership in case the filter is ignored.
        const grp = fleetGroup();
        if (grp && Array.isArray(i.group) && i.group.length && !i.group.some((g: any) => String(g?.id) === grp)) {
          skipped['not in group ' + grp] = (skipped['not in group ' + grp] ?? 0) + 1;
          continue;
        }
        // On and not about to expire, but ADB is off: switch it on (picked up next sync).
        if (Number(i.status) === 1 && String(i.adb_status ?? '1') !== '1' && !expiresWithin(i.expired_at, 30)) needAdb.push(String(i.id));
        if (i.adb) setAdbPassword(String(i.adb), i.adb_password ? String(i.adb_password) : null);
        const u = phoneUsable(i);
        if (u.ok) online.push(i);
        else {
          skipped[u.why] = (skipped[u.why] ?? 0) + 1;
          if (Number(i.status) === 10 || Number(i.status) === 11) settling.push(String(i.id));
          // Your own phones are named, with DuoPlus's raw fields, so a dashboard/API mismatch shows.
          scopedSkips.push(String(i.id) + ' ' + u.why + ' [status=' + String(i.status) + (i.link_status !== undefined ? ' link=' + String(i.link_status) : '') + ']');
          // One of your listed phones is off: power it on (subscription phones only: never billed per minute).
          if (powerOnAllowed() && Number(i.status) === 2 && i.expired_at && !expiresWithin(i.expired_at, 60)) needPower.push(String(i.id));
          // A phone that is on but can't be used says so by name, so it can be fixed.
          if (Number(i.status) === 1) console.warn('[duoplus] phone', String(i.id), (i.name ? '(' + i.name + ') ' : '') + 'is on but not usable:', u.why);
        }
      }
      if (list.length < PAGE_SIZE) {
        complete = true;
        break;
      }
    }
    const now = new Date();
    if (autoSetup && needAdb.length) {
      const r = await duoplusPost('/api/v1/cloudPhone/openAdb', { image_ids: needAdb }).catch((e) => ({ error: String(e) }));
      console.log('[duoplus] switched ADB on for', needAdb.join(', '), '·', JSON.stringify((r as any)?.data ?? r).slice(0, 200));
    }
    if (needPower.length) {
      const due = needPower.filter((id) => Date.now() - (lastPowerOn.get(id) ?? 0) > 10 * 60000);
      if (due.length) {
        due.forEach((id) => lastPowerOn.set(id, Date.now()));
        const r = await duoplusPost('/api/v1/cloudPhone/powerOn', { image_ids: due }).catch((e) => ({ error: String(e) }));
        console.log('[duoplus] powering on', due.join(', '), '(DuoPlus reports powered off) ·', JSON.stringify((r as any)?.data ?? r).slice(0, 200));
      }
    }
    const summary = Object.entries(skipped).map(([why, n]) => n + ' ' + why).join(', ');
    console.log(
      `[duoplus] fleet sync${fleetGroup() ? ' (group ' + fleetGroup() + ')' : ''}: ${listed} listed, ${online.length} usable` +
        (online.length ? ' (' + online.map((i) => String(i.id)).join(', ') + ')' : '') +
        (summary ? ` · skipped: ${summary}` : '') +
        (scopedSkips.length ? ' · yours not usable: ' + scopedSkips.join('; ') : ''),
    );
    const known = await db.devicePool.findMany({ select: { imageId: true, proxyId: true } });
    const knownIds = new Set(known.map((d) => d.imageId));
    const usedProxies = new Set(known.map((d) => d.proxyId));
    const onlineIds = online.map((i) => String(i.id));
    // Only a complete listing counts: a partial one would look like phones had gone.
    if (complete) readyPhones = online.length + settling.length;

    if (complete)
      await db.devicePool.updateMany({
        // A phone that is only applying settings keeps its place: taking it out of service for a
        // minute each time left one phone idle through most of a scan.
        where: { imageId: { notIn: [...onlineIds, ...settling] }, offlineAt: null },
        data: { offlineAt: now },
      });

    for (const item of online) {
      const imageId = String(item.id);
      if (knownIds.has(imageId)) {
        await db.devicePool.update({
          where: { imageId },
          data: { adbAddr: String(item.adb), offlineAt: null },
        });
        continue;
      }
      // New phone: register it only with its real DuoPlus proxy binding, and
      // leave it un-bootstrapped so it cannot be leased until an admin bootstraps it.
      let proxyId = item.proxy_id ? String(item.proxy_id) : '';
      // A phone found on one of the idle proxies must never take it as its own search record
      // (the worker rewrites that record for every point).
      if (proxyId && (await idleGroupProxyIds().catch(() => [] as string[])).includes(proxyId)) proxyId = '';
      if (!proxyId || usedProxies.has(proxyId)) {
        // Give the phone its own DuoPlus proxy record instead of waiting for someone to bind one.
        const created = autoSetup ? await createOwnProxy(imageId, usedProxies) : null;
        if (!created) {
          console.warn(
            '[duoplus] skipped new phone without a unique proxy binding',
            imageId,
            autoSetup ? '(it gets its own once the first scan has created a proxy list)' : '',
          );
          continue;
        }
        proxyId = created;
      }
      usedProxies.add(proxyId);
      // One phone that cannot be registered must not stop the others, or the setup step below.
      await db.devicePool
        .create({ data: { imageId, proxyId, adbAddr: String(item.adb), cooldownUntil: new Date(0) } })
        .catch((e) => console.warn('[duoplus] could not register', imageId, '-', (e instanceof Error ? e.message : String(e)).trim().split('\n').pop()));
    }
    await autoBootstrap();
  } catch (err) {
    console.error('[duoplus] Fleet sync failed:', err instanceof Error ? err.message : String(err));
  }
}

const RT_DIR = '/data/local/tmp/rt';
const RUNNER_SHA = createHash('sha256').update(RUN_PIN_SH_V2).digest('hex');

/**
 * Prepares a phone and records its real hardware: turns off animations, skips
 * Chrome's first-run screens, installs the capture script, then reads the Android
 * model so the phone can be leased for matching hardware profiles.
 */
async function bootstrapDevice(d: { imageId: string; adbAddr: string | null }) {
  await shell(
    d,
    [
      `mkdir -p ${RT_DIR}`,
      'settings put global window_animation_scale 0',
      'settings put global transition_animation_scale 0',
      'settings put global animator_duration_scale 0',
      "echo 'chrome --disable-fre --no-first-run' > /data/local/tmp/chrome-command-line",
    ].join('; '),
  );
  await push(d, `${RT_DIR}/run_pin.sh`, RUN_PIN_SH_V2);
  await shell(d, `echo ${RUNNER_SHA} > ${RT_DIR}/run_pin.sha`);
  const props = (await shell(d, 'getprop ro.product.brand; getprop ro.product.model'))
    .trim()
    .split(/\r?\n/)
    .map((v) => v.trim());
  const [brand, model] = props.slice(-2);
  if (!model) throw new Error('BOOTSTRAP_NO_MODEL');
  // Apps can read the SIM's country and carrier. A phone whose emulated SIM says another
  // country gets a matched US carrier instead (no phone number: DuoPlus warns custom
  // numbers carry risk). Phones with no SIM are left alone. DUOPLUS_US_SIM=false to skip.
  if (process.env.DUOPLUS_US_SIM !== 'false') {
    const simCountry = (await shell(d, 'getprop gsm.sim.operator.iso-country').catch(() => '')).trim().toLowerCase();
    if (simCountry && !simCountry.split(',').every((c) => c.trim() === 'us' || c.trim() === '')) {
      await updatePhone({
        image_id: d.imageId,
        sim: { status: 1, country: 'US', operator: 'T-Mobile USA', mcc: '310', mnc: '260' },
      }).then(
        () => console.log('[duoplus] phone', d.imageId, 'had a', simCountry.toUpperCase(), 'SIM; set to a US carrier'),
        (e) => console.warn('[duoplus] could not set a US SIM on', d.imageId, e instanceof Error ? e.message : e),
      );
    }
  }
  await db.devicePool.update({
    where: { imageId: d.imageId },
    data: { hardwareBrand: brand || null, hardwareModel: model, bootstrappedAt: new Date() },
  });
  return { brand, model };
}

/** "Rent a phone" is the whole job: new online phones are bootstrapped automatically. */
async function autoBootstrap() {
  if (process.env.AUTO_BOOTSTRAP === 'false') return;
  const pending = await db.devicePool.findMany({
    where: { offlineAt: null, isEnabled: true, OR: [{ bootstrappedAt: null }, { hardwareModel: null }] },
    take: 10,
  });
  for (const d of pending) {
    try {
      const hw = await bootstrapDevice(d);
      console.log('[duoplus] auto-bootstrapped', d.imageId, hw.brand, hw.model);
    } catch (e) {
      console.warn('[duoplus] auto-bootstrap failed', d.imageId, e instanceof Error ? e.message : e);
    }
  }
}

/**
 * Phone settings changes (proxy binding, GPS, locale) collected for a short window
 * and sent as ONE cloudPhone/update call, so pins starting together share a
 * rate-limited request. A failed batch is retried phone by phone.
 */
type PhoneUpdate = { image_id: string } & Record<string, unknown>;
let pendingUpdates: { item: PhoneUpdate; resolve: () => void; reject: (e: unknown) => void }[] = [];
let flushTimer: NodeJS.Timeout | null = null;

/**
 * GPS waves: pins still setting up their phone (proxy, GPS) are counted, and a batch is sent as
 * soon as every one of them has queued its update, or after the window at the latest. One phone
 * flushes at once; three phones starting together share one request. A point stops counting once
 * its proxy is ready (it will not queue another update), so a point that is already searching
 * never holds the others' updates back for the whole window.
 */
let activeCaptures = 0;
export const captureStarted = () => void activeCaptures++;
export const captureEnded = () => void (activeCaptures = Math.max(0, activeCaptures - 1));

export function updatePhone(item: PhoneUpdate) {
  return new Promise<void>((resolve, reject) => {
    pendingUpdates.push({ item, resolve, reject });
    if (pendingUpdates.length >= Math.max(1, activeCaptures)) {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(flushUpdates, 0);
    } else {
      flushTimer ??= setTimeout(flushUpdates, Number(process.env.DUOPLUS_BATCH_WINDOW_MS ?? 2500));
    }
  });
}

/** Phone IDs DuoPlus reports as failed in an otherwise successful batch response. */
function failedIds(res: any): string[] {
  const f = res?.data?.fail;
  return Array.isArray(f) ? f.map((x: any) => String(x?.id ?? x?.image_id ?? x)) : [];
}

async function updateOne(b: { item: PhoneUpdate }) {
  const res = await duoplusPost('/api/v1/cloudPhone/update', { images: [b.item] });
  if (failedIds(res).includes(b.item.image_id))
    throw new Error('DUOPLUS_UPDATE_FAILED ' + JSON.stringify(res?.data?.fail_reason ?? '').slice(0, 120));
}

async function flushUpdates() {
  flushTimer = null;
  // DuoPlus accepts at most 20 phones per cloudPhone/update call.
  const batch = pendingUpdates.splice(0, 20);
  if (pendingUpdates.length) flushTimer = setTimeout(flushUpdates, 0);
  if (!batch.length) return;
  try {
    const res = await duoplusPost('/api/v1/cloudPhone/update', { images: batch.map((b) => b.item) });
    // A 200 response can still list phones whose GPS/proxy/locale were not applied:
    // retry those one by one, and fail a point rather than let it search from the wrong place.
    const failed = new Set(failedIds(res));
    for (const b of batch) {
      if (!failed.has(b.item.image_id)) {
        b.resolve();
        continue;
      }
      try {
        await updateOne(b);
        b.resolve();
      } catch (err) {
        b.reject(err);
      }
    }
  } catch (e) {
    if (batch.length === 1) return batch[0].reject(e);
    for (const b of batch) {
      try {
        await updateOne(b);
        b.resolve();
      } catch (err) {
        b.reject(err);
      }
    }
  }
}

/**
 * Records one pin attempt against the phone that ran it, and auto-pauses a phone
 * whose recent failure rate crosses the threshold. Failures that are not the
 * phone's fault (proxy, location, capacity) are not counted, nor is a failure that
 * several other phones had in the last few minutes (FLEET_WIDE_FAIL_PHONES, default 3, within
 * FLEET_WIDE_FAIL_MINUTES, default 15): that is Google or the template, not this phone.
 * A phone resumed automatically is on probation: two failures in its first ten pins pause it again.
 */
const FLEET_WINDOW_MS = Number(process.env.FLEET_WIDE_FAIL_MINUTES ?? 15) * 60000;
const fleetWideLogged = new Map<string, number>();

/** Other phones that failed the same way within the window (each phone counted once). */
async function othersWithSameFailure(imageId: string, kind: string) {
  const key = 'stakeout:failkind:' + kind.replace(/[^\w-]+/g, '_').slice(0, 80);
  const now = Date.now();
  const res = await redis()
    .multi()
    .zadd(key, now, imageId)
    .zremrangebyscore(key, 0, now - FLEET_WINDOW_MS)
    .pexpire(key, FLEET_WINDOW_MS * 2)
    .zrange(key, 0, -1)
    .exec();
  const members = (res?.[3]?.[1] as string[] | undefined) ?? [];
  return members.filter((m) => m !== imageId).length;
}

export async function recordDeviceOutcome(imageId: string, errorCode: string | null, kind: string | null = errorCode) {
  const ok = errorCode === null;
  if (!ok && !isDeviceAttributable(errorCode)) return;
  const others = !ok && kind ? await othersWithSameFailure(imageId, kind).catch(() => 0) : 0;
  const notHeld = !ok && fleetWideFailure(others);
  const d = await db.devicePool.findUnique({
    where: { imageId },
    select: { recentOutcomes: true, autoPausedAt: true },
  });
  if (!d) return;
  const outcomes = notHeld ? d.recentOutcomes : nextOutcomes(d.recentOutcomes, ok);
  const onProbation = !d.autoPausedAt && (await redis().exists(probationKey(imageId)).catch(() => 0)) === 1;
  const reason = d.autoPausedAt || notHeld ? null : (onProbation ? probationReason(outcomes) : null) ?? pauseReason(outcomes);
  if (onProbation && outcomes.length > 10) await redis().del(probationKey(imageId)).catch(() => {});
  await db.devicePool.update({
    where: { imageId },
    data: {
      recentOutcomes: outcomes,
      ...(ok
        ? { pinsSucceeded: { increment: 1 }, lastSuccessAt: new Date() }
        : { pinsFailed: { increment: 1 }, lastFailureCode: errorCode!.slice(0, 80), lastFailureAt: new Date() }),
      ...(reason ? { autoPausedAt: new Date(), autoPauseReason: reason } : {}),
    },
  });
  if (notHeld && kind && Date.now() - (fleetWideLogged.get(kind) ?? 0) > 5 * 60000) {
    fleetWideLogged.set(kind, Date.now());
    console.warn('[fleet]', kind, 'on', others + 1, 'phones in', Math.round(FLEET_WINDOW_MS / 60000), 'min: a search problem, not held against the phones');
  }
  if (reason) console.warn('[duoplus] auto-paused', imageId, reason);
}

/**
 * Auto-paused phones get another chance by themselves: after AUTO_RESUME_MINUTES (default 30) they
 * are resumed on probation, at most AUTO_RESUME_MAX_PER_DAY times (default 2) in a day; a phone that
 * keeps failing then stays paused until an admin resumes it. Either setting at 0 turns this off.
 */
export const autoResumeSettings = () => ({ minutes: Number(process.env.AUTO_RESUME_MINUTES ?? 30), max: Number(process.env.AUTO_RESUME_MAX_PER_DAY ?? 2) });
export async function autoResumePhones() {
  const { minutes, max } = autoResumeSettings();
  if (!(minutes > 0) || !(max > 0)) return;
  const paused = await db.devicePool.findMany({
    where: { isEnabled: true, autoPausedAt: { not: null } },
    select: { imageId: true, autoPausedAt: true, autoPauseReason: true },
  });
  for (const d of paused) {
    const resumesToday = Number((await redis().get(autoResumeKey(d.imageId)).catch(() => null)) ?? 0);
    const what = autoResumeDecision({ pausedAt: d.autoPausedAt!, now: Date.now(), minutes, resumesToday, max });
    if (what === 'wait') continue;
    if (what === 'hold') {
      if (!/stays paused/.test(d.autoPauseReason ?? ''))
        await db.devicePool.updateMany({
          where: { imageId: d.imageId, autoPausedAt: d.autoPausedAt },
          data: { autoPauseReason: (d.autoPauseReason ?? 'paused') + ` · stays paused until you resume it (resumed automatically ${resumesToday}× in the last day)` },
        });
      continue;
    }
    const n = await redis().incr(autoResumeKey(d.imageId));
    if (n === 1) await redis().expire(autoResumeKey(d.imageId), 86400);
    const r = await db.devicePool.updateMany({
      where: { imageId: d.imageId, autoPausedAt: d.autoPausedAt },
      data: { autoPausedAt: null, autoPauseReason: null, recentOutcomes: '' },
    });
    if (!r.count) continue;
    await redis().set(probationKey(d.imageId), '1', 'EX', 86400).catch(() => {});
    console.warn('[duoplus] auto-resumed', d.imageId, 'after', minutes, 'min, on probation (' + n + ' of ' + max + ' today) · was:', d.autoPauseReason ?? '');
  }
}

export type LeasedDevice = Awaited<ReturnType<typeof leaseCandidates>>[number] & {
  assertOwned(): Promise<void>;
  release(): Promise<void>;
};

async function leaseCandidates(phoneModel: string) {
  const devices = await db.devicePool.findMany({
    where: leasableDeviceWhere,
    orderBy: { slotIndex: 'asc' },
  });
  // Scans don't choose a phone model: any healthy phone takes the point. An admin test
  // point can target one phone ("device:<imageId>").
  if (phoneModel.startsWith('device:')) return devices.filter((d) => d.imageId === phoneModel.slice(7));
  return devices;
}

/** Whether a phone could take a point right now: in service, not resting, not held by another point. */
export async function phoneFree(phoneModel: string): Promise<boolean> {
  const now = new Date();
  const open = (await leaseCandidates(phoneModel)).filter((d) => !(d.cooldownUntil > now));
  if (!open.length) return false;
  const held = await redis().mget(open.map((d) => 'lock:duoplus:' + d.imageId)).catch(() => null);
  return !held || held.some((h) => h === null);
}

type LeaseResult =
  | { device: LeasedDevice }
  | { reason: 'BUSY' | 'NO_COMPATIBLE_DEVICE' };

/**
 * Leases a phone whose Android model matches the requested profile.
 * There is deliberately no fallback to other hardware.
 */
/** CAS preserves later results when evidence tails overlap leases. */
export async function noteMobileRefreshOutcome(imageId: string, kind: string | null, started: number) {
  const store = redis(), key = mobileRefreshKey(imageId);
  for (let retry = 0; retry < 3; retry++) {
    const raw = await store.get(key);
    const next = nextMobileRefreshHistory(parseMobileRefreshHistory(raw), kind, started, Date.now());
    if (!next) return;
    const updated = await store.eval(
      "if (redis.call('get',KEYS[1]) or '')==ARGV[1] then redis.call('psetex',KEYS[1],ARGV[2],ARGV[3]); return 1 end return 0",
      1, key, raw ?? '', MOBILE_REFRESH_HISTORY_MS, JSON.stringify(next));
    if (updated) {
      if (next.until) console.warn('[fleet] mobile Chrome refresh recovery: short phone rest after', next.streak, 'failures');
      return;
    }
  }
}

export async function acquireDeviceLease(
  pinId: string,
  phoneModel: string,
  preferredListId?: string | null,
  /** The phone this point last failed on: tried last, so a retry usually runs on another phone. */
  avoidImageId?: string | null,
  mobileRefreshRecovery = false,
): Promise<LeaseResult> {
  let candidates = await leaseCandidates(phoneModel);
  if (!candidates.length && Date.now() - lastAutoSyncAt > 60000) {
    lastAutoSyncAt = Date.now();
    await syncDuoPlusDevicePool();
    candidates = await leaseCandidates(phoneModel);
  }
  if (!candidates.length) return { reason: 'NO_COMPATIBLE_DEVICE' };

  const store = redis();
  const now = new Date();
  if (mobileRefreshRecovery) {
    const histories = await store.mget(candidates.map(d => mobileRefreshKey(d.imageId))).catch(() => null);
    if (histories) candidates = preferHealthyMobilePhones(candidates, histories, now.getTime());
  }
  // Phones already on this pin's proxy list first: no DuoPlus proxy update needed.
  if (preferredListId)
    candidates = [...candidates].sort(
      (a, b) => Number(b.proxyListId === preferredListId) - Number(a.proxyListId === preferredListId),
    );
  if (avoidImageId) candidates = [...candidates].sort((a, b) => Number(a.imageId === avoidImageId) - Number(b.imageId === avoidImageId));
  for (const d of candidates) {
    if (d.cooldownUntil > now) continue;
    const key = 'lock:duoplus:' + d.imageId,
      token = pinId + '|' + randomUUID();
    if (!(await store.set(key, token, 'PX', 180000, 'NX'))) continue;
    let healthy = true;
    const timer = setInterval(async () => {
      try {
        healthy = !!(await store.eval(
          "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('pexpire',KEYS[1],180000) end return 0",
          1,
          key,
          token,
        ));
      } catch {
        healthy = false;
      }
    }, 30000);
    const device: LeasedDevice = {
      ...d,
      assertOwned: async () => {
        if (!healthy || (await store.get(key)) !== token) throw new Error('DEVICE_LEASE_LOST');
      },
      release: async () => {
        clearInterval(timer);
        await store.eval(
          "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0",
          1,
          key,
          token,
        );
      },
    };
    return { device };
  }
  return { reason: 'BUSY' };
}


/**
 * Read the actual assigned proxy record from DuoPlus, not the local DevicePool
 * desired record or an IP database. Concurrent point setups share this list read.
 * No persistent cache: a previous lease may have returned the phone to idle.
 */
let proxyBindingBatch: { ids: Set<string>; done: Promise<Map<string, string | null>> } | null = null;
export async function readPhoneProxyBinding(imageId: string): Promise<string | null> {
  if (!proxyBindingBatch) {
    const ids = new Set<string>();
    const done = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      proxyBindingBatch = null;
      const found = new Map<string, string | null>();
      const group = fleetGroup();
      for (let page = 1; page <= 20; page++) {
        const res = await duoplusPost('/api/v1/cloudPhone/list', { page, pagesize: PAGE_SIZE, ...(group ? { group_id: group } : {}) }).catch(() => null);
        const list = res?.data?.list;
        if (!Array.isArray(list)) break;
        for (const row of list) {
          const id = String(row?.id ?? '');
          if (ids.has(id)) found.set(id, row?.proxy_id ? String(row.proxy_id) : null);
        }
        if (found.size === ids.size || list.length < PAGE_SIZE) break;
      }
      return found;
    })();
    proxyBindingBatch = { ids, done };
  }
  const batch = proxyBindingBatch;
  batch.ids.add(imageId);
  return (await batch.done).get(imageId) ?? null;
}

/**
 * Live check just before a point runs: is this phone still powered on?
 * Returns null when DuoPlus can't be asked (so a busy API never halts the fleet);
 * the ADB connection would fail on its own if the phone really were off.
 *
 * Phones asked about at the same moment share one request (cloudPhone/status takes many IDs),
 * and an answer up to `maxAgeMs` old is reused: with many phones setting up at once, one request
 * a second for the whole account must not be spent asking the same question phone by phone.
 */
const statusCache = new Map<string, { at: number; v: { on: boolean; status: string } | null }>();
let statusBatch: { ids: Set<string>; done: Promise<void> } | null = null;
export async function phonePowerStatus(imageId: string, maxAgeMs = 2500): Promise<{ on: boolean; status: string } | null> {
  const hit = statusCache.get(imageId);
  if (hit && Date.now() - hit.at <= maxAgeMs) return hit.v;
  if (!statusBatch) {
    const ids = new Set<string>();
    const done = (async () => {
      await new Promise((r) => setTimeout(r, 300)); // gather the other phones asking right now
      statusBatch = null;
      const all = [...ids];
      for (let i = 0; i < all.length; i += 50) {
        const chunk = all.slice(i, i + 50);
        const res = await duoplusPost('/api/v1/cloudPhone/status', { image_ids: chunk }).catch(() => null);
        const at = Date.now();
        for (const id of chunk) statusCache.set(id, { at, v: res ? readPhoneStatus(res, id, chunk.length) : null });
      }
    })();
    statusBatch = { ids, done };
  }
  const batch = statusBatch;
  batch.ids.add(imageId);
  await batch.done;
  return statusCache.get(imageId)?.v ?? null;
}


/**
 * Creates a DuoPlus proxy record for one phone (filled from a saved Proxy-Seller list;
 * the worker rewrites it to the right city and ISP before every point) and binds it.
 * Returns null until a scan has created at least one list.
 */
async function createOwnProxy(imageId: string, taken: Set<unknown> = new Set()): Promise<string | null> {
  const list = await db.proxyList.findFirst({ orderBy: { lastUsedAt: 'desc' } });
  if (!list) return null;
  const all = list.ports as number[];
  // Each phone starts at a different port. DuoPlus hands back the SAME record for the same
  // host and port, so two new phones given one port would share a record, which is not allowed:
  // a record another phone already has is passed over and the next port is tried.
  const start = [...imageId].reduce((n, ch) => n + ch.charCodeAt(0), 0) % Math.max(1, all.length);
  const ports = [...all.slice(start), ...all.slice(0, start)].slice(0, 8);
  let id: string | null = null;
  let lastTip = '';
  for (const p of ports) {
    // Test the credentials first (Check Proxy works on unsaved settings), so a phone is
    // never set up with a dead or foreign proxy.
    const check = await duoplusPost('/api/v1/proxy/check', {
      protocol: 'socks5',
      host: list.host,
      port: Number(p),
      user: list.login,
      password: list.password,
      ip_scan_channel: 'ip2location',
    }).catch(() => null);
    const d = check?.data;
    if (!(d?.success && /^(us|usa|united states)$/i.test(String(d.country ?? '').trim()))) {
      lastTip = String(d?.tips || (d?.country ? 'exits in ' + d.country : '') || check?.message || 'no response');
      continue;
    }
    const res = await duoplusPost('/api/v1/proxy/add', {
      proxy_list: [
        { protocol: 'socks5', host: list.host, port: Number(p), user: list.login, password: list.password, name: 'stakeout-' + imageId },
      ],
      ip_scan_channel: 'ip2location',
    }).catch(() => null);
    const got = res?.data?.success?.[0]?.id;
    if (!got) {
      lastTip = 'could not create a record: ' + JSON.stringify(res?.data?.fail ?? res?.message ?? '').slice(0, 120);
      continue;
    }
    if (taken.has(String(got))) {
      lastTip = 'port ' + p + ' already belongs to another phone';
      continue;
    }
    id = String(got);
    break;
  }
  if (!id) {
    console.warn('[duoplus] no usable port to set up', imageId, 'with:', lastTip.slice(0, 160));
    return null;
  }
  const bound = await duoplusPost('/api/v1/cloudPhone/update', {
    images: [{ image_id: imageId, proxy: { id: String(id), dns: 1 } }],
  }).catch(() => null);
  if (!bound || failedIds(bound).includes(imageId)) {
    console.warn('[duoplus] created proxy record', String(id), 'but could not bind it to', imageId);
    return null;
  }
  console.log('[duoplus] created and bound its own proxy record for', imageId);
  return String(id);
}


let whitelistedFor = '';

/** The worker's own public IPv4, as the internet (and DuoPlus) sees it. */
async function ownPublicIp(): Promise<string> {
  for (const url of ['https://api.ipify.org?format=json', 'https://ipinfo.io/json']) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const j: any = await r.json();
      if (j?.ip) return String(j.ip);
    } catch {
      // try the next lookup
    }
  }
  return '';
}

/**
 * Keeps this worker's IP on DuoPlus's ADB connection whitelist, so it can reach the
 * phones even when Railway's outbound address changes. Only calls DuoPlus when the
 * address changed (or when forced after an ADB connection failure).
 * Set DUOPLUS_ADB_WHITELIST_AUTO=false to manage the whitelist by hand instead.
 */
export async function ensureAdbWhitelist(force = false, alsoAllow: string[] = []) {
  if (process.env.DUOPLUS_ADB_WHITELIST_AUTO === 'false' || !process.env.DUOPLUS_API_KEY) return;
  const ip = await ownPublicIp();
  if (!ip) return;
  // Railway can send traffic from more than one address, so every address seen in the
  // last 30 days stays on the list (newest first, 10 at most): a new one is added, never swapped in.
  const key = 'stakeout:adb:egress', now = Date.now();
  let seen: string[] = [ip, ...alsoAllow];
  try {
    await redis().zadd(key, now, ip);
    // Addresses DuoPlus itself named as refused (Railway can send requests from more than one).
    for (const extra of alsoAllow) await redis().zadd(key, now, extra);
    await redis().zremrangebyscore(key, 0, now - 30 * 864e5);
    seen = await redis().zrevrange(key, 0, 9);
  } catch {
    // Redis unavailable: whitelist this address (plus the extras) only
  }
  const ips = adbWhitelist(ip, [...seen, ...alsoAllow, process.env.DUOPLUS_ADB_WHITELIST_EXTRA ?? ''].join(','));
  const signature = [...ips].sort().join(',');
  if (signature === whitelistedFor && !force) return;
  await duoplusPost('/api/v1/cloudPhone/setAdbIpWhitelist', { ips });
  whitelistedFor = signature;
  console.log('[duoplus] ADB whitelist set to', ips.join(', '));
}


/**
 * A phone whose ADB keeps refusing us while DuoPlus says it is on is switched off and on again,
 * which resets its ADB endpoint (rules in ADB_RESTART). `strikesNeeded` is 1 at start-up, for a
 * phone that was already stuck. DUOPLUS_AUTO_RESTART=false turns this off.
 */
export async function restartStuckPhone(imageId: string, why: string, strikesNeeded: number = ADB_RESTART.strikes): Promise<boolean> {
  if (process.env.DUOPLUS_AUTO_RESTART === 'false' || !process.env.DUOPLUS_API_KEY || !phoneInScope(imageId)) return false;
  const r = redis();
  // Many phones refused at once: the connection is at fault, and a restart would only switch phones off.
  if (strikesNeeded > 1) {
    const fleetKey = 'stakeout:adbrefused:fleet', now = Date.now();
    await r.zadd(fleetKey, now, imageId);
    await r.zremrangebyscore(fleetKey, 0, now - ADB_RESTART.fleetWindowSec * 1000);
    await r.expire(fleetKey, ADB_RESTART.fleetWindowSec * 3);
    const phones = await r.zcard(fleetKey);
    const succeeding = await db.devicePool.count({ where: { lastSuccessAt: { gte: new Date(now - ADB_RESTART.fleetWindowSec * 1000) } } });
    if (adbFleetWide(phones, succeeding)) {
      await adbFleetAlert(phones, why);
      return false;
    }
  }
  const strikeKey = 'stakeout:adbrefused:' + imageId;
  const strikes = await r.incr(strikeKey);
  if (strikes === 1) await r.expire(strikeKey, ADB_RESTART.strikeWindowSec);
  if (strikes < strikesNeeded) return false;
  // One restart at a time per phone, and not again for a while.
  if (!(await r.set('stakeout:adbrestart:' + imageId, String(Date.now()), 'EX', ADB_RESTART.gapSec, 'NX'))) return false;
  const dayKey = 'stakeout:adbrestarts:' + imageId + ':' + new Date().toISOString().slice(0, 10);
  const today = await r.incr(dayKey);
  if (today === 1) await r.expire(dayKey, 2 * 86400);
  if (today > ADB_RESTART.perDay) {
    console.warn('[duoplus] not restarting', imageId, `(${ADB_RESTART.perDay} restarts today already) after ADB refused:`, why);
    return false;
  }
  await r.del(strikeKey);
  // No new points while it boots (the point that failed still holds it, so nothing else is on it).
  await db.devicePool.update({ where: { imageId }, data: { cooldownUntil: new Date(Date.now() + ADB_RESTART.restSec * 1000) } }).catch(() => {});
  const off: any = await duoplusPost('/api/v1/cloudPhone/powerOff', { image_ids: [imageId] }).catch((e) => ({ error: String(e) }));
  console.warn('[duoplus] restarting', imageId, '(ADB refused:', why.slice(0, 120) + ') · off:', JSON.stringify(off?.data ?? off).slice(0, 160));
  // Back on after a pause (retried, and the admins told if DuoPlus keeps refusing).
  setTimeout(() => void powerBackOn(imageId), ADB_RESTART.offForMs);
  return true;
}

/**
 * Switches a phone back on, up to ADB_RESTART.powerOnTries times (30 s, then 60 s apart). A refusal
 * that names our address puts it on the ADB whitelist before the next try.
 */
async function switchOn(imageId: string): Promise<{ ok: boolean; why: string }> {
  let why = '';
  for (let attempt = 1; attempt <= ADB_RESTART.powerOnTries; attempt++) {
    const on: any = await duoplusPost('/api/v1/cloudPhone/powerOn', { image_ids: [imageId] }).catch((e) => ({ error: String(e) }));
    const text = JSON.stringify(on?.data ?? on);
    const refused = refusedAddresses(text);
    if (!on?.error && !refused.length) {
      console.log('[duoplus] restart: powering on', imageId, '·', text.slice(0, 160));
      return { ok: true, why: '' };
    }
    why = text.slice(0, 300);
    console.warn('[duoplus] restart: power-on refused for', imageId, `(try ${attempt} of ${ADB_RESTART.powerOnTries}) ·`, text.slice(0, 240));
    if (refused.length) await ensureAdbWhitelist(true, refused).catch((e) => console.warn('[duoplus] ADB whitelist not updated:', e instanceof Error ? e.message : e));
    if (attempt < ADB_RESTART.powerOnTries) await new Promise((ok) => setTimeout(ok, 30000 * attempt));
  }
  return { ok: false, why };
}

/** Switches a restarted phone back on; when DuoPlus keeps refusing, the admins are emailed (unless `alert` is false). */
async function powerBackOn(imageId: string, alert = true): Promise<boolean> {
  const { ok, why } = await switchOn(imageId);
  if (ok || !alert) return ok;
  const fresh = await pushAlert('phone-off:' + imageId, {
    subject: `Stakeout: phone ${imageId} is off and could not be switched back on`,
    lines: [
      `The worker restarted ${imageId} because its ADB kept refusing connections, then DuoPlus refused to switch it back on ${ADB_RESTART.powerOnTries} times: ${why}`,
      "Switch it on in the DuoPlus console. If DuoPlus says an address is not allowed, add it to DuoPlus's IP whitelist.",
    ],
    path: '/admin/devices',
  }, 3600);
  if (fresh) await nudgeAlerts();
  return false;
}

/** Many phones refusing ADB at once: one email an hour, and no phone is touched. */
async function adbFleetAlert(phones: number, why: string) {
  console.warn('[duoplus]', phones, 'phones refused ADB within', ADB_RESTART.fleetWindowSec / 60, 'minutes: the connection is at fault, so none is restarted ·', why.slice(0, 120));
  const fresh = await pushAlert('adb-fleet', {
    subject: `Stakeout: ${phones} phones refuse ADB connections`,
    lines: [
      `${phones} phones refused ADB connections within ${ADB_RESTART.fleetWindowSec / 60} minutes (${why.slice(0, 160)}). Points sent to them fail until this is fixed.`,
      'When many phones fail at once the cause is the connection, usually a worker address missing from the DuoPlus ADB whitelist, so no phone was restarted. Check that every Railway outbound address is on the whitelist (DUOPLUS_ADB_WHITELIST_EXTRA keeps them there).',
    ],
    path: '/admin/devices',
  }, 3600);
  if (fresh) await nudgeAlerts();
}

/** At worker start: restart the phones that were stuck on ADB when it stopped (see stuckOnAdb). */
export async function restartStuckAtStart() {
  const phones = await db.devicePool.findMany({ select: { imageId: true, isEnabled: true, lastFailureCode: true, lastFailureAt: true, lastSuccessAt: true } });
  const ids = stuckOnAdb(phones);
  if (!ids.length || process.env.DUOPLUS_AUTO_RESTART === 'false') return;
  const succeeding = phones.filter((d) => d.lastSuccessAt && Date.now() - d.lastSuccessAt.getTime() <= ADB_RESTART.fleetWindowSec * 1000).length;
  if (adbFleetWide(ids.length, succeeding)) {
    await adbFleetAlert(ids.length, 'their last points failed on ADB before the worker started');
    return;
  }
  console.log('[duoplus] start-up: restarting', ids.length, 'phone(s) stuck on ADB:', ids.join(', '));
  for (const id of ids) await restartStuckPhone(id, 'its last point failed on ADB', 1).catch((e) => console.warn('[duoplus] restart skipped for', id, '-', (e as Error).message));
}


/**
 * A phone whose ADB refused us gets ADB switched on again through the DuoPlus API (openAdb), at
 * most once every 10 minutes per phone. DuoPlus can list a phone's ADB as on while its endpoint
 * refuses every connection; re-opening it is the light fix, safe even when many phones are
 * refused at once (unlike a restart). The fleet check picks up a changed ADB address.
 */
export async function reopenAdb(imageId: string, why: string): Promise<boolean> {
  if (!process.env.DUOPLUS_API_KEY || !phoneInScope(imageId) || process.env.DUOPLUS_AUTO_PROVISION === 'false') return false;
  if (!(await redis().set('stakeout:adbreopen:' + imageId, String(Date.now()), 'EX', 600, 'NX'))) return false;
  const r: any = await duoplusPost('/api/v1/cloudPhone/openAdb', { image_ids: [imageId] }).catch((e) => ({ error: String(e) }));
  console.warn('[duoplus] re-opening ADB on', imageId, '(refused:', why.slice(0, 100) + ') ·', JSON.stringify(r?.data ?? r).slice(0, 200));
  return !r?.error;
}


/**
 * Every night at PHONE_RESTART_HOUR_ET (default 0: midnight Eastern) each phone that is on is
 * switched off and on again, so ADB and the phone's services start fresh: phones left on for days
 * ended up refusing ADB. One phone goes first, and the others follow only once DuoPlus has switched
 * that one back on: if DuoPlus refuses (a worker address missing from its IP whitelist, say), the
 * others are left running and the admins are emailed. A phone in the middle of a point is left for
 * the next night; the others are held (no point can start on them) until they have booted. 15
 * minutes later, phones that aren't back are emailed to the admins in one message.
 * PHONE_NIGHTLY_RESTART=false turns it off.
 */
let nightlyLook = 0;
export async function nightlyRestartTick(now = new Date()) {
  if (process.env.PHONE_NIGHTLY_RESTART === 'false' || !process.env.DUOPLUS_API_KEY) return;
  if (Date.now() - nightlyLook < 60000) return;
  nightlyLook = Date.now();
  const hourEt = Number(process.env.PHONE_RESTART_HOUR_ET ?? 0);
  if (easternDayHour(now).hour !== hourEt) return; // nothing to read outside the restart hour
  const r = redis();
  const day = nightlyRestartDue(now, hourEt, await r.get('stakeout:nightlyrestart:last'));
  if (!day || !(await r.set('stakeout:nightlyrestart:' + day, '1', 'EX', 2 * 86400, 'NX'))) return;
  await r.set('stakeout:nightlyrestart:last', day, 'EX', 7 * 86400);
  // Phones that are on now (a phone switched off on purpose stays off).
  const on = (await db.devicePool.findMany({ where: { isEnabled: true, offlineAt: null }, select: { imageId: true } })).map((d) => d.imageId).filter((id) => phoneInScope(id));
  const token = 'nightly-restart:' + day, held: string[] = [], busy: string[] = [];
  for (const id of on) {
    // The phone's own lease: while we hold it no point can start on it; a phone mid-point is left alone.
    if (await r.set('lock:duoplus:' + id, token, 'PX', 10 * 60000, 'NX')) held.push(id);
    else busy.push(id);
  }
  if (!held.length) {
    console.log('[restart] nightly: no free phone to restart' + (busy.length ? ' (busy: ' + busy.join(', ') + ')' : ''));
    return;
  }
  void nightlyRestart(held, busy, day, token).catch((e) => console.warn('[restart] nightly stopped:', (e as Error).message));
}

/** The nightly restart itself: one phone first, then the others once DuoPlus has switched that one back on. */
async function nightlyRestart(held: string[], busy: string[], day: string, token: string) {
  const r = redis();
  const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  // Our leases are let go once the phones are switched back on (a phone isn't leased before it boots).
  const letGo = async (ids: string[]) => {
    for (const id of ids) if ((await r.get('lock:duoplus:' + id).catch(() => null)) === token) await r.del('lock:duoplus:' + id).catch(() => {});
  };
  const switchOff = async (ids: string[]) => {
    await db.devicePool.updateMany({ where: { imageId: { in: ids } }, data: { cooldownUntil: new Date(Date.now() + 6 * 60000) } });
    const off: any = await duoplusPost('/api/v1/cloudPhone/powerOff', { image_ids: ids }).catch((e) => ({ error: String(e) }));
    console.log('[restart] nightly: switching off', ids.length, 'phone(s):', ids.join(', '), '·', JSON.stringify(off?.data ?? off).slice(0, 200));
  };
  const [first, ...rest] = held;
  await switchOff([first]);
  await pause(ADB_RESTART.offForMs + 15000);
  const back = await switchOn(first);
  if (!back.ok) {
    await letGo(held);
    console.warn('[restart] nightly: stopped,', first, 'could not be switched back on; the other', rest.length, 'phone(s) were left running');
    const fresh = await pushAlert('nightly-restart:' + day, {
      subject: `Stakeout: midnight restart stopped, phone ${first} is off`,
      lines: [
        `The midnight restart switched ${first} off first, and DuoPlus refused to switch it back on ${ADB_RESTART.powerOnTries} times: ${back.why}`,
        `So the other ${rest.length} phone(s) were left running and were not restarted.` + (busy.length ? ` Mid-point and left alone: ${busy.join(', ')}.` : ''),
        `Switch ${first} on in the DuoPlus console. If DuoPlus says an address is not allowed, add it to DuoPlus's IP whitelist.`,
      ],
      path: '/admin/devices',
    }, 12 * 3600);
    if (fresh) await nudgeAlerts();
    return;
  }
  await letGo([first]);
  if (rest.length) {
    await switchOff(rest);
    await pause(ADB_RESTART.offForMs + 15000);
    for (const id of rest) {
      void powerBackOn(id, false).catch((e) => console.warn('[restart] power-on failed for', id, '-', String(e)));
      await pause(1200); // DuoPlus allows about one request a second
    }
    await letGo(rest);
  }
  setTimeout(() => void nightlyCheck(held, busy, day).catch((e) => console.warn('[restart] nightly check failed:', (e as Error).message)), 15 * 60000);
}

/** 15 minutes after the nightly restart: which phones are back on (the fleet check marks the rest offline). */
async function nightlyCheck(ids: string[], busy: string[], day: string) {
  const rows = await db.devicePool.findMany({ where: { imageId: { in: ids } }, select: { imageId: true, offlineAt: true } });
  const down = rows.filter((d) => d.offlineAt).map((d) => d.imageId);
  console.log('[restart] nightly check:', ids.length - down.length, 'of', ids.length, 'phone(s) back on' + (down.length ? ' · not back: ' + down.join(', ') : ''));
  if (!down.length) return;
  const fresh = await pushAlert('nightly-restart:' + day, {
    subject: `Stakeout: ${down.length} phone(s) not back after the midnight restart`,
    lines: [
      `The midnight restart switched off ${ids.length} phone(s) and switched them back on; 15 minutes later these are still off or not ready: ${down.join(', ')}.` + (busy.length ? ` Left on because they were mid-point: ${busy.join(', ')}.` : ''),
      "Switch them on in the DuoPlus console. If DuoPlus says an address is not allowed, add it to DuoPlus's IP whitelist.",
    ],
    path: '/admin/devices',
  }, 12 * 3600);
  if (fresh) await nudgeAlerts();
}
