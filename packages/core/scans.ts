import { isUk } from './ukPlaces';
import { randomBytes } from 'node:crypto';
import { CONVERSATION_SURFACE, conversationRetryKey } from './conversationCapture';
import { conversationRetryAmount, conversationRetryRefundReason, labConversationScanHold } from './conversationRerunBilling';
import { conversationPilotCount, paidConversationCount } from './conversationPilot';
import { scanNumbers } from './scanNumbers';
import { otherListingRanks } from './googleListing';
import { db, Prisma } from '@stakeout/db';
import {
  buildGrid,
  campaignId,
  InputError,
  parseSpec,
  scheduleCron,
  type ScanSpec,
} from './grid';
import { ispForPin } from './proxyGeo';
import { RERUN_MARKER, CONVERSATION_RERUN_PENDING, finishedBefore, keepResult, rerunCharge, rerunIsp } from './rerun';
import { nudgeAlerts, pushAlert, scanAlert, nudgePocket } from './alerts';
import { creditsPerPoint, getSettings } from './settings';
import { chooseNetwork } from './networkChoice';
import { queueScanWebhook } from './webhooks';
import { mobileOverflowTown } from './overflowTown';
import { pointPrice, scanCost } from './network';
import { speedFactor, type Speed } from './speed';
import { recordOfficeScanFinalized } from './officeScanEvents';
import { enqueueScanForecast } from './forecastQueue';

/** A member launch key is bound to its confirmed settings and price. Replaying cannot create another charge. */
export async function findLabConversationReplay(client: Pick<Prisma.TransactionClient,'gridScan'>, userId: string, prefix: string, key: string) {
  const prior = await client.gridScan.findFirst({
    where: {userId, targetType: CONVERSATION_SURFACE, requestKey: {startsWith: prefix}},
  });
  if (prior && prior.requestKey !== key) throw new InputError('This launch key was already used for different scan settings.', 409);
  return prior;
}

