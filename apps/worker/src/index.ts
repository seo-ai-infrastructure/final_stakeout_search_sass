import { admissions, planWave } from './scanRouting';
import { randomUUID } from 'node:crypto';
import { mobileCircuitWaiting, beginMobileAttempt, endMobileAttempt } from './mobileCircuit';
import { circuitReason } from './mobileCircuitState';
import { meteredOnlyRecovery } from '@stakeout/core/mobileRecovery';
import {indexChromeVideo,kickIndex,closeIndex} from './chromeRecording';
import { repairSavedPoints } from './repairSaved';
import { fillKnownIds } from '@stakeout/core/googleIds';
import { adbUnreachable, failureCode, phoneInScope, refusedOnWater } from '@stakeout/core/fleetHealth';
import { fleetWhere } from '@stakeout/core/hardware';
import { evidenceOf, failureKind, parseEntries, refusedRun, refusedSummary, stageSeconds, timingLine, timingSummary, REFUSED_KEEP, REFUSED_KEY, TIMINGS_KEEP, TIMINGS_KEY, type Marks, type RefusedRun, type RunTiming } from '@stakeout/core/runLog';
import { backfillInsights, backfillPackRanks } from './insightsBackfill';
import { replayAioCaptures } from './aioReplay';
import { aioBackfill } from './aioBackfill';
import 'dotenv/config';
import { Queue, Worker, DelayedError, UnrecoverableError, type Job } from 'bullmq';
import { db, Prisma } from '@stakeout/db';
import { registerStakeoutSchedule } from '@stakeout/core/scheduleHelper';
import {
  redis,
  createRedisClient,
  redactRedisUrl,
  duoplusSlotStats,
  duoplusPost,
} from '@stakeout/core/redis';
import { rescanAt } from './rescan';
import { WAKE_CHANNEL, mayRest } from '@stakeout/core/wake';
import { r2DryRunDaily } from './r2Report';
import { cloneScheduledRun, settlePin, startFreeRescans, stopScan, RERUN_MARKER } from '@stakeout/core/scans';
import { queuePriority } from '@stakeout/core/speed';
import { listsEnabled, listsForPin, proxyPlace, releaseIdleProxyLists, residentPackage } from '@stakeout/core/proxyLists';
import { homeHasRoom } from '@stakeout/core/networkChoice';
import { adminTestAttempts, isAdminResidentialTest, readResidentialReservation, residentialComparisonReceipt, residentialReservationKey, type ResidentialComparisonReceipt } from '@stakeout/core/adminResidentialTest';
import { nextWebhookDue, sendDueWebhooks } from '@stakeout/core/webhooks';
import { describeRpaTemplates, rpaTemplate, clearTemplateCache } from './rpa';
import { getSettings } from '@stakeout/core/settings';
import { CONVERSATION_SURFACE, conversationRetryKey, FINAL_XML_VERSION, supportedConversationVersion } from '@stakeout/core/conversationCapture';
import { CONVERSATION_RERUN_MARKER, CONVERSATION_RERUN_PENDING } from '@stakeout/core/rerun';
import { conversationJobMatches, conversationMeasureJob, mayRunConversationPin, queueUnclaimedConversationRetry } from './conversationRetryJob';
import { conversationRetryPaid, labConversationScanPaid } from '@stakeout/core/conversationRerunBilling';
import { PAID_CONVERSATION_COUNTS } from '@stakeout/core/conversationPilot';
import { acquireDeviceLease, phoneFree, autoResumePhones, autoResumeSettings, recordDeviceOutcome, noteMobileRefreshOutcome, syncDuoPlusDevicePool, phonePowerStatus, ensureAdbWhitelist, readyPhoneCount, nightlyRestartTick, reopenAdb, restartStuckAtStart, restartStuckPhone, type LeasedDevice } from './duoplus';
import { targetConcurrency } from '@stakeout/core/concurrency';
import { measureDesktop } from './desktop';
import { measureMobile } from './mobile';
import { appleStillFitting, isAppleScan, measureApple } from './appleRunner';
import { appleCaptureMode, appleMapsReadiness } from './appleReadiness';
import { APPLE_CHROME_RUNNER } from './appleChromeCapture';
import { APPLE_FOCUS_RUNNER } from './appleFocusCapture';
import { transportFor } from './deviceShell';
import { logDataHistory } from './dataHistory';
import { evidencePeek } from './evidencePeek';
import { rerankScans } from './insightsBackfill';
import { powerTick, powerReport } from './power';
import { forceIdle, idleNow, idleProxyReport, idleProxyTick, leftIdle } from './idleProxy';
import { phoneTailKey, pocketIdleKey } from '@stakeout/core/idleProxy';
import { enterLane, laneExit, laneNote, lanesOn, laneWave, leaveLane } from './lane';
import { laneConfigs, spillTo } from '@stakeout/core/lane';
import { nudgeAlerts, pushAlert } from '@stakeout/core/alerts';
import { internalScan, priorityAccount } from './internal';
import { isProxyProblem, outageKey, pinOutageKey, proxyRetryDelay, trafficByHour, trafficHourKey, trafficLow, type TrafficHour, type TrafficReading } from '@stakeout/core/proxyWait';
import { pinNetwork } from '@stakeout/core/network';
import { proxyProviders } from '@stakeout/core/decodo';
import { mobileProvider, voidmobUsage } from '@stakeout/core/voidmob';
import { voidmobLogin, voidmobLoginNote } from './voidmobLogin';
import { checkVoidmob } from './voidmobCheck';
import { chromeMobilePlan, prepareMobileGrid } from './voidmobPlan';
import { claimProxyProbe, clearProxyOutage, noteProxyOutage, proxyOutageSince } from './proxyOutage';
import { startOfficeWorker } from './office';
import { createScanForecastWorker } from './workers/scanForecastWorker';
import { closeForecastQueue, reconcileScanForecasts } from '@stakeout/core/forecastQueue';

function formatErr(e: unknown) {
  if (e instanceof Error) {
    const err = e as NodeJS.ErrnoException;
    return {
      name: err.name,
      message: err.message,
      code: err.code,
    };
  }
  return { message: String(e) };
}

const queueConnection = redis(),
  deviceWorkerConnection = createRedisClient('worker:stakeout-pins'),
  cronWorkerConnection = createRedisClient('worker:stakeout-recurring-schedules'),
  pins = new Queue('stakeout-pins', { connection: queueConnection }),
  schedules = new Queue('stakeout-recurring-schedules', {
    connection: queueConnection,
  });

/** Template failures (with no point completed) that stop a scan automatically. */
const AUTO_PAUSE_TEMPLATE_FAILS = Number(process.env.AUTO_PAUSE_TEMPLATE_FAILS ?? 3);
const NO_DEVICE_GRACE_MS = Number(process.env.NO_DEVICE_GRACE_MINUTES ?? 30) * 60000;
/** How long a point keeps waiting for a working proxy before it is given up (and refunded). */
const PROXY_WAIT_MS = Number(process.env.PROXY_WAIT_HOURS ?? 24) * 3600000;
/** No point holds a phone longer than this (12 minutes): it is stopped, the phone is freed and the point tried again. */
const POINT_CAP_MS = Math.max(300, Number(process.env.POINT_CAP_SECONDS ?? 720)) * 1000;
/**
 * A restart (every deploy) lets running points finish: this long, a little more than the longest
 * a point can take. railway.json's drainingSeconds must be longer still, or the platform ends the
 * worker first.
 */
const DRAIN_MS = Math.max(30, Number(process.env.DRAIN_SECONDS ?? 780)) * 1000;
/** The phones this worker's points hold right now (for a shutdown that cannot wait any longer). */
const held = new Map<string, LeasedDevice>();
let closing = false;
// Office has its own queue and durable leases. It never enters the phone dispatch loop.
const officeWorker = startOfficeWorker().catch((error) => {
  console.warn('[office] startup unavailable; saved assignments will wait:', formatErr(error).name ?? 'runtime');
  return null;
});