export async function createScan(
  userId: string,
  s: ScanSpec,
  key: string,
  lead?: { email: string; holdForEmail?: boolean },
  templatePins?: ReturnType<typeof buildGrid>,
  opts?: {
    free?: boolean;
    /** Only the member Conversation Loop launcher may issue this paid, capped dispatch. */
    labConversation?: {credits: number; requestPrefix: string; studio?: true};
    /** A repeating scan's own schedule (see fixedCron and schedulePlan), in place of the usual hour. */
    cron?: string;
    /** Scan Now (first in line) or scheduled (behind Scan Now), one phone session a grid point either way. Scan Now when not given. */
    speed?: Speed;
    /** A scheduled scan waits until then. */
    runAt?: Date;
    /** A first $5 audit: when its free re-run is due. */
    freeRescanAt?: Date;
    /** A Live 5G Proof audit: its points run on the unlimited 5G lines only. */
    laneOnly?: boolean;
  },
) {
  const prior = await db.gridScan.findUnique({ where: { requestKey: key } });
  if (prior) {
    if (prior.userId !== userId || prior.campaignId !== campaignId(userId, s))
      throw new InputError(
        'Request key already used for a different scan.',
        409,
      );
    return prior;
  }
  const pins = templatePins ?? buildGrid(s),
    // The grid's centre point; a grid with skipped points still has it (it can never be skipped).
    mid = (s.gridSize - 1) / 2,
    middle = (s.targetType === CONVERSATION_SURFACE ? pins.find((p) => p.lat === s.centerLat && p.lng === s.centerLng) : undefined)
      ?? pins.find((p) => p.rowIdx === mid && p.colIdx === mid) ?? pins[Math.floor((pins.length - 1) / 2)];
  // UK scans are being tried out: an admin's own, on mobile Chrome, however the scan is started.
  if (pins.some((p) => isUk(p.stateCode))) {
    const owner = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (owner?.role !== 'ADMIN') throw new InputError('Scans run in the United States only for now.');
    if (s.targetType !== 'mobile_chrome' || s.network === 'residential') throw new InputError('UK scans run on Google Chrome over mobile data only.');
    if (pins.some((p) => !isUk(p.stateCode))) throw new InputError('Part of this grid is outside the UK. Move it or choose a smaller one.');
  }
  // One phone session per grid point, Scan Now or scheduled; a mobile-data point costs the admin
  // setting's price (1 by default). AI Overview tracking is part of every Chrome scan, not an add-on.
  const speed: Speed = opts?.speed === 'scheduled' ? 'scheduled' : 'now';
  const lab = opts?.labConversation;
  if (lab) {
    if (s.targetType !== CONVERSATION_SURFACE || s.network !== 'mobile' || s.scheduleType !== 'once' || !templatePins || opts?.free || lead)
      throw new InputError('Invalid Lab conversation scan.');
    if (lab.studio) paidConversationCount(pins.length);
    else conversationPilotCount(pins.length);
  }
  const base = lab?.studio || s.network === 'residential' ? pins.length : scanCost(s.network, pins, creditsPerPoint('mobile', await getSettings(Boolean(lab))));
  const cost = lead || opts?.free ? 0 : base * speedFactor(speed);
  if (lab && (cost <= 0 || cost !== lab.credits))
    throw new InputError('The scan price changed. Refresh the credit total before starting.', 409);
  const waits = Boolean(opts?.runAt && opts.runAt.getTime() > Date.now() + 60000);
  try {
    return await db.$transaction(
      async (tx) => {
        if (s.targetType === CONVERSATION_SURFACE) {
          // Serialize admission with reruns even if proxy preparation outlives the Redis lease.
          await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
          const accepted = lab ? await findLabConversationReplay(tx, userId, lab.requestPrefix, key)
            : await tx.gridScan.findUnique({where: {requestKey: key}});
          if (accepted) return accepted;
          const active = await tx.gridScan.count({where: {userId, targetType: CONVERSATION_SURFACE, status: {in: ['QUEUED','SCHEDULED','RUNNING']}}});
          if (active) throw new InputError('A conversation scan is already running.', 409);
        }
        const scan = await tx.gridScan.create({
          data: {
            ...s,
            userId,
            requestKey: key,
            campaignId: campaignId(userId, s),
            leadEmail: lead?.email,
            // Teasers can be held until the lead confirms the inbox (released by /api/auth/verify).
            ...(lead?.holdForEmail ? { status: 'AWAITING_EMAIL' } : waits ? { status: 'SCHEDULED' } : {}),
            speed,
            runAt: opts?.runAt ?? null,
            freeRescanAt: opts?.freeRescanAt ?? null,
            laneOnly: opts?.laneOnly ?? false,
            shareToken: lead ? randomBytes(24).toString('hex') : null,
            scheduleCron: (s.scheduleType !== 'once' && opts?.cron) || scheduleCron(s.scheduleType),
            totalPins: pins.length,
            creditsCharged: cost,
            zip: middle.zip,
            city: middle.city,
            stateCode: middle.stateCode,
            // Each grid point gets a fixed ISP; mixed grids spread the chosen ISPs.
            pins: {
              create: pins.map((pin) => ({
                ...pin,
                isp: ispForPin(s.ispMode, s.isps, pin.rowIdx, pin.colIdx, s.gridSize),
              })),
            },
          },
        });
        if (cost) {
          const debit = await tx.user.updateMany({
            where: { id: userId, creditBalance: { gte: cost } },
            data: { creditBalance: { decrement: cost } },
          });
          if (debit.count !== 1)
            throw new InputError('Not enough phone sessions for this scan.', 402);
          await tx.creditLedger.create({
            data: lab ? labConversationScanHold(scan.id, userId, cost) : {
              userId,
              amount: -cost,
              reason: key.startsWith('cron:') ? 'RECURRING_HOLD' : 'SCAN_HOLD',
              scanId: scan.id,
            },
          });
        }
        return scan;
      },
      { timeout: 20000 },
    );
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === 'P2002'
    ) {
      const existing = await db.gridScan.findUnique({
        where: { requestKey: key },
      });
      if (
        existing &&
        existing.campaignId === campaignId(userId, s) &&
        existing.userId === userId
      )
        return existing;
      if (existing)
        throw new InputError(
          'Request key already used for a different scan.',
          409,
        );
    }
    throw e;
  }
}

export async function settlePin(
  pinId: string,
  result: { data: Prisma.GridPinUpdateManyMutationInput } | { error: string },
  fence?: { conversationRetryKey: string | null },
) {
  // Set when this point was the scan's last: the scan it finished.
  let finished: string | null = null;
  await db.$transaction(
    async (tx) => {
      const pendingStatus = fence?.conversationRetryKey ? CONVERSATION_RERUN_PENDING : 'PENDING';
      if (fence) {
        // Lock the generation being settled. A delayed callback from an earlier phone
        // attempt must not count, overwrite evidence, or refund a newly reopened point.
        const generation = await tx.$queryRaw<{ id:string }[]>`
          SELECT id FROM "GridPin" WHERE id = ${pinId} AND status = ${pendingStatus}
          AND (insights #>> '{conversation,retryKey}') IS NOT DISTINCT FROM ${fence.conversationRetryKey}::text
          FOR UPDATE`;
        if (!generation.length) return;
      }
      const pin = await tx.gridPin.findUniqueOrThrow({
        where: { id: pinId },
        include: { scan: true },
      });
      const failed = 'error' in result;
      // A finished point an admin searched again keeps its earlier result when the new search fails.
      const kept = failed ? finishedBefore(pin.proxyMeta) : null;
      const retryKey = pin.scan.targetType===CONVERSATION_SURFACE ? conversationRetryKey(pin.insights) : null;
      if (pin.status!==pendingStatus || (retryKey && fence?.conversationRetryKey!==retryKey)) return;
      // A failed point gives back what it cost (in a mixed network, mobile and home-internet points differ).
      // A point re-run at no charge kept its first refund, so failing again gives nothing back twice.
      const refund = !failed || kept || pin.isRefunded
        ? 0
        : retryKey ? await conversationRetryAmount(tx,pin.scanId,pin.id,pin.scan.userId,retryKey)
        : pin.scan.network === 'mix'
          ? pointPrice(pin.scan, await tx.gridPin.findMany({ where: { scanId: pin.scanId }, select: { rowIdx: true, colIdx: true } }))(pin)
          : pin.scan.creditsCharged / pin.scan.totalPins;
      const update = await tx.gridPin.updateMany({
        where: { id: pinId, status: pendingStatus },
        data: failed && kept
          ? (keepResult(pin.proxyMeta, kept, result.error) as Prisma.GridPinUpdateManyMutationInput)
          : failed
          ? {
              status: 'FAILED',
              lastError: result.error.slice(0, 200),
              isRefunded: refund > 0 || pin.isRefunded,
            }
          : { ...result.data, status: 'COMPLETED' },
      });
      if (!update.count) return;
      const scan = await tx.gridScan.update({
        where: { id: pin.scanId },
        data: failed && !kept
          ? {
              failedPins: { increment: 1 },
              creditsRefunded: { increment: refund },
            }
          : { completedPins: { increment: 1 } },
      });
      if (refund) {
        await tx.creditLedger.create({
          data: {
            userId: scan.userId,
            amount: refund,
            reason: retryKey ? conversationRetryRefundReason(retryKey) : 'PIN_REFUND',
            pinId,
            scanId: scan.id,
          },
        });
        await tx.user.update({
          where: { id: scan.userId },
          data: { creditBalance: { increment: refund } },
        });
      }
      if (scan.completedPins + scan.failedPins === scan.totalPins) {
        if (scan.targetType === CONVERSATION_SURFACE) {
          // These are receipt states, not local-rank/AI-citation measurements. No Office
          // outcome or standard scan webhook is generated for the admin canary.
          await tx.gridScan.update({ where: { id: scan.id }, data: {
            completedAt: new Date(), status: scan.failedPins ? (scan.completedPins ? 'PARTIAL' : 'FAILED') : 'COMPLETED',
            arp: null, atrp: null, solv: null, aioTriggerRate: null, aioCitationRate: null,
          } });
          return;
        }
        const completed = await tx.gridPin.findMany({
          where: { scanId: scan.id, status: 'COMPLETED' },
          select: {
            id: true,
            rankFound: true,
            topCompetitors: true,
            hasAiOverview: true,
            targetCitedInAi: true,
            proxyMeta: true,
            insights: true,
            updatedAt: true,
          },
        });
        // A scan made for one Google listing is about that one: another shop of the business that was
        // ranked in its place, on a page the listing was not on, is not its rank.
        if (scan.targetKgmid)
          for (const fix of otherListingRanks(completed, scan.targetBusiness)) {
            const point = completed.find((p) => p.id === fix.id)!;
            await tx.gridPin.update({ where: { id: fix.id }, data: { ...fix.data, updatedAt: point.updatedAt } });
            Object.assign(point, fix.data);
          }
        const finalizedScan = await tx.gridScan.update({
          where: { id: scan.id },
          data: {
            ...scanNumbers(completed),
            completedAt: new Date(),
            status: !completed.length
              ? 'FAILED'
              : scan.failedPins
                ? 'PARTIAL'
                : 'COMPLETED',
          },
        });
        // The Office event and its dispatch intents commit with these exact terminal results.
        await recordOfficeScanFinalized(tx, finalizedScan);
        finished = scan.id;
      }
    },
    { timeout: 20000 },
  );
  if (finished) await enqueueScanForecast(finished).catch((e) => console.warn('[forecast] enqueue failed:', (e as Error).message));
  if (finished) await alertIfScanWentBadly(finished).catch((e) => console.warn('[alert] scan not checked:', (e as Error).message));
  // Scale and up: the scan's summary to the account's webhook address (sent by the worker, with retries).
  if (finished) await queueScanWebhook(finished).catch((e) => console.warn('[webhook] not queued:', (e as Error).message));  // A $1 pocket test: its buyer is emailed that the video is ready, or refunded when it failed.
  if (finished && (await db.gridScan.findUnique({ where: { id: finished }, select: { requestKey: true } }))?.requestKey?.startsWith('pocket:')) await nudgePocket();
}