async function execute(job: Job, token?: string) {
  const pin = await db.gridPin.findUnique({
    where: { id: job.data.pinId },
    include: { scan: true },
  });
  if (!pin || (pin.status !== 'PENDING' && pin.status !== CONVERSATION_RERUN_PENDING)) return;
  // A pre-deploy job may still be in Redis after its scan went back in line.
  if (pin.scan.status === 'QUEUED') {
    await job.moveToDelayed(Date.now() + 30000, token);
    throw new DelayedError();
  }
  if (pin.scan.status !== 'RUNNING') return;
  const fence = pin.scan.targetType === CONVERSATION_SURFACE
    ? { conversationRetryKey: conversationRetryKey(pin.insights) } : undefined;
  const expectedStatus = fence?.conversationRetryKey ? CONVERSATION_RERUN_PENDING : 'PENDING';
  if (pin.status !== expectedStatus || (fence && (!conversationJobMatches(job.data, fence.conversationRetryKey) || pin.startedAt))) return;
  const recovery = meteredOnlyRecovery(pin, lanesOn());
  // For a refunded cross-border mobile retry, ask for a carrier in the actual
  // point's state. Never modify the saved grid, GPS or result verification.
  if (recovery && pin.stateCode !== pin.scan.stateCode) {
    pin.scan = { ...pin.scan, stateCode: pin.stateCode };
  }
  const residentialComparison = isAdminResidentialTest(pin.scan);
  const circuitScoped = pin.scan.targetType === 'mobile_chrome' && pin.scan.network === 'mobile' && !residentialComparison;
  const voidMobChrome = circuitScoped && mobileProvider() === 'voidmob' && !pin.scan.laneOnly;
  // Delay only this scan; never consume another attempt or acquire a phone while held.
  if (circuitScoped && await mobileCircuitWaiting(pin.scanId, voidMobChrome).catch(() => true)) {
    await job.moveToDelayed(Date.now() + 60000 + Math.floor(Math.random() * 15000), token);
    throw new DelayedError();
  }
  let comparisonReceipt: ResidentialComparisonReceipt | null = null;
  let lanePoint = false;
  // This try went out on metered mobile data (the spill-over from a busy line).
  let onMetered = false;
  try {
    if (fence) {
      const owner = await db.user.findUnique({ where: { id: pin.scan.userId }, select: { role: true } });
      if (!(await mayRunConversationPin(pin,owner?.role,fence.conversationRetryKey,conversationRetryPaid,labConversationScanPaid))) throw new Error('CONVERSATION_CANARY_ONLY');
    }
    if (pin.scan.targetType === 'desktop_aimode') {
      await settlePin(pin.id, { data: await measureDesktop(pin) });
      return;
    }
    // One explicit, free, admin-owned Apple point can compare ordinary failed transport.
    // Re-read the role here; the cached internal-account helper is insufficient for authorization.
    if (residentialComparison) {
      const owner = await db.user.findUnique({ where: { id: pin.scan.userId }, select: { role: true } });
      if (owner?.role !== 'ADMIN') throw new Error('ADMIN_RESIDENTIAL_FORBIDDEN The comparison owner is no longer an admin.');
      if (pin.startedAt) throw new Error('ADMIN_RESIDENTIAL_ATTEMPT_USED This comparison has already used its one attempt.');
      const health = await redis().get('stakeout:health').then((value) => value ? JSON.parse(value) : null);
      const current = residentialComparisonReceipt(health);
      comparisonReceipt = readResidentialReservation(await redis().get(residentialReservationKey(pin.scan.requestKey!)), current);
      if (!pin.scan.proxyRegion || !listsEnabled()) throw new Error('ADMIN_RESIDENTIAL_NOT_PREPARED The residential proxy market is not ready.');
    } else if (pin.scan.network !== 'mobile') {
      // Every other phone scan keeps its existing mobile routing, including old home scans.
      pin.scan = { ...pin.scan, network: 'mobile', ispMode: 'any', isps: [] };
    }
    // While this state's proxies are all down, one point at a time checks whether they are back;
    // the rest wait here, without taking a phone or calling DuoPlus.
    const region = pinOutageKey(pin);
    if (region && Date.now() - job.timestamp < PROXY_WAIT_MS && (await proxyOutageSince(region)) && !(await claimProxyProbe(region, pin.id))) {
      await job.moveToDelayed(Date.now() + 60000 + Math.floor(Math.random() * 30000), token);
      throw new DelayedError();
    }
    // Mobile lanes: a mobile point takes its place in a wave before it takes a phone. While every
    // lane's wave is under way it waits here, holding nothing.
    lanePoint = lanesOn() && pinNetwork(pin.scan.network, pin.rowIdx, pin.colIdx) === 'mobile';
    // A pocket test (a lines-only scan) must always run, and soon: metered mobile data first, then a
    // 5G line, then the phone's own idle proxy (see below and provision in mobile.ts).
    const pocket = Boolean(pin.scan.laneOnly) && pinNetwork(pin.scan.network, pin.rowIdx, pin.colIdx) === 'mobile';
    if (pocket && lanePoint && !closing && overflowReady() && !(await meteredRefused(pin.scan.stateCode))) {
      lanePoint = false;
      onMetered = true;
      console.log('[pocket] point', pin.id, 'goes out on metered mobile data (first choice)');
    }
    // No phone is free: the point stays away from the lines, so a wave is never used up by points
    // that cannot run (an empty wave costs the line an IP change).
    if (lanePoint && !closing && !(await phoneFree(pin.scan.phoneModel).catch(() => true))) {
      lanePoint = false;
      await job.moveToDelayed(Date.now() + 8000 + Math.floor(Math.random() * 6000), token);
      throw new DelayedError();
    }
    if (lanePoint && !closing && (await enterLane(pin.id)) === null) {
      // Every lane's wave is full or under way: an idle phone picks the point up on home internet
      // while Proxy-Seller's prepaid data lasts (the scan's town set up for it). Otherwise the point
      // waits for the next round on a line, holding nothing; a customer's point that has waited
      // METERED_WAIT_MS goes out on metered mobile data instead (spillTo). Each point records where
      // it went out (proxySource).
      const waitedMs = job.data.laneWaitSince ? Date.now() - Number(job.data.laneWaitSince) : 0;
      // A Live 5G Proof audit runs on the 5G lines only: it never spills over, it waits for a line.
      const laneOnly = Boolean(pin.scan.laneOnly);
      const to = spillTo({
        homeReady: !laneOnly && (await homeOverflowReady(pin.scan)),
        internal: laneOnly || (await internalScan(pin.scan.userId)),
        meteredReady: overflowReady() && (voidMobChrome || !(await meteredRefused(pin.scan.stateCode))),
        waitedMs,
        waitMs: METERED_WAIT_MS,
      });
      if (to === 'home') {
        lanePoint = false;
        pin.scan = { ...pin.scan, network: 'residential' };
        console.log('[lane] point', pin.id, 'overflows to home internet (Proxy-Seller) after', Math.round(waitedMs / 1000) + 's without a place on a line');
      } else if (to === 'metered') {
        lanePoint = false;
        onMetered = true;
        console.log('[lane] point', pin.id, 'overflows to metered mobile data after', Math.round(waitedMs / 1000) + 's without a place on a line');
      } else if (laneOnly && waitedMs >= POCKET_LANE_WAIT_MS) {
        // A pocket test with no metered data and no place on a line: the phone's own idle proxy.
        lanePoint = false;
        await redis().set(pocketIdleKey(pin.id), '1', 'EX', 900).catch(() => 0);
        console.log('[pocket] point', pin.id, 'goes out on the phone’s idle proxy after', Math.round(waitedMs / 1000) + 's without a place on a line');
      } else {
        if (!job.data.laneWaitSince) await job.updateData({ ...job.data, laneWaitSince: Date.now() });
        // The priority queue (Scale, Agency Max) tries the door again sooner, so it is first in when a wave opens.
        const first = Boolean(pin.scan.requestKey?.startsWith('pocket:')) || (await priorityAccount(pin.scan.userId));
        await job.moveToDelayed(Date.now() + (first ? 2000 + Math.floor(Math.random() * 2000) : 7000 + Math.floor(Math.random() * 5000)), token);
        throw new DelayedError();
      }
    }
    // The 5G lines are switched off (MOBILE_LANES=off): a mobile point goes out on metered mobile
    // data (an admin's own run too, while the lines are off), and on Proxy-Seller's prepaid home
    // internet only when metered data is nearly used up or has no exit for the state. Home internet
    // changes its exit mid-search too often to come first. A lines-only search (a pocket test) goes
    // out on metered mobile data too while the lines are off, so a buyer is not left waiting; it
    // never falls back to home internet, and waits if metered data has no exit for its state.
    if (!lanesOn() && !closing && pinNetwork(pin.scan.network, pin.rowIdx, pin.colIdx) === 'mobile') {
      if (overflowReady() && (voidMobChrome || recovery || !(await meteredRefused(pin.scan.stateCode)))) {
        onMetered = true;
        console.log('[lane] lines off: point', pin.id, 'goes out on metered mobile data');
      } else if (!pin.scan.laneOnly && (await homeOverflowReady(pin.scan))) {
        pin.scan = { ...pin.scan, network: 'residential' };
        console.log('[lane] lines off: point', pin.id, 'goes out on home internet (Proxy-Seller)');
      } else if (pin.scan.laneOnly) {
        // A pocket test with the lines off and no metered data: the phone's own idle proxy.
        await redis().set(pocketIdleKey(pin.id), '1', 'EX', 900).catch(() => 0);
        console.log('[pocket] lines off, no metered data: point', pin.id, 'goes out on the phone’s idle proxy');
      } else {
        await job.moveToDelayed(Date.now() + 60000 + Math.floor(Math.random() * 20000), token);
        throw new DelayedError();
      }
    }
    // Consult the same cached plan as provisioning before taking a metered phone.
    // Empty inventory is local to this point. Do not block a whole state's lanes.
    if (voidMobChrome && onMetered && !(await chromeMobilePlan(pin)).length) {
      throw new Error('PROXY_MARKET_UNAVAILABLE no usable VoidMob city or region');
    }
    // Out of the wait (a place on a line, or a spill-over): a later try of this point waits afresh.
    if (job.data.laneWaitSince) await job.updateData({ ...job.data, laneWaitSince: undefined });
    // A phone already on this point's Proxy-Seller list is preferred (home internet only).
    const preferred = pin.scan.proxyRegion && pinNetwork(pin.scan.network, pin.rowIdx, pin.colIdx) === 'residential' ? (await listsForPin(pin.scan, proxyPlace(pin)))[0]?.id : null;
    // A retry goes to another phone when one is free (the phone it failed on is tried last).
    const lease = await acquireDeviceLease(pin.id, pin.scan.phoneModel, preferred, typeof job.data.lastPhone === 'string' ? job.data.lastPhone : null, voidMobChrome && onMetered);
    if (!('device' in lease)) {
      const waited = Date.now() - job.timestamp;
      // No phone of the requested model exists: wait briefly in case one is
      // rebooting, then fail (and refund) rather than measure on other hardware.
      // No phone ready: look for (and set up) phones within ~30 s instead of waiting for the next 5-minute sync.
      if (lease.reason === 'NO_COMPATIBLE_DEVICE') syncSoon();
      if (lease.reason === 'NO_COMPATIBLE_DEVICE' && waited > NO_DEVICE_GRACE_MS) {
        await settlePin(pin.id, { error: 'NO_COMPATIBLE_DEVICE' }, fence);
        return;
      }
      if (waited > 86400000) {
        await settlePin(pin.id, { error: 'DEVICE_WAIT_TIMEOUT' }, fence);
        return;
      }
      await job.moveToDelayed(
        Date.now() + (lease.reason === 'BUSY' ? 25000 : 60000),
        token,
      );
      throw new DelayedError();
    }
    const d = lease.device;
    if (closing) {
      // Shutting down: nothing new is started. The point goes straight back for the new worker.
      await d.release();
      await job.moveToDelayed(Date.now() + 5000, token);
      throw new DelayedError();
    }
    held.set(d.imageId, d);
    // Its idle proxy (if it had one) is over: this point binds the phone's own search proxy.
    await leftIdle(d.imageId);
    // A phone handed back early may still have its last point's evidence being pulled (only when
    // its rest is shorter than that): wait for it, then make sure that point did not end in a
    // captcha cooldown or a pause meanwhile.
    const tail = phoneTails.get(d.imageId);
    if (tail) {
      await Promise.race([tail, new Promise((r) => setTimeout(r, 90000))]);
      const now = await db.devicePool.findUnique({ where: { imageId: d.imageId }, select: { cooldownUntil: true, autoPausedAt: true } });
      if (now && (now.cooldownUntil > new Date() || now.autoPausedAt)) {
        held.delete(d.imageId);
        await d.release();
        await job.moveToDelayed(Date.now() + 15000, token);
        throw new DelayedError();
      }
    }
    // Only ever measure on a phone that is powered on right now. If it was switched
    // off or expired since the last fleet sync, take it out of service and put this
    // point straight back in the queue for another phone: no credit used, no blame.
    const power = await phonePowerStatus(d.imageId);
    // Still applying settings (or booting): busy, not offline. Try again shortly, same phone stays in service.
    if (power && !power.on && (power.status === 'configuring' || power.status === 'powering on')) {
      held.delete(d.imageId);
      await d.release();
      await job.moveToDelayed(Date.now() + 15000, token);
      throw new DelayedError();
    }
    if (power && !power.on) {
      console.warn('[duoplus] phone', d.imageId, 'is', power.status, '- taken out of service; point requeued');
      await db.devicePool.update({ where: { imageId: d.imageId }, data: { offlineAt: new Date() } }).catch(() => {});
      held.delete(d.imageId);
      await d.release();
      await job.moveToDelayed(Date.now() + 5000, token);
      throw new DelayedError();
    }
    // Fence a half-open probe after a phone is ready; a hold may have opened while the
    // job was waiting for its lease. Re-read the point to respect any intervening stop.
    const circuitToken = circuitScoped && pin.scan.network === 'mobile' ? randomUUID() : null;
    if (circuitToken) {
      const current = await db.gridPin.findUnique({ where: { id: pin.id }, select: { status: true, scan: { select: { status: true } } } }).catch(() => undefined);
      if (current === undefined) {
        held.delete(d.imageId);
        await d.release();
        await job.moveToDelayed(Date.now() + 60000, token);
        throw new DelayedError();
      }
      if (!current || current.status !== expectedStatus || current.scan.status !== 'RUNNING') {
        held.delete(d.imageId);
        await d.release();
        if (lanePoint) await leaveLane(pin.id).catch(() => {});
        return;
      }
      const permission = await beginMobileAttempt(pin.scanId, circuitToken, voidMobChrome).catch(() => null);
      if (!permission?.allowed) {
        held.delete(d.imageId);
        await d.release();
        await job.moveToDelayed(Date.now() + 60000 + Math.floor(Math.random() * 15000), token);
        throw new DelayedError();
      }
    }
    let pinError: unknown = null;
    let claimLost = false;
    // This attempt's moments (for the timing record), and the early hand-back of the phone.
    const marks: Marks = {};
    const attemptStart = Date.now();
    let released = false;
    let measuring: Promise<unknown> | null = null;
    const phoneDone = async () => {
      if (released) return;
      await d.assertOwned();
      released = true;
      marks.released = Date.now();
      // Never let a failed write keep the lease: an unreleased lease would hold the phone for good.
      await restPhone(d.imageId).catch(() => {});
      // The search is over: the point's place in its mobile wave is free (the IP is no longer in use).
      if (lanePoint) await leaveLane(pin.id).catch(() => {});
      if (measuring) {
        // Said in Redis too, so another worker (a new one starting during a deploy) leaves the
        // phone alone while its evidence is still being pulled here.
        await redis().set(phoneTailKey(d.imageId), '1', 'EX', 600).catch(() => {});
        const t: Promise<unknown> = measuring.catch(() => {}).finally(() => {
          if (phoneTails.get(d.imageId) !== t) return;
          phoneTails.delete(d.imageId);
          void redis().del(phoneTailKey(d.imageId)).catch(() => 0);
        });
        phoneTails.set(d.imageId, t);
      }
      held.delete(d.imageId);
      await d.release().catch(() => {});
      // Straight back to its idle proxy: at once, or as soon as its evidence has been pulled. A
      // paid proxy carries the search and nothing after it.
      if (!closing) void Promise.resolve(phoneTails.get(d.imageId)).then(() => idleNow(d.imageId)).catch(() => {});
    };
    try {
      // First time a phone picks this pin up: the end of its queue wait.
      if (!residentialComparison && pin.scan.targetType !== CONVERSATION_SURFACE) await db.gridPin.updateMany({
        where: { id: pin.id, status: expectedStatus, startedAt: null },
        data: { startedAt: new Date() },
      });
      if (fence) {
        // A cancelled generation may still have a queued job or a phone arriving from a slow lease.
        const claimed = await db.$executeRaw`UPDATE "GridPin" SET "startedAt"=NOW(), "assignedDeviceId"=${d.imageId}, "updatedAt"=NOW(), "lastError"=NULL
          WHERE id=${pin.id} AND status=${expectedStatus} AND "startedAt" IS NULL
            AND (insights#>>'{conversation,retryKey}') IS NOT DISTINCT FROM ${fence.conversationRetryKey}::text`;
        if (claimed !== 1) {
          claimLost = true;
          return;
        }
      }
      if (comparisonReceipt) {
        // Persistent, atomic one-attempt claim also covers stalled jobs and manual re-runs.
        const claimed = await db.gridPin.updateMany({
          where: { id: pin.id, status: 'PENDING', startedAt: null },
          data: { startedAt: new Date(), proxyMeta: { networkComparison: comparisonReceipt } },
        });
        if (claimed.count !== 1) throw new Error('ADMIN_RESIDENTIAL_ATTEMPT_USED This comparison has already used its one attempt.');
        console.log('[admin-test]', pin.id, 'residential comparison: one attempt, 60 MB allowance, 300 MB reserve');
      }
      const capAt = attemptStart + POINT_CAP_MS;
      // Apple Maps has its own runner; every Google surface goes through measureMobile.
      const run = (isAppleScan(pin.scan.targetType) ? measureApple : measureMobile)(pin, d, { marks, phoneDone, capAt, networkComparison: comparisonReceipt ?? undefined });
      measuring = run;
      // The hard limit: whatever the phone is doing, the point lets go of it at the cap.
      let capTimer: NodeJS.Timeout | undefined;
      const cap = new Promise<never>((_, reject) => {
        // Once the phone has been handed back, only the evidence is left: no limit on that.
        capTimer = setTimeout(() => !released && reject(new Error('POINT_TIME_CAP the point was stopped after ' + Math.round(POINT_CAP_MS / 60000) + ' minutes')), Math.max(1000, capAt - Date.now()));
      });
      run.catch(() => {});
      const result = await Promise.race([run, cap]).finally(() => clearTimeout(capTimer));
      if (!released) await d.assertOwned();
      if (comparisonReceipt) Object.assign(result.proxyMeta, { networkComparison: comparisonReceipt });
      await settlePin(pin.id, { data: result }, fence);
      if(pin.scan.targetType==='mobile_chrome') void indexChromeVideo(pin.id).catch(()=>console.warn('[chrome-index] enqueue failed'));
      await recordDeviceOutcome(d.imageId, null).catch(() => {});
      if (voidMobChrome && onMetered) await noteMobileRefreshOutcome(d.imageId, null, attemptStart).catch(() => {});
    } catch (e) {
      pinError = e;
      if (voidMobChrome && onMetered) await noteMobileRefreshOutcome(d.imageId, failureCode(e), attemptStart).catch(() => {});
      if (pin.scan.targetType !== CONVERSATION_SURFACE && !/^ADMIN_RESIDENTIAL_/.test(failureCode(e)) && !appleStillFitting(pin.scan.targetType, failureCode(e)))
        await recordDeviceOutcome(d.imageId, failureCode(e), failureKind(e)).catch(() => {});
      // Every search that ran and was rejected is listed for the admin page, with its video.
      if (searched(e) && !/^CANCELLED/.test(e instanceof Error ? e.message : '')) {
        await noteRefused(pin, d, e, job.attemptsMade + 1, attemptStart).catch((err) => console.warn('[refused] not listed:', (err as Error).message));
        await job.updateData({ ...job.data, lastPhone: d.imageId }).catch(() => {});
      }
      if (recovery && e instanceof Error && refusedOnWater(e.message)) {
        await job.updateData({ ...job.data, lastPhone: d.imageId }).catch(() => {});
      }
      // Can't reach the phone over ADB: our outbound IP may have changed. Re-whitelist it.
      if (e instanceof Error && e.message.startsWith('ADB_CONNECT_FAILED') && Date.now() - lastWhitelistFix > 60000) {
        lastWhitelistFix = Date.now();
        await ensureAdbWhitelist(true).catch((err) => console.warn('[duoplus] ADB whitelist not updated:', err instanceof Error ? err.message : err));
      }
      // The phone's ADB refused us (it shows as on but won't connect): a second refusal within
      // 10 minutes switches it off and on again. This point still holds the phone meanwhile.
      if (e instanceof Error && adbUnreachable(e.message)) {
        // First the light fix: switch the phone's ADB on again (once per 10 minutes per phone).
        await reopenAdb(d.imageId, e.message).catch((err) => console.warn('[duoplus] ADB not re-opened for', d.imageId, '-', (err as Error).message));
        await restartStuckPhone(d.imageId, e.message).catch((err) => console.warn('[duoplus] restart skipped for', d.imageId, '-', (err as Error).message));
      }
      if (e instanceof Error && e.message === 'FLAG_CAPTCHA_DETECTED') {
        await db.devicePool.update({
          where: { imageId: d.imageId },
          data: { cooldownUntil: new Date(Date.now() + 35 * 60000) },
        });
        await noteCaptcha(d.imageId);
      }
      throw e;
    } finally {
      // Pace only real searches: setup failures (ADB, proxy, DuoPlus) don't need a rest.
      if (!released) {
        if (pin.scan.targetType === CONVERSATION_SURFACE && pinError) {
          const until = new Date(Date.now() + 30 * 60000);
          await db.devicePool.updateMany({ where: { imageId: d.imageId, cooldownUntil: { lt: until } }, data: { cooldownUntil: until } }).catch(() => {});
        }
        if (!claimLost && searched(pinError)) await restPhone(d.imageId).catch(() => {});
        held.delete(d.imageId);
        await d.release();
      }
      // A failed attempt is written on the point itself (phone, reason, wave), so what happened
      // to a point can be read from the database even when the log has lost the line.
      const hubPending = pinError instanceof Error && failureKind(pinError) === 'PROXY_HUB_PENDING';
      if (pinError && !(pinError instanceof DelayedError) && !hubPending) {
        const w = lanePoint ? await laneWave(pin.id).catch(() => null) : null;
        const entry = {
          at: new Date().toISOString(),
          phone: d.imageId,
          kind: failureKind(pinError),
          reason: (pinError instanceof Error ? pinError.message : String(pinError)).slice(0, 200),
          seconds: Math.round((Date.now() - attemptStart) / 1000),
          ...(w ?? {}),
        };
        await db.$executeRaw`UPDATE "GridPin" SET "proxyMeta" = jsonb_set(CASE WHEN jsonb_typeof("proxyMeta") = 'object' THEN "proxyMeta" ELSE '{}'::jsonb END, '{attempts}', (CASE WHEN jsonb_typeof("proxyMeta"->'attempts') = 'array' THEN "proxyMeta"->'attempts' ELSE '[]'::jsonb END) || ${JSON.stringify([entry])}::jsonb) WHERE id = ${pin.id} AND status = ${expectedStatus}
          ${fence ? Prisma.sql`AND (insights#>>'{conversation,retryKey}') IS NOT DISTINCT FROM ${fence.conversationRetryKey}::text` : Prisma.empty}`.catch((e) => console.warn('[attempts] not saved:', (e as Error).message));
      }
      // Failed, or stopped at the time limit: its place in the mobile wave is given back, so one
      // stuck phone never keeps a wave from ending.
      if (lanePoint) await leaveLane(pin.id).catch(() => {});
      if (circuitToken) {
        // A stop may win the race with an in-flight search. Do not count its
        // cancellation as a geographic failure or a successful recovery probe.
        try {
          const current = await db.gridPin.findUnique({ where: { id: pin.id }, select: { status: true, lastError: true } });
          const cancelled = !current || (current.status === 'FAILED' && /^(CANCELLED|ADMIN_STOP|AUTO_PAUSED)/i.test(current.lastError ?? ''));
          const reason = cancelled || (!pinError && current?.status !== 'COMPLETED') ? undefined :
            circuitReason(pinError ? failureKind(pinError) : null, pinError instanceof Error ? pinError.message : '');
          await endMobileAttempt(pin.scanId, circuitToken, d.imageId, attemptStart, reason, voidMobChrome);
        } catch (err) { console.warn('[mobile-circuit] outcome not saved:', formatErr(err).name ?? 'runtime'); }
      }
      if (!hubPending) await noteTiming(pin, d.imageId, attemptStart, marks, pinError).catch(() => {});
    }
  } catch (e) {
    // A point that had a place in a mobile wave and is going back in the queue gives it up.
    if (lanePoint) await leaveLane(pin.id).catch(() => {});
    if (e instanceof DelayedError) throw e;
    const msg = e instanceof Error ? e.message : 'PIN_FAILED';
    // A comparison cannot retry or consume another allowance. A one-use approved browser
    // setup failure also needs inspection, rather than retrying a possibly completed consent tap.
    if (pin.scan.targetType === CONVERSATION_SURFACE || residentialComparison || (isAppleScan(pin.scan.targetType) && /^(APPLE_FOCUS_|APPLE_CAPTURE_WRONG_ORIGIN)/.test(msg))) {
      await settlePin(pin.id, { error: msg }, fence);
      throw new UnrecoverableError(msg);
    }
    // A proxy problem never fails a point: it goes back in the queue (no attempt used, nothing
    // refunded, nothing shown to the customer) and tries again, on whichever phone is free, until
    // a proxy works. The ladder (own town, nearest towns, then anywhere in the state) is tried
    // anew each time. Only after PROXY_WAIT_HOURS is the point given up.
    if (isProxyProblem(msg)) {
      // Metered mobile data has no usable exit for this state (wrong state, refused): for 20
      // minutes its points wait for a 5G line instead of taking phones for tries that cannot work.
      // (A pocket test moves on after any metered failure, so its next try takes a line or the idle proxy.)
      if (onMetered && !voidMobChrome && !recovery && (msg.startsWith('PROXY_GATE_REJECTED') || pin.scan.laneOnly)) await noteMeteredRefused(pin.scan.stateCode);
      const since = Number(job.data.proxyWaitSince) || Date.now();
      if (Date.now() - since < PROXY_WAIT_MS) {
        // Hub contention has no proxy verdict. Keep the original wait deadline
        // and release the phone without advancing outage or retry counters.
        if (msg.startsWith('PROXY_HUB_PENDING')) {
          await job.updateData({ ...job.data, proxyWaitSince: since });
          await job.moveToDelayed(Date.now() + 5000 + Math.floor(Math.random() * 3000), token);
          throw new DelayedError();
        }
        const waits = (Number(job.data.proxyWaits) || 0) + 1;
        const outage = msg.startsWith('PROXY_SUPPLY_DOWN');
        const noMarket = msg.startsWith('PROXY_MARKET_UNAVAILABLE');
        // Partial setup failures get normal logging and backoff, but an
        // unresolved hub neither opens nor clears the regional outage.
        const key = noMarket || msg.startsWith('PROXY_HUB_PARTIAL') ? null : pinOutageKey(pin);
        if (outage && key) {
          const down = await noteProxyOutage(key);
          console.warn('[proxy] every proxy in', key, 'is refused or dead since', down, '- points wait for them (out of traffic?)');
        } else if (key && !msg.startsWith('PROXY_LIST_MISSING')) {
          // Some port answered (wrong place, busy IP...): the proxies themselves are working.
          await clearProxyOutage(key);
        }
        await job.updateData({ ...job.data, proxyWaitSince: since, proxyWaits: waits });
        console.warn('[proxy] point', pin.id, 'waits for a working proxy, try', waits + ':', msg.slice(0, 140));
        const delay = noMarket ? 300000 + Math.floor(Math.random() * 15000) : proxyRetryDelay(waits, outage);
        await job.moveToDelayed(Date.now() + delay, token);
        throw new DelayedError();
      }
      await settlePin(pin.id, { error: 'PROXY_UNAVAILABLE ' + msg.slice(0, 160) });
      throw new UnrecoverableError(msg);
    }
    if (/^RPA_(SURFACE_ERROR|TASK_FAILED|TASK_TIMEOUT|TEMPLATE_NOT_FOUND|NO_KEYWORD_VARIABLE)/.test(msg)) {
      // The search template failed. If it keeps failing before any point has completed,
      // stop the whole scan (refunded) instead of retrying every point three times.
      const k = 'stakeout:tplfail:' + pin.scanId;
      const n = await redis().incr(k).catch(() => 0);
      if (n === 1) await redis().expire(k, 86400).catch(() => {});
      const done = (await db.gridScan.findUnique({ where: { id: pin.scanId }, select: { completedPins: true } }))?.completedPins ?? 0;
      if (n >= AUTO_PAUSE_TEMPLATE_FAILS && done === 0) {
        const stopped = await stopScan(pin.scanId, 'AUTO_PAUSED: the search template failed on the first points (' + msg.slice(0, 120) + ')');
        console.warn('[scan] auto-paused', pin.scanId, 'after', n, 'template failures;', stopped, 'points stopped and refunded');
        throw new UnrecoverableError(msg);
      }
      // One more try (usually on another phone), not three full searches.
      if (job.attemptsMade >= 1) {
        await settlePin(pin.id, { error: msg });
        throw new UnrecoverableError(msg);
      }
    }
    if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1))
      await settlePin(pin.id, {
        error: e instanceof Error ? e.message : 'PIN_FAILED',
      });
    throw e;
  }
}