/** A scan that finished with many points failed (not stopped by its owner): one email to the admins. */
async function alertIfScanWentBadly(scanId: string) {
  const s = await db.gridScan.findUnique({ where: { id: scanId }, select: { id: true, keyword: true, targetBusiness: true, totalPins: true, failedPins: true, status: true } });
  if (!s || !s.failedPins) return;
  const reasons = await db.$queryRaw<{ code: string; n: number }[]>`
    SELECT COALESCE(substring("lastError" from '^[A-Z][A-Z_0-9]+'), 'OTHER') AS code, count(*)::int AS n
    FROM "GridPin" WHERE "scanId" = ${scanId} AND status = 'FAILED' GROUP BY 1`;
  const alert = scanAlert(s, reasons);
  if (alert && (await pushAlert('scan:' + scanId, alert, 6 * 3600))) await nudgeAlerts();
}

/** A delivered BullMQ schedule occurrence is a single billable scan, even on replay. */
export async function cloneScheduledRun(
  templateScanId: string,
  occurrenceId: string,
) {
  const template = await db.gridScan.findUnique({
    where: { id: templateScanId },
    include: {
      pins: {
        select: {
          rowIdx: true,
          colIdx: true,
          lat: true,
          lng: true,
          zip: true,
          city: true,
          stateCode: true,
        },
        orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }],
      },
    },
  });
  if (
    !template ||
    !template.scheduleCron ||
    template.scheduleCron.startsWith('PAUSED:')
  )
    return null;
  if (template.pins.length !== template.totalPins)
    throw new Error('Template pin count mismatch.');
  try {
    // Each run of a repeating scan is a scheduled run: 1 point a grid point, behind Scan Now.
    return await createScan(
      template.userId,
      await withChosenNetwork(template.userId, { ...parseSpec(template), scheduleType: 'once' }, template.pins),
      'cron:' + template.id + ':' + occurrenceId,
      undefined,
      template.pins,
      { speed: 'scheduled' },
    );
  } catch (e) {
    if (!(e instanceof InputError) || e.status !== 402) throw e;
    await db.gridScan.updateMany({
      where: { id: template.id, scheduleCron: template.scheduleCron },
      data: { scheduleCron: 'PAUSED:' + template.scheduleCron },
    });
    return null;
  }
}