async function repeat(job: Job) {
  if (!job.id) throw new Error('Scheduled job ID required.');
  await cloneScheduledRun(job.data.templateScanId, job.id);
  lastBusy = Date.now();
}

const deviceWorker = new Worker('stakeout-pins', execute, {
    connection: deviceWorkerConnection,
    // One point at a time per ready phone: set properly after each fleet check (followFleet).
    concurrency: targetConcurrency(null, process.env.MOBILE_CONCURRENCY).n,
    lockDuration: 300000,
    stalledInterval: 120000,
    drainDelay: 30,
  }),
  cronWorker = new Worker('stakeout-recurring-schedules', repeat, {
    connection: cronWorkerConnection,
    concurrency: 1,
    lockDuration: 120000,
    stalledInterval: 300000,
    drainDelay: 60,
  });

const forecastWorkerConnection = createRedisClient('worker:scan-forecasts');
const forecastWorker = createScanForecastWorker(forecastWorkerConnection);
let forecastReconciling = false;
async function reconcileForecasts() {
  if (forecastReconciling) return;
  forecastReconciling = true;
  try {
    const queued = await reconcileScanForecasts();
    if (queued) console.info('[forecast] reconciliation queued', queued);
  } catch (error) { console.warn('[forecast] reconciliation failed', formatErr(error)); }
  finally { forecastReconciling = false; }
}
const forecastTimer = setInterval(() => void reconcileForecasts(), 5 * 60_000);
void reconcileForecasts();

for (const w of [deviceWorker, cronWorker]) {
  w.on('error', (e) => console.error(w.name, formatErr(e)));
  w.on('failed', (job, e) =>
    console.error(w.name, 'job failed', job?.id, formatErr(e)),
  );
}

const jobOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 4000 },
  removeOnComplete: true,
  removeOnFail: { age: 86400 },
};

/** When the next scheduled scan or free re-run is due (ms), so a resting worker wakes for it. */
let nextDue = Infinity;
async function readNextDue() {
  const [run, rescan, hook] = await Promise.all([
    db.gridScan.findFirst({ where: { status: 'SCHEDULED', runAt: { not: null } }, orderBy: { runAt: 'asc' }, select: { runAt: true } }),
    db.gridScan.findFirst({ where: { freeRescanAt: { not: null } }, orderBy: { freeRescanAt: 'asc' }, select: { freeRescanAt: true } }),
    // A webhook waiting to be tried again wakes a resting worker too.
    nextWebhookDue(),
  ]);
  nextDue = Math.min(run?.runAt?.getTime() ?? Infinity, rescan?.freeRescanAt?.getTime() ?? Infinity, hook?.getTime() ?? Infinity);
}

const lastServed = new Map<string, number>();
let turn = 0;

// Admission and status changes are one short, serialized transaction. Overlapping
// deploys take the same lock. No Redis or phone calls inside the transaction.
async function admitScans() {
  return db.$transaction(async tx => {
    const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`SELECT pg_try_advisory_xact_lock(737291043) AS acquired`;
    if (!lock?.acquired) return null;
    const open = await tx.gridScan.findMany({
      where: { status: { in: ['QUEUED', 'RUNNING'] } },
      select: {
        id: true, userId: true, targetType: true, speed: true, status: true, createdAt: true, runAt: true,
        dispatchedAt: true, scheduleType: true, scheduleCron: true, requestKey: true, network: true,
        totalPins: true, creditsCharged: true, laneOnly: true, gridSize: true, spacingKm: true,
      },
    });
    const { active, parked } = admissions(open);
    if (parked.length) await tx.gridScan.updateMany({
      where: { id: { in: parked.map(s => s.id) }, status: 'RUNNING' },
      data: { status: 'QUEUED' },
    });
    const entering = active.filter(s => s.status === 'QUEUED');
    if (entering.length) await tx.gridScan.updateMany({
      where: { id: { in: entering.map(s => s.id) }, status: 'QUEUED' },
      data: { status: 'RUNNING' },
    });
    return active;
  });
}