/**
 * A next run goes out on the network chosen today (networkChoice.ts: mobile data for every phone
 * scan), not its first run's, so a repeat that began on home internet moves to the 5G lines. A mobile run without a home-internet town (its first run was
 * mobile too) gets one, so the phones the unlimited lines can't take can use Proxy-Seller's
 * prepaid data (overflowTown.ts).
 */
async function withChosenNetwork(userId: string, spec: ScanSpec, pins: { city: string; stateCode: string }[]): Promise<ScanSpec> {
  const owner = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  const network = await chooseNetwork(pins.length, spec.targetType, { internal: owner?.role === 'ADMIN' });
  let out: ScanSpec = network === 'residential' ? { ...spec, network } : { ...spec, network, ispMode: 'any', isps: [] };
  if (out.network === 'mobile' && !out.proxyRegion) {
    const town = await mobileOverflowTown(out.centerLat, out.centerLng, pins);
    if (town) out = { ...out, proxyRegion: town.region, proxyCity: town.city };
  }
  return out;
}

/**
 * The free re-runs of first $5 audits that are due: each runs the audit's grid again, free, as a
 * scheduled scan, once (its request key makes a second start impossible). Returns how many started.
 */
export async function startFreeRescans(now = new Date()) {
  const due = await db.gridScan.findMany({
    where: { freeRescanAt: { lte: now } },
    include: { pins: { select: { rowIdx: true, colIdx: true, lat: true, lng: true, zip: true, city: true, stateCode: true }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } },
    take: 20,
  });
  let started = 0;
  for (const scan of due) {
    try {
      await createScan(scan.userId, await withChosenNetwork(scan.userId, { ...parseSpec(scan), scheduleType: 'once' }, scan.pins), 'rescan7:' + scan.id, undefined, scan.pins, { free: true, speed: 'scheduled' });
      started++;
    } catch (e) {
      console.warn('[free-rescan] could not start the re-run of', scan.id, (e as Error).message);
    }
    // Started or impossible (the grid can no longer be read): either way it is not tried again.
    await db.gridScan.update({ where: { id: scan.id }, data: { freeRescanAt: null } });
  }
  return started;
}

/**
 * Stops a scan: every point still pending is settled as failed with `reason` and refunded
 * through settlePin (which only acts on PENDING points, so nothing is refunded twice).
 * Points already completed are kept. Returns how many points were stopped.
 */
export async function stopScan(scanId: string, reason: string) {
  const scan = await db.gridScan.findUnique({where:{id:scanId},select:{targetType:true}});
  const conversation = scan?.targetType === CONVERSATION_SURFACE;
  const pending = await db.gridPin.findMany({ where: { scanId, status: conversation ? {in:['PENDING',CONVERSATION_RERUN_PENDING]} : 'PENDING' }, select: { id: true, insights:conversation } });
  for (const p of pending) await settlePin(p.id, { error: reason.slice(0, 200) },
    conversation ? {conversationRetryKey: conversationRetryKey(p.insights)} : undefined);
  return pending.length;
}

export { RERUN_MARKER } from './rerun';

/**
 * Puts a scan's failed points (or the chosen ones) back in line. Points that had been refunded are
 * charged the normal price again, and refunded automatically if the re-run fails too. With `free`
 * (an admin re-running a customer's scan after a fault on our side) nothing is charged and each
 * point keeps its first refund, so a point that fails again is not refunded twice. The scan
 * reopens in its owner's queue, and retries lead the grid once it has a slot.
 *
 * With `finished` (an admin, for the points they chose) a finished point is searched again too: one
 * saved wrong. Its result stays on it until the new one is in, and for good if the new search fails.
 */