async function dispatch() {
  const due = await db.gridScan.updateMany({ where: { status: 'SCHEDULED', runAt: { lte: new Date() } }, data: { status: 'QUEUED' } });
  if (due.count) console.log('[schedule]', due.count, 'scheduled scan(s) due: queued');
  const admitted = await admitScans();
  if (!admitted) return;
  // Don't fill the waiting wave with held scans. Already delayed jobs can probe after
  // the cooldown; the execute fence permits exactly one probe across workers.
  const scans = (await Promise.all(admitted.map(async s =>
    s.targetType === 'mobile_chrome' && s.network === 'mobile' && await mobileCircuitWaiting(s.id, mobileProvider() === 'voidmob' && !s.laneOnly).catch(() => true) ? null : s
  ))).filter((s): s is NonNullable<typeof s> => s !== null);
  if (mobileProvider() === 'voidmob') {
    for (const s of scans) {
      if (s.targetType === 'mobile_chrome' && s.network === 'mobile' && !s.laneOnly) void prepareMobileGrid(s.id);
    }
  }
  const accounts = new Set(scans.map(s => s.userId));
  for (const id of lastServed.keys()) if (!accounts.has(id)) lastServed.delete(id);
  if (!scans.length) return;
  lastBusy = Date.now();

  // A crash before registration leaves dispatchedAt null, so the next tick
  // retries the idempotent scheduler upsert. Reopening a grid keeps its date.
  const ids: string[] = [];
  const started: string[] = [];
  for (const s of scans) {
    if (!s.dispatchedAt) {
      if (s.scheduleType !== 'once' && s.scheduleCron) {
        try {
          await registerStakeoutSchedule(schedules, s.id, s.scheduleCron.replace(/^PAUSED:/, ''));
        } catch (error) {
          console.warn('[schedule] registration will retry', formatErr(error));
          continue;
        }
      }
      started.push(s.id);
    }
    ids.push(s.id);
  }
  if (started.length) await db.gridScan.updateMany({
    where: { id: { in: started }, status: 'RUNNING', dispatchedAt: null },
    data: { dispatchedAt: new Date() },
  });

  // One wave ready behind the phones. Leave the backlog in Postgres so
  // a new account needn't stand behind hundreds of jobs from an earlier one.
  const width = deviceWorker.concurrency;
  const [waiting, priority] = await Promise.all([pins.getWaitingCount(), pins.getPrioritizedCount()]);
  if (waiting + priority >= width) return;
  const [ready, active, delayed] = await Promise.all([
    pins.getJobs(['waiting', 'prioritized', 'paused']), pins.getActive(), pins.getDelayed(),
  ]);
  if (ready.length >= width) return;
  const known = (jobs: Job[]) => new Set<string>(jobs.map(job => job.data.pinId));
  const pending = await db.gridPin.findMany({
    where: {
      scanId: { in: ids }, scan: { status: 'RUNNING' },
      OR: [
        { status: 'PENDING' },
        { status: CONVERSATION_RERUN_PENDING, lastError: CONVERSATION_RERUN_MARKER, startedAt: null },
      ],
    },
    select: { id: true, scanId: true, status: true, lastError: true },
    orderBy: [{ scanId: 'asc' }, { rowIdx: 'asc' }, { colIdx: 'asc' }],
  });
  // Requested retries lead their own grid. They still share the same two slots.
  const requested = (p: typeof pending[number]) => Number(p.lastError === RERUN_MARKER || p.status === CONVERSATION_RERUN_PENDING);
  const wave = planWave(scans, pending.sort((a, b) => requested(b) - requested(a)), {
    busy: known([...ready, ...active]), delayed: known(delayed), width, ready: ready.length,
  }, lastServed);
  const byId = new Map(scans.map(s => [s.id, s]));
  const jobs = [];
  const retries: string[] = [];
  const priorities = new Map<string, number | undefined>();
  for (const p of wave) {
    const s = byId.get(p.scanId)!;
    if (!priorities.has(s.id)) priorities.set(s.id, queuePriority(s.speed,
      Boolean(s.requestKey?.startsWith('pocket:')) || await priorityAccount(s.userId)));
    const rank = priorities.get(s.id);
    const opts = { ...jobOptions, attempts: adminTestAttempts(s), ...(rank ? { priority: rank } : {}) };
    if (p.status === CONVERSATION_RERUN_PENDING) {
      if (s.targetType !== CONVERSATION_SURFACE) continue;
      // Read the receipt only for a selected paid retry. The atomic phone
      // claim owns the marker and the generation check, as before.
      const receipt = await db.gridPin.findFirst({
        where: { id: p.id, status: CONVERSATION_RERUN_PENDING, lastError: CONVERSATION_RERUN_MARKER, startedAt: null },
        select: { insights: true },
      });
      const retryKey = receipt && conversationRetryKey(receipt.insights);
      if (!retryKey) continue;
      await queueUnclaimedConversationRetry(pins, p.id, retryKey, opts);
    } else {
      if (p.lastError === RERUN_MARKER) {
        const old = await pins.getJob(p.id);
        if (old) {
          if (!['failed', 'completed'].includes(await old.getState())) continue;
          await old.remove();
        }
        retries.push(p.id);
      }
      jobs.push({ name: 'measure', data: { pinId: p.id }, opts: { ...opts, jobId: p.id } });
    }
    lastServed.set(s.userId, ++turn);
  }
  if (jobs.length) await pins.addBulk(jobs);
  if (retries.length) await db.gridPin.updateMany({
    where: { id: { in: retries }, status: 'PENDING', lastError: RERUN_MARKER },
    data: { lastError: null },
  });
}

async function reconcile() {
  // Only inspect pins untouched for >10 minutes so active scans do not spam Redis
  const staleCutoff = new Date(Date.now() - 10 * 60000);
  const pending = await db.gridPin.findMany({
    where: {
      status: { in: ['PENDING', CONVERSATION_RERUN_PENDING] },
      OR: [{ lastError: null }, { lastError: { not: RERUN_MARKER } }],
      updatedAt: { lt: staleCutoff },
      scan: { status: 'RUNNING' },
    },
    orderBy: { updatedAt: 'asc' },
    take: 50,
    select: { id: true, status: true, startedAt: true, updatedAt: true, insights: true, scan: true },
  });
  for (const p of pending) {
    const conversation = p.scan.targetType === CONVERSATION_SURFACE;
    const retryKey = conversation ? conversationRetryKey(p.insights) : null;
    const { jobId } = conversationMeasureJob(p.id, retryKey);
    const job = await pins.getJob(jobId);
    // A missing job is normal between waves. Dispatch alone fills those gaps.
    if (job) {
      const state = await job.getState();
      if (retryKey && state === 'completed' && !p.startedAt) {
        // A worker from before paid retries skipped the new pin status during a rolling deployment.
        await queueUnclaimedConversationRetry(pins,p.id,retryKey,{ ...jobOptions, attempts:adminTestAttempts(p.scan) });
      } else if (conversation && (state === 'failed' || state === 'completed')) {
        // The job belongs to this exact generation. A terminal job cannot produce more evidence.
        await settlePin(p.id, { error: job.failedReason || 'WORKER_INTERRUPTED' }, {conversationRetryKey:retryKey});
      } else if (!conversation && state === 'failed') {
        if (job.finishedOn && p.updatedAt.getTime() > job.finishedOn) {
          await job.remove();
          // The next wave will pick it up under its original account.
        } else await settlePin(p.id, {error:job.failedReason || 'WORKER_INTERRUPTED'});
      }
    }
    await db.gridPin.updateMany({
      where: { id: p.id, status: p.status, updatedAt: p.updatedAt },
      data: { updatedAt: new Date() },
    });
  }
}

/** Whether a point got as far as searching (success, or a failure after the search began). */
function searched(e: unknown) {
  if (!e) return true;
  return !/^(ADMIN_RESIDENTIAL_|ADB_|PROXY_|DuoPlus|DUOPLUS_|PHONE_|RPA_TEMPLATE|RPA_NO_KEYWORD|NO_COMPATIBLE|DEVICE_LEASE)/.test(failureCode(e));
}

/** Phones handed back before their evidence was pulled: the next point on one waits for this. */
const phoneTails = new Map<string, Promise<unknown>>();

/**
 * The latest attempts and rejected searches, kept in memory for the System health summary (one
 * small record a minute instead of every admin page reading the whole lists); loaded from Redis at
 * start so a restart keeps the history.
 */
const recentTimings: RunTiming[] = [];
const recentRefused: RefusedRun[] = [];
const remember = <T,>(list: T[], x: T, keep: number) => {
  list.push(x);
  if (list.length > keep) list.splice(0, list.length - keep);
};
async function loadRunLog() {
  const [t, r] = await Promise.all([redis().lrange(TIMINGS_KEY, 0, -1), redis().lrange(REFUSED_KEY, 0, -1)]);
  // Redis holds them newest first; memory oldest first. Anything noted meanwhile stays last.
  recentTimings.unshift(...parseEntries<RunTiming>(t).reverse());
  recentRefused.unshift(...parseEntries<RefusedRun>(r).reverse());
  recentTimings.splice(0, Math.max(0, recentTimings.length - TIMINGS_KEEP));
  recentRefused.splice(0, Math.max(0, recentRefused.length - REFUSED_KEEP));
}

type PinWithScan = NonNullable<Awaited<ReturnType<typeof db.gridPin.findUnique<{ where: { id: string }; include: { scan: true } }>>>>;

/** A search that ran and was rejected: listed (newest first) for the admin page, with its video and bundle. */
async function noteRefused(pin: PinWithScan, d: LeasedDevice, e: unknown, attempt: number, start: number) {
  const ev = evidenceOf(e);
  const entry = refusedRun({
    pinId: pin.id,
    scanId: pin.scanId,
    point: `${pin.rowIdx + 1},${pin.colIdx + 1}`,
    keyword: pin.scan.keyword,
    phone: d.imageId,
    model: d.hardwareModel ?? null,
    attempt,
    kind: failureKind(e),
    message: e instanceof Error ? e.message : String(e),
    template: ev?.template ?? null,
    locationPath: ev?.locationPath ?? null,
    video: ev?.video ?? null,
    bundle: ev?.bundle ?? null,
    seconds: Math.round((Date.now() - start) / 1000),
  });
  remember(recentRefused, entry, REFUSED_KEEP);
  await redis().multi().lpush(REFUSED_KEY, JSON.stringify(entry)).ltrim(REFUSED_KEY, 0, REFUSED_KEEP - 1).exec();
  console.warn('[refused]', entry.kind, '· point', entry.point, 'of scan', pin.scanId, 'on', d.imageId, '· attempt', attempt, '· evidence:', [entry.video && 'video', entry.bundle && 'bundle'].filter(Boolean).join(' + ') || 'none');
}

/** Where this attempt's time went: one log line, and a list for the admin page. */
async function noteTiming(pin: PinWithScan, imageId: string, start: number, marks: Marks, error: unknown) {
  const t = stageSeconds(start, marks, Date.now());
  const entry: RunTiming = { ...t, at: new Date().toISOString(), pinId: pin.id, phone: imageId, ok: !error, kind: error ? failureKind(error) : null, searched: Boolean(error) && searched(error) };
  remember(recentTimings, entry, TIMINGS_KEEP);
  console.log('[timing] point', `${pin.rowIdx + 1},${pin.colIdx + 1}`, 'on', imageId, error ? 'failed (' + entry.kind + ')' : 'ok', '·', timingLine(t));
  await redis().multi().lpush(TIMINGS_KEY, JSON.stringify(entry)).ltrim(TIMINGS_KEY, 0, TIMINGS_KEEP - 1).exec();
}

/**
 * A rest after every search on a phone (SEARCH_GAP_SECONDS, randomised); never shortens a longer one.
 * A shorter gap protects itself: after a captcha that phone rests the safe gap
 * (SEARCH_GAP_SAFE_SECONDS, default 120 s) for six hours, and two captchas within an hour
 * anywhere put the whole fleet back on the safe gap for six hours.
 */