export async function requestRerun(scanId: string, userId: string, pinIds?: string[], opts: { free?: boolean; finished?: boolean } = {}) {
  return db.$transaction(
    async (tx) => {
      const scan = await tx.gridScan.findFirst({
        where: { id: scanId, userId },
        select: { id: true, status: true, targetType: true, creditsCharged: true, totalPins: true, ispMode: true, isps: true, network: true, speed: true },
      });
      if (!scan) throw new InputError('Scan unavailable.', 404);
      if (scan.targetType === CONVERSATION_SURFACE) throw new InputError('Open the Conversation Loop report to rerun its failed pins.', 409);
      const points = await tx.gridPin.findMany({
        where: { scanId, status: 'FAILED', ...(pinIds?.length ? { id: { in: pinIds } } : {}) },
        select: { id: true, isRefunded: true, isp: true, lastError: true, rowIdx: true, colIdx: true },
      });
      const done =
        opts.free && opts.finished && pinIds?.length
          ? await tx.gridPin.findMany({ where: { scanId, status: 'COMPLETED', id: { in: pinIds } }, select: { id: true } })
          : [];
      if (!points.length && !done.length) throw new InputError('There are no failed points to re-run.', 400);
      // Each refunded point costs what it cost the first time (mixed networks: mobile and home points differ).
      const price =
        scan.network === 'mix'
          ? pointPrice(scan, await tx.gridPin.findMany({ where: { scanId }, select: { rowIdx: true, colIdx: true } }))
          : () => rerunCharge(points, scan.creditsCharged, scan.totalPins).perPoint;
      const credits = opts.free ? 0 : points.filter((p) => p.isRefunded).reduce((n, p) => n + price(p), 0);
      if (credits > 0) {
        const paid = await tx.user.updateMany({
          where: { id: userId, creditBalance: { gte: credits } },
          data: { creditBalance: { decrement: credits } },
        });
        if (!paid.count)
          throw new InputError(
            `Re-running ${points.length === 1 ? 'this point' : `${points.length} points`} needs ${credits} phone session${credits === 1 ? '' : 's'}.`,
            402,
          );
      }
      for (const p of opts.free ? [] : points.filter((x) => x.isRefunded)) {
        // One ledger row per point and reason: earlier refunds and re-runs keep numbered names.
        const n = (await tx.creditLedger.count({ where: { pinId: p.id, reason: { startsWith: 'PIN_RETRY' } } })) + 1;
        await tx.creditLedger.updateMany({ where: { pinId: p.id, reason: 'PIN_REFUND' }, data: { reason: `PIN_REFUND_${n}` } });
        await tx.creditLedger.create({ data: { userId, amount: -price(p), reason: `PIN_RETRY_${n}`, pinId: p.id, scanId } });
      }
      await tx.gridPin.updateMany({
        where: { id: { in: points.map((p) => p.id) }, status: 'FAILED' },
        data: { status: 'PENDING', lastError: RERUN_MARKER, ...(opts.free ? {} : { isRefunded: false }) },
      });
      if (done.length)
        await tx.$executeRaw`
          UPDATE "GridPin" SET status = 'PENDING', "lastError" = ${RERUN_MARKER}, "updatedAt" = now(),
            "proxyMeta" = jsonb_set(CASE WHEN jsonb_typeof("proxyMeta") = 'object' THEN "proxyMeta" ELSE '{}'::jsonb END, '{finishedBefore}',
              jsonb_build_object('bundle', "dumpsTarUrl", 'video', "videoUrl", 'sha256', "evidenceSha256"))
          WHERE id IN (${Prisma.join(done.map((p) => p.id))}) AND status = 'COMPLETED'`;
      // A point that failed for want of a working proxy moves to another ISP of the mix.
      for (const p of points) {
        const isp = rerunIsp(p.isp, scan.ispMode, scan.isps, p.lastError);
        if (isp !== p.isp) await tx.gridPin.update({ where: { id: p.id }, data: { isp } });
      }
      await tx.gridScan.update({
        where: { id: scanId },
        data: { failedPins: { decrement: points.length }, completedPins: { decrement: done.length }, creditsRefunded: { decrement: credits },
          status: scan.status === 'RUNNING' ? 'RUNNING' : 'QUEUED', completedAt: null },
      });
      return { points: points.length + done.length, credits, free: Boolean(opts.free) };
    },
    { timeout: 20000 },
  );
}