async function restPhone(imageId: string) {
  // An admin can change the pause from the Device fleet page; it applies within about 15 seconds.
  let base = (await getSettings()).searchGapSeconds;
  const safe = Number(process.env.SEARCH_GAP_SAFE_SECONDS ?? 120);
  if (safe > base && (await redis().exists(`stakeout:gapsafe:${imageId}`, 'stakeout:gapsafe:all').catch(() => 0)))
    base = safe;
  if (!(base > 0)) return;
  const until = new Date(Date.now() + base * 1000 * (0.8 + Math.random() * 0.6));
  await db.devicePool.updateMany({ where: { imageId, cooldownUntil: { lt: until } }, data: { cooldownUntil: until } }).catch(() => {});
}
/** A captcha: this phone (and, past two in an hour, every phone) goes back to the safe gap for six hours. */
async function noteCaptcha(imageId: string) {
  const safe = Number(process.env.SEARCH_GAP_SAFE_SECONDS ?? 120);
  await redis().set(`stakeout:gapsafe:${imageId}`, '1', 'EX', 6 * 3600).catch(() => {});
  const n = await redis().incr('stakeout:captchas:lasthour').catch(() => 0);
  if (n === 1) await redis().expire('stakeout:captchas:lasthour', 3600).catch(() => {});
  if (n >= 2) await redis().set('stakeout:gapsafe:all', '1', 'EX', 6 * 3600).catch(() => {});
  const day = new Date().toISOString().slice(0, 10);
  await redis().incr('stakeout:captchas:' + day).catch(() => {});
  await redis().expire('stakeout:captchas:' + day, 30 * 86400).catch(() => {});
  console.warn(
    `[captcha] ${imageId}: back to the ${safe}s gap for 6 h` +
      (n >= 2 ? ` · ${n} captchas this hour, the whole fleet is on the safe gap for 6 h` : '') +
      ` (gap now ${process.env.SEARCH_GAP_SECONDS ?? 120}s)`,
  );
}

/**
 * Data used hour by hour (Redis hash stakeout:traffic:hours, three days kept): the first reading
 * of each hour is saved, and an hour's use is the change to the next hour's. Each finished hour
 * is logged once with the searches that started in it (and completed), so data per search can be watched.
 */
let trafficHours: TrafficHour[] = [];
let trafficHourLogged = '';
let trafficHourAt = 0;
async function noteTrafficHour() {
  // As often as the packages are read (every 10 minutes), not every minute.
  if ((!traffic && !mobileTraffic) || Date.now() - trafficHourAt < 9 * 60000) return;
  trafficHourAt = Date.now();
  const key = 'stakeout:traffic:hours';
  const hour = trafficHourKey(new Date());
  const reading: TrafficReading = { res: traffic?.usedBytes ?? null, mob: mobileTrafficFresh() ? mobileTraffic?.leftBytes ?? null : null };
  await redis().hsetnx(key, hour, JSON.stringify(reading));
  const raw = (await redis().hgetall(key)) as Record<string, string>;
  const readings: Record<string, TrafficReading> = {};
  for (const [h, v] of Object.entries(raw)) {
    if (h < trafficHourKey(new Date(Date.now() - 72 * 3600000))) {
      await redis().hdel(key, h).catch(() => 0);
      continue;
    }
    try {
      readings[h] = JSON.parse(v);
    } catch {}
  }
  const rows = await db.$queryRaw<{ hour: string; n: bigint }[]>`
    SELECT to_char(date_trunc('hour', "startedAt"), 'YYYY-MM-DD"T"HH24') AS hour, count(*) AS n
    FROM "GridPin" WHERE status = 'COMPLETED' AND "startedAt" > now() - interval '26 hours' AND "assignedDeviceId" IS NOT NULL GROUP BY 1`;
  trafficHours = trafficByHour(readings, Object.fromEntries(rows.map((r) => [r.hour, Number(r.n)]))).slice(-24);
  const last = trafficHours[trafficHours.length - 1];
  if (last && last.hour !== trafficHourLogged) {
    trafficHourLogged = last.hour;
    const gb = (b: number | null) => (b === null ? 'not known' : (b / 1e9).toFixed(2) + ' GB');
    console.log('[traffic]', last.hour + ':00 UTC, one hour: home internet', gb(last.residentialBytes) + ', mobile data', gb(last.mobileBytes) + ',', last.points, 'search(es)' + (last.bytesPerPoint !== null ? ', ' + Math.round(last.bytesPerPoint / 1e6) + ' MB per search' : ''));
  }
}

/**
 * What the admin page's "System health" card shows: written every minute, so a missing key or
 * template is visible there instead of only in the logs.
 */
let templatesReadAt = Date.now(),
  templatesReloadSeen = 0,
  trafficAt = 0,
  traffic: { limitBytes: number | null; usedBytes: number | null; leftBytes: number | null; todayBytes: number | null; expires: string | null; at: string } | null = null,
  mobileTrafficAt = 0,
  mobileTrafficError: string | null = null,
  mobileTraffic: { leftBytes: number | null; todayBytes: number | null; limitBytes: number | null; at: string } | null = null;
const mobileTrafficFresh = () => Boolean(mobileTraffic && Date.now() - Date.parse(mobileTraffic.at) <= 15 * 60000);

/**
 * Home internet can take an overflow point: the scan's town is set up on Proxy-Seller, its prepaid
 * package has room, and the town's lists are not marked down (that mark lapses 15 minutes after
 * the last failure, so the spill-over goes back to it on its own).
 */
const homeOverflowReady = async (scan: { proxyRegion: string | null }) =>
  // Off unless MOBILE_HOME_OVERFLOW=on: on 24 Nov 2026 its exits kept changing mid-search, and the
  // failed tries held the phones the 5G lines needed.
  // With the lines switched off there is nothing for it to hold phones from: it is used.
  (process.env.MOBILE_HOME_OVERFLOW === 'on' || !lanesOn()) && Boolean(scan.proxyRegion) && listsEnabled() && homeHasRoom(traffic) && !(await proxyOutageSince(scan.proxyRegion as string));

/**
 * How long a customer's mobile point waits for a place on an unlimited line before it goes out on
 * metered mobile data (MOBILE_OVERFLOW_WAIT_SECONDS, default 2 minutes; 0 sends it at once).
 */
/** How long a pocket test waits for a place on a 5G line before it goes out on the phone's idle proxy. */
const POCKET_LANE_WAIT_MS = Math.max(0, Number(process.env.POCKET_LANE_WAIT_SECONDS ?? 45) || 0) * 1000;
const METERED_WAIT_MS = Math.max(0, Number(process.env.MOBILE_OVERFLOW_WAIT_SECONDS ?? 120) || 0) * 1000;

const meteredOffKey = (state: string | null) => 'stakeout:meteredoff:' + (state || 'US');
const meteredRefused = async (state: string | null) => Boolean(await redis().exists(meteredOffKey(state)).catch(() => 0));
async function noteMeteredRefused(state: string | null) {
  const first = await redis().set(meteredOffKey(state), new Date().toISOString(), 'EX', 1200, 'NX').catch(() => null);
  if (first) console.warn('[lane] metered mobile data has no usable exit for', state || 'US', '- its points wait for a 5G line for 20 minutes');
}

/** Metered mobile data can take an overflow point: set up, and more than half a GB left (or not read yet). */
const overflowReady = () => Boolean(mobileProvider()) && (mobileTraffic?.leftBytes == null || mobileTraffic.leftBytes > 0.5e9);

async function openProxyOutages() {
  const open = await db.gridScan.findMany({
    where: { status: { in: ['QUEUED', 'RUNNING'] } },
    select: { proxyRegion: true, stateCode: true, network: true },
    distinct: ['proxyRegion', 'stateCode', 'network'],
  });
  // A mix can be held up on either network.
  const keys = [...new Set(open.flatMap((s) => (s.network === 'mix' ? (['residential', 'mobile'] as const).map((network) => outageKey({ ...s, network })) : [outageKey(s)])).filter((k): k is string => Boolean(k)))];
  const down: { region: string; since: string }[] = [];
  for (const key of keys) {
    const since = await proxyOutageSince(key);
    if (since) down.push({ region: key, since });
  }
  return down;
}

async function reportHealth() {
  // Consume one short-lived operator request across the fleet. Keep normal
  // health reports independent of slow or unavailable proxy gateways.
  if (mobileProvider() === 'voidmob') {
    const market = await redis().getdel('stakeout:voidmob:check-city').catch(() => null);
    if (market) void checkVoidmob(market, duoplusPost)
      .then(result => console.info('[voidmob-check]', result))
      .catch(() => console.warn('[voidmob-check] unavailable'));
  }
  // Templates are re-read when an admin asks (stakeout:templates:reload) and every 10 minutes
  // anyway, so importing a template into DuoPlus never needs a worker restart.
  const asked = Number((await redis().get('stakeout:templates:reload').catch(() => null)) ?? 0);
  if (asked > templatesReloadSeen || Date.now() - templatesReadAt > 10 * 60000) {
    templatesReloadSeen = Math.max(asked, templatesReloadSeen);
    clearTemplateCache();
    templatesReadAt = Date.now();
  }
  // Proxy traffic, every 10 minutes (the API is rate-limited): the day's first reading is kept, so
  // "used today" is the difference.
  // Mobile data left on the VoidMob package, every 10 minutes (VOIDMOB_API_KEY + VOIDMOB_PROXY_ID).
  if (process.env.VOIDMOB_API_KEY && process.env.VOIDMOB_PROXY_ID && Date.now() - mobileTrafficAt > (mobileTrafficError ? 120000 : 10 * 60000)) {
    mobileTrafficAt = Date.now();
    try {
      const u = await voidmobUsage();
      if (!u) throw new Error('VOIDMOB_USAGE_INVALID_RESPONSE');
      mobileTraffic = { ...u, at: new Date().toISOString() };
      mobileTrafficError = null;
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      // Do not log URLs, headers, credentials or arbitrary response bodies.
      mobileTrafficError = /^VOIDMOB_USAGE_(?:HTTP_[0-9]{3}|INVALID_RESPONSE)$/.test(message) ? message : 'VOIDMOB_USAGE_REQUEST_FAILED';
      console.warn('[traffic] VoidMob package usage not refreshed:', mobileTrafficError);
    }
  }
  if (listsEnabled() && Date.now() - trafficAt > 10 * 60000) {
    trafficAt = Date.now();
    const p = await residentPackage().catch((e) => {
      console.warn('[traffic] home internet package not read:', (e as Error).message);
      return null;
    });
    if (p && p.usedBytes === null) console.warn('[traffic] home internet package read, but it gave no usage figure');
    if (p && p.usedBytes !== null) {
      const dayKey = 'stakeout:traffic:' + new Date().toISOString().slice(0, 10);
      await redis().set(dayKey, String(p.usedBytes), 'EX', 3 * 86400, 'NX').catch(() => {});
      const first = Number((await redis().get(dayKey).catch(() => null)) ?? p.usedBytes);
      traffic = { limitBytes: p.limitBytes, usedBytes: p.usedBytes, leftBytes: p.leftBytes, todayBytes: Math.max(0, p.usedBytes - first), expires: p.expires, at: new Date().toISOString() };
    }
  }
  await noteTrafficHour().catch((e) => console.warn('[traffic] hour not recorded:', (e as Error).message));
  const template = async (surface: 'chrome' | 'maps' | 'google' | 'apple' | 'conversation') => {
    const t = await rpaTemplate(surface).catch(() => null);
    const v = t?.vars.find((x) => x.key === 'template_version')?.value;
    return t ? { id: t.id, name: t.name, version: v == null || v === '' ? null : String(v), variables: t.vars.map((x) => x.key), keywordKey: t.keywordKey } : null;
  };
  const appleMode = appleCaptureMode();
  // Admins can inspect and re-read the saved DuoPlus template in every capture mode.
  const appleTemplate = await template('apple');
  // Include phones that power saving will wake for a scan. Use the same transport decision as
  // capturePoint, rather than requiring environment values whose defaults already support ADB.
  const applePhones = await db.devicePool.findMany({
    where: fleetWhere((await getSettings()).powerSave),
    select: { imageId: true, adbAddr: true },
  });
  const appleMaps = appleMapsReadiness(
    applePhones.some((d) => phoneInScope(d.imageId) && transportFor(d) === 'adb'),
    appleTemplate,
  );
  const conversationTemplate = process.env.DUOPLUS_RPA_TEMPLATE_CONVERSATION?.trim() ? await template('conversation') : null;
  const conversationReady = supportedConversationVersion(conversationTemplate?.version) && applePhones.some(d => phoneInScope(d.imageId) && transportFor(d) === 'adb');
  const mobileLow = trafficLow(mobileTraffic, Number(process.env.MOBILE_TRAFFIC_WARN_GB ?? 2));
  if (mobileLow && mobileTraffic) {
    // Metered mobile data (the overflow for the unlimited line) is running low: one email every 12 hours at most.
    const left = mobileTraffic.leftBytes === null ? 'an unknown amount' : (mobileTraffic.leftBytes / 1e9).toFixed(2) + ' GB';
    const fresh = await pushAlert('mobile-data-low', {
      subject: `Stakeout: VoidMob mobile data is low (${left} left)`,
      lines: [
        `VoidMob, the overflow for the unlimited mobile line, has ${left} left. Customer points overflow to it only while it has more than half a GB; after that they wait for the line, and new scans fall back to home internet when no line is connected.`,
        'Top it up in the VoidMob dashboard, on the package the worker uses (VOIDMOB_PROXY_ID).',
      ],
      path: '/admin/devices',
    }, 12 * 3600).catch(() => false);
    if (fresh) await nudgeAlerts().catch(() => {});
  }
  const health = {
    at: new Date().toISOString(),
    proxySellerKey: Boolean(process.env.PROXY_SELLER_API_KEY),
    searchGapSeconds: (await getSettings()).searchGapSeconds,
    templatesReadAt: new Date(templatesReadAt).toISOString(),
    traffic,
    // Data used hour by hour for the last day, with the searches finished in each hour.
    trafficHours,
    // Under PROXY_TRAFFIC_WARN_GB, or less than a day at today's pace: buy more before it runs out.
    trafficLow: trafficLow(traffic),
    // States whose proxies are all down right now, and since when (points there are waiting).
    proxyDown: await openProxyOutages(),
    // The proxy providers in use, in the order they are tried (PROXY_PROVIDERS).
    proxyProviders: proxyProviders(),
    // Mobile data scans need a VoidMob package (or the Decodo mobile login) on the worker.
    mobileData: Boolean(mobileProvider()) || lanesOn(),
    mobileLanes: laneNote() || null,
    // The lines are off and Proxy-Seller's prepaid home internet takes the points instead.
    homeFirst: !lanesOn() && listsEnabled() && homeHasRoom(traffic),
    // The lines are off and metered mobile data takes every run, an admin's own included.
    meteredForAll: !lanesOn() && overflowReady(),
    mobileProvider: mobileProvider(),
    // Where the VoidMob login comes from: "package prx_..." (read from VoidMob) or "VOIDMOB_USERNAME".
    mobileLogin: mobileProvider() === 'voidmob' ? voidmobLoginNote() || null : null,
    mobileTraffic,
    mobileTrafficStale: Boolean(process.env.VOIDMOB_API_KEY && process.env.VOIDMOB_PROXY_ID) && !mobileTrafficFresh(),
    mobileTrafficCheckedAt: mobileTrafficAt ? new Date(mobileTrafficAt).toISOString() : null,
    mobileTrafficError,
    // Under MOBILE_TRAFFIC_WARN_GB (2 GB unless set), or less than a day at today's pace.
    mobileTrafficLow: mobileLow,
    templates: { chrome: await template('chrome'), maps: await template('maps'), google: await template('google'), apple: appleTemplate },
    conversation: { ready: conversationReady, rerunPins: true, labMemberScans: conversationReady && conversationTemplate?.version === FINAL_XML_VERSION, version: conversationTemplate?.version ?? null, scope: 'bounded-grid', supportedPointCounts: PAID_CONVERSATION_COUNTS },
    appleMaps: {
      ...appleMaps,
      captureMode: appleMode ?? 'unsupported',
      adminResidentialComparison: appleMode === 'adb_chrome',
      browserPackage: appleMode === 'adb_chrome' ? 'com.android.chrome' : appleMode ? 'org.mozilla.focus' : null,
      captureRunner: appleMode === 'adb_chrome' ? APPLE_CHROME_RUNNER : appleMode === 'adb_focus' ? APPLE_FOCUS_RUNNER : null,
    },
    // DuoPlus allows about one request a second for the whole account: how busy that line is.
    duoplus: duoplusSlotStats(),
    // Where the time goes in a search, and what was rejected (admin page).
    runs: {
      timing2h: timingSummary(recentTimings, Date.now() - 2 * 3600000),
      timing6h: timingSummary(recentTimings, Date.now() - 6 * 3600000),
      refused1h: refusedSummary(recentRefused, Date.now() - 3600000),
      refused24h: refusedSummary(recentRefused, Date.now() - 86400000),
    },
    // Auto-paused phones are resumed on probation after this many minutes, this many times a day.
    autoResume: autoResumeSettings(),
    // Throughput: phones ready at the last fleet check, and how many points run at once.
    phonesReady: readyPhoneCount(),
    concurrency: deviceWorker.concurrency,
    // Power saving: phones on, points waiting, and when the phones will be switched off.
    power: powerReport(),
    // Idle proxies (IDLE_PROXY_GROUP): how many phones have one and are on it now.
    idleProxies: idleProxyReport(),
    concurrencyCeiling: targetConcurrency(readyPhoneCount(), process.env.MOBILE_CONCURRENCY).capped ? Number(process.env.MOBILE_CONCURRENCY) : null,
    proxyLists: await db.proxyList.count(),
    // How long the longest-idle list has gone unused. A list no open scan needs is deleted after
    // 3 minutes, so with no scan open only a list idle for much longer than that is a problem.
    proxyListIdleSeconds: await db.proxyList
      .aggregate({ _min: { lastUsedAt: true } })
      .then((r) => (r._min.lastUsedAt ? Math.round((Date.now() - r._min.lastUsedAt.getTime()) / 1000) : 0)),
    openScans: await db.gridScan.count({ where: { status: { in: ['QUEUED', 'RUNNING'] } } }),
    pointsWithoutInsights: Number(
      (await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "GridPin" WHERE status = 'COMPLETED' AND insights IS NULL AND "dumpsTarUrl" IS NOT NULL`)[0]?.n ?? 0,
    ),
  };
  lastHealth = health;
  // Work in sight (a scan open, a proxy list still rented): the worker stays fully awake.
  if (health.openScans || health.proxyLists) lastBusy = Date.now();
  await redis().set('stakeout:health', JSON.stringify(health), 'EX', 900);
}

/** Resting: the last report again with the time now, read from memory (the database is left asleep). */
async function reportResting() {
  if (lastHealth) await redis().set('stakeout:health', JSON.stringify({ ...lastHealth, at: new Date().toISOString(), resting: true }), 'EX', 900);
}

/**
 * Runs one point at a time per ready phone, so a phone added to (or lost from) the fleet changes
 * the throughput by itself. Points already running are not interrupted when the number drops.
 */
function followFleet() {
  const ready = readyPhoneCount();
  const { n, capped } = targetConcurrency(ready, process.env.MOBILE_CONCURRENCY);
  if (n === deviceWorker.concurrency) return;
  const was = deviceWorker.concurrency;
  deviceWorker.concurrency = n;
  console.log(`[fleet] running up to ${n} point(s) at once (was ${was}) · ${ready ?? '?'} phone(s) ready` + (capped ? ` · held down by MOBILE_CONCURRENCY=${process.env.MOBILE_CONCURRENCY}` : ''));
}

let lastWhitelistFix = 0;
let lastHealth: Record<string, unknown> | null = null;
// Resting (see @stakeout/core/wake): after IDLE_AFTER_MINUTES with nothing open, the database is
// asked only every IDLE_DB_MINUTES, until a wake-up call or a look-in finds work.
let lastBusy = Date.now(),
  lastFull = 0,
  lastRestReport = 0,
  resting = false;
let lastFreeRescans = 0;
const IDLE_AFTER_MS = Number(process.env.IDLE_AFTER_MINUTES ?? 15) * 60000,
  IDLE_EVERY_MS = Number(process.env.IDLE_DB_MINUTES ?? 20) * 60000;
let busy = false,
  lastRepair = Date.now(),
  lastProxyRelease = 0,
  lastInsightsBackfill = Date.now(),
  lastFleetSync = 0,
  lastPowerLook = 0,
  fleetSyncRunning = false;

/** Bring the next fleet sync forward to ~30 s from now (at most once a minute). */
function syncSoon() {
  const every = Number(process.env.FLEET_SYNC_MINUTES ?? 5) * 60000;
  if (Date.now() - lastFleetSync > 60000) lastFleetSync = Math.min(lastFleetSync, Date.now() - every + 30000);
}

// Scan-finished webhooks: sent, or tried again later (a resting worker wakes for a retry that is due).
let webhooksBusy = false;
function sendWebhooks() {
  if (webhooksBusy) return;
  webhooksBusy = true;
  void sendDueWebhooks()
    .then(async (tried) => {
      if (!tried) return;
      const h = await nextWebhookDue();
      if (h) nextDue = Math.min(nextDue, h.getTime());
    })
    .catch((e) => console.warn('[webhook] send skipped:', (e as Error).message))
    .finally(() => { webhooksBusy = false; });
}

let startupRestartsDone = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    // First tick only, before any phone is leased: phones left stuck on ADB are restarted.
    if (!startupRestartsDone) {
      startupRestartsDone = true;
      await restartStuckAtStart().catch((e) => console.warn('[duoplus] start-up restarts skipped:', (e as Error).message));
    }
    // The midnight restart of every phone (checked once a minute, even while resting).
    await nightlyRestartTick().catch((e) => console.warn('[restart] nightly skipped:', (e as Error).message));
    if (mayRest(Date.now(), lastBusy, lastFull, IDLE_AFTER_MS, IDLE_EVERY_MS) && Date.now() < nextDue) {
      if (!resting) console.log(`[rest] nothing open for ${Math.round(IDLE_AFTER_MS / 60000)} min: the database is left alone, looked at every ${Math.round(IDLE_EVERY_MS / 60000)} min or on a wake-up call`);
      resting = true;
      if (Date.now() - lastRestReport > 60000) {
        lastRestReport = Date.now();
        await reportResting().catch(() => {});
      }
      return;
    }
    if (resting && Date.now() - lastBusy <= IDLE_AFTER_MS) console.log('[rest] awake again');
    if (Date.now() - lastBusy <= IDLE_AFTER_MS) resting = false;
    lastFull = Date.now();
    await dispatch();
    // Scan-finished webhooks that are due (Scale and up), sent beside this loop so a slow address never holds up scans.
    sendWebhooks();
    // Every 10 minutes: free re-runs of first audits that are due, and when the next scheduled work is.
    if (Date.now() - lastFreeRescans > 10 * 60000 || Date.now() >= nextDue) {
      lastFreeRescans = Date.now();
      const started = await startFreeRescans().catch((e) => (console.warn('[free-rescan] skipped:', (e as Error).message), 0));
      if (started) { lastBusy = Date.now(); console.log('[free-rescan] started', started); }
      await readNextDue().catch(() => {});
    }
    // Every 30 minutes: points still without insights get them from their stored bundles.
    if (Date.now() - lastInsightsBackfill > 30 * 60000) {
      lastInsightsBackfill = Date.now();
      void backfillInsights().catch((e) => console.warn('[insights] backfill skipped:', (e as Error).message));
      void backfillPackRanks().catch((e) => console.warn('[rank] re-read skipped:', (e as Error).message));
    }
    // Once a minute: proxy lists no open scan needs are deleted (nothing can stay on paid bandwidth).
    if (Date.now() - lastProxyRelease > 60000) {
      lastProxyRelease = Date.now();
      await releaseIdleProxyLists().catch((e) => console.warn('[proxy] release skipped:', (e as Error).message));
      await autoResumePhones().catch((e) => console.warn('[duoplus] auto-resume skipped:', (e as Error).message));
      await reportHealth().catch((e) => console.warn('[health] not reported:', (e as Error).message));
    }
    if (Date.now() - lastRepair > 300000) {
      lastRepair = Date.now();
      await reconcile();
    }
    // Power saving (admin setting): phones start when points are waiting and stop when the queue
    // has been empty for a while. A change in what is on brings the fleet check forward.
    if (Date.now() - lastPowerLook > 30000) {
      lastPowerLook = Date.now();
      const changed = await powerTick().catch((e) => (console.warn('[power] skipped:', (e as Error).message), false));
      if (changed) lastFleetSync = 0;
      // A free phone moves to its own idle proxy (IDLE_PROXY_GROUP), whatever the others are doing.
      await idleProxyTick((id) => phoneTails.has(id)).catch((e) => console.warn('[idle] skipped:', (e as Error).message));
    }
    // Picks up newly rented phones (and bootstraps them) without an admin click.
    // Runs in the background so bootstrapping new phones never delays dispatch.
    if (!fleetSyncRunning && Date.now() - lastFleetSync > Number(process.env.FLEET_SYNC_MINUTES ?? 5) * 60000) {
      lastFleetSync = Date.now();
      fleetSyncRunning = true;
      void syncDuoPlusDevicePool().finally(() => {
        fleetSyncRunning = false;
        followFleet();
      });
    }
  } catch (e) {
    console.error('Dispatch will retry', formatErr(e));
  } finally {
    busy = false;
  }
}

const timer = setInterval(tick, 10000);
void tick();
// A wake-up call from the website (new scan, re-run, admin action): awake at once.
const wakeConnection = createRedisClient('wake');
void wakeConnection.subscribe(WAKE_CHANNEL).catch((e) => console.warn('[rest] wake-up calls not heard:', (e as Error).message));
wakeConnection.on('message', (_channel, reason) => {
  if (resting) console.log('[rest] wake-up call:', reason);
  lastBusy = Date.now();
  void tick();
});

/**
 * A restart (SIGTERM, on every deploy): nothing new is started, the points that are running are
 * allowed to finish, and then the worker leaves. The new worker is already up and takes the rest
 * of the queue. If the points are still running when the time is up, their phones are moved to
 * their idle proxies and let go first, so nothing is left running up paid data.
 */
async function close() {
  if (closing) return;
  closing = true;
  clearInterval(timer);
  clearInterval(forecastTimer);
  clearInterval(recordingTimer);
  const running = held.size;
  console.log('[stop] asked to stop:', running, 'point(s) running; they get up to', Math.round(DRAIN_MS / 60000), 'minutes to finish, nothing new is started');
  const finished = Promise.all([closeIndex(), deviceWorker.close(), cronWorker.close(), forecastWorker.close(), officeWorker.then((worker) => worker?.close())]).then(() => true);
  const inTime = await Promise.race([finished, new Promise<boolean>((r) => setTimeout(() => r(false), DRAIN_MS))]).catch(() => false);
  if (inTime) {
    // Evidence still being pulled from phones already handed back.
    await Promise.race([Promise.allSettled([...phoneTails.values()]), new Promise((r) => setTimeout(r, 60000))]);
    console.log('[stop] every running point finished; leaving');
  } else {
    const phones = [...held.keys()];
    const moved = await forceIdle(phones).catch(() => 0);
    for (const d of held.values()) await d.release().catch(() => {});
    console.warn('[stop] out of time with', phones.length, 'point(s) still running:', moved, 'phone(s) moved to their idle proxies and let go; those points go back in the queue');
    await Promise.race([deviceWorker.close(true), new Promise((r) => setTimeout(r, 5000))]).catch(() => {});
  }
  await Promise.race([shutDown(), new Promise((r) => setTimeout(r, 10000))]).catch(() => {});
  process.exit(0);
}

async function shutDown() {
  await Promise.all([pins.close(), schedules.close(), closeForecastQueue()]);
  await Promise.allSettled([
    queueConnection.quit(),
    wakeConnection.quit(),
    deviceWorkerConnection.quit(),
    cronWorkerConnection.quit(),
    forecastWorkerConnection.quit(),
  ]);
  await db.$disconnect();
}

process.once('SIGINT', () => void close());
process.once('SIGTERM', () => void close());
console.info(
  `Stakeout Telemetry Engine online · target=${redactRedisUrl()} · stakeout-pins + stakeout-recurring-schedules`,
);
// Mobile lanes: said at start, with a live check of each port (which address it comes out of).
if (lanesOn()) {
  console.info('[lane] mobile points use', laneConfigs().length, 'lane(s):', laneNote());
  for (const l of laneConfigs())
    void laneExit(l).then((ip) => (ip ? console.info('[lane]', l.n, 'answers: comes out of', ip) : console.error('[lane]', l.n, 'DOES NOT ANSWER: check MOBILE_LANE_' + l.n + '_HOST / _PORT / _USER / _PASSWORD / _PROTOCOL')));
}
// Points finished before per-point insights existed get them once, from their stored bundles.
setTimeout(() => {
  backfillInsights().catch((e) => console.error('[insights] backfill skipped:', (e as Error).message));
  backfillPackRanks().catch((e) => console.error('[rank] re-read skipped:', (e as Error).message));
}, 60_000);
// Stored files: what R2 holds and what nothing points at any more, once in 20 hours (looked at
// hourly). Report only, unless R2_CLEANUP=delete.
setTimeout(() => void r2DryRunDaily(), 240_000);
// A one-off look inside stored evidence (EVIDENCE_PEEK), written to the database.
setTimeout(() => void evidencePeek().catch((e) => console.warn('[peek] skipped:', (e as Error).message)), 20_000);
setTimeout(() => void rerankScans().catch((e) => console.warn('[rerank] skipped:', (e as Error).message)), 30_000);
// Points whose AI Overview page read is kept get their capture rebuilt with the current rules, from
// the stored files (no search run): admin data only.
setTimeout(() => void replayAioCaptures().catch((e) => console.warn('[aio-replay] skipped:', (e as Error).message)), 45_000);
// Every point with an AI Overview read again by the four flags from what it kept: a dry run (nothing
// on the points changes; what would, and why, goes to the Kept table), once per capture version.
setTimeout(() => void aioBackfill().catch((e) => console.warn('[aio-backfill] skipped:', (e as Error).message)), 120_000);
// Points saved while the reader skipped or could not read something, put right once from their own files.
setTimeout(() => void repairSavedPoints(() => closing).catch((e) => console.warn('[repair] stopped:', (e as Error).message)), 180_000);
// Scans made without the Google ID their business was saved with: given it, and their ranks kept to that listing.
setTimeout(() => void fillKnownIds()
  .then((n) => { if (n.saved + n.scans) console.log(`[google-id] put on ${n.scans} scan(s) and ${n.saved} saved business(es); ${n.ranks} rank(s) moved to the listing itself`); })
  .catch((e) => console.warn('[google-id] skipped:', (e as Error).message)), 90_000);
// A one-off: a scan run again around a different centre (RESCAN).
setTimeout(() => void rescanAt().catch((e) => console.warn('[rescan] not started:', (e as Error).message)), 25_000);
// What the phones themselves recorded about their data use (the last hours, by app): logged once.
setTimeout(() => void logDataHistory().catch((e) => console.warn('[data-history] skipped:', (e as Error).message)), 150_000);
setInterval(() => void r2DryRunDaily(), 3600_000);
void loadRunLog().catch((e) => console.warn('[runs] history not loaded:', (e as Error).message));
if ((process.env.SEARCH_MODE ?? '').toLowerCase() === 'rpa') {
  console.info('[rpa] SEARCH_MODE=rpa: the search step runs your DuoPlus RPA template');
  void describeRpaTemplates();
  // Which VoidMob login mobile points will use (logged by voidmobLogin when read from VoidMob).
  if (mobileProvider() === 'voidmob')
    void voidmobLogin()
      .then((l) => l.from === 'VOIDMOB_USERNAME' && console.log('[voidmob] mobile login: VOIDMOB_USERNAME (set VOIDMOB_API_KEY and VOIDMOB_PROXY_ID to use a package\'s own login)'))
      .catch((e) => console.warn('[voidmob]', e instanceof Error ? e.message : String(e)));
}

// Recover jobs after a deploy. Honor the existing idle worker cadence.
setTimeout(kickIndex, 12000);
const recordingTimer=setInterval(()=>{if(Date.now()-lastBusy<600000)kickIndex()},60000);
