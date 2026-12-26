import { withoutFlags } from '@stakeout/core/aiFlags';
import { getSettings } from '@stakeout/core/settings';
import { wakeWorker } from '@stakeout/core/wake';
import { brandForUser } from '@stakeout/core/brands';
import { randomBytes } from 'node:crypto';
import { db } from '@stakeout/db';
import { scanPageReport } from '@/lib/reports';
import { setShareGoogle, shareGoogleOn } from '@/lib/visibilityReport';
import { canShareStudio, setShareView, shareViewOf, startShareView } from '@/lib/shareView';
import { getAuthenticatedUser, readScope } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { InputError, scheduleCron } from '@stakeout/core/grid';
import { scanBridge } from '@stakeout/core/upgradeTriggers';
import { LINES, dollars, unitCents } from '@stakeout/core/gbpPlans';
import { sellsAddon } from '@/lib/gbpBilling';
import { assertLocationRoom } from '@/lib/locationLimits';
import { gbpOpen, paidLocations } from '@/lib/gbpAccess';
import { requestRerun, stopScan } from '@stakeout/core/scans';
import { releaseScanHold } from '@stakeout/core/scanHold';
import { deleteScanFiles } from '@stakeout/core/r2';
import { removeStakeoutSchedule } from '@stakeout/core/scheduleHelper';
type C = { params: Promise<{ scanId: string }> };

/**
 * For a customer's own finished 5×5 scan of a business that has no listing on a paid plan: how
 * many points it missed the top three on, so the page can point at what would move them.
 */
async function bridgeFor(id: string, me: { id: string; role: string; email?: string }) {
  if (me.role === 'ADMIN' || !gbpOpen(me)) return null;
  const scan = await db.gridScan.findFirst({ where: { id, userId: me.id }, select: { status: true, totalPins: true, trackAiOverviews: true, targetBusiness: true, pins: { select: { status: true, rankFound: true, hasAiOverview: true, targetCitedInAi: true, insights: true } } } });
  if (!scan) return null;
  // The AI Overview by its four flags only once they are on for customers (else the earlier reading).
  const flags = await getSettings().then((x) => x.aiFlagsForCustomers).catch(() => false);
  const found = scanBridge(scan, flags ? scan.pins : scan.pins.map((p) => withoutFlags(p)));
  if (!found) return null;
  const name = scan.targetBusiness.trim().toLowerCase();
  const paid = await paidLocations(me.id);
  const plans = paid.size ? await db.gbpPlan.findMany({ where: { userId: me.id, locationId: { in: [...paid.keys()] } }, select: { title: true } }) : [];
  if (plans.some((p) => (p.title ?? '').trim().toLowerCase() === name)) return null;
  const addon = await sellsAddon(me).catch(() => false);
  return { ...found, business: scan.targetBusiness, addon, monthly: dollars(addon ? LINES.LISTING.tiers[0].cents : unitCents('COMMAND', 1)) };
}
export async function GET(_: Request, c: C) {
  try {
    const id = (await c.params).scanId,
      me = await getAuthenticatedUser(),
      data = await scanPageReport({ id, ...readScope(me) }, { admin: me.role === 'ADMIN' });
    // An admin reading someone else's scan is told whose it is, so the page can say so.
    const owner = me.role === 'ADMIN' ? await db.gridScan.findUnique({ where: { id }, select: { userId: true, user: { select: { email: true } } } }) : null;
    if (owner && owner.userId !== me.id) return Response.json({ ...data, viewingFor: owner.user.email });
    if (data.targetType === 'mobile_apple') return Response.json({ ...data, ...(me.role === 'ADMIN' ? { rerunFree: true } : {}) });
    return Response.json({ ...data, shareGoogle: await shareGoogleOn(id), bridge: await bridgeFor(id, me).catch(() => null), ...(me.role === 'ADMIN' ? { rerunFree: true } : {}) });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(req: Request, c: C) {
  try {
    const id = (await c.params).scanId,
      me = await getAuthenticatedUser(),
      userId = me.id;
    const { action, pinIds, on, google, view } = await req.json();
    // Stop: the owner, or an admin for any scan. Finished points are kept; every point still
    // pending is settled and refunded, and the worker cancels a phone task that is under way.
    if (action === 'stop') {
      const open = await db.gridScan.findFirst({
        where: { id, ...(me.role === 'ADMIN' ? {} : { userId }), status: { in: ['QUEUED', 'RUNNING', 'SCHEDULED'] } },
        select: { id: true },
      });
      if (!open) throw new InputError('This scan is not running.', 400);
      return Response.json({ stopped: await stopScan(id, 'CANCELLED: stopped by the user') });
    }
    // Re-run failed points: the owner at the usual price; an admin re-runs any scan's failed points at
    // no charge (quality control after a fault on our side): the owner keeps what they gave back. An
    // admin can also name finished points to search again: each keeps its result until the new one is in.
    if (action === 'rerun') {
      const scan = await db.gridScan.findFirst({ where: { id, ...(me.role === 'ADMIN' ? {} : { userId }) }, select: { userId: true } });
      if (!scan) throw new InputError('Scan unavailable.', 404);
      const free = me.role === 'ADMIN';
      const rerun = await requestRerun(id, scan.userId, Array.isArray(pinIds) ? pinIds.filter((x: unknown) => typeof x === 'string') : undefined, { free, finished: free });
      if (free) console.log('[rerun] admin', userId, 're-ran', rerun.points, 'point(s) of scan', id, 'at no charge');
      // A person decided to go on: the scan's own hold ends. Phones set aside for their own faults stay aside.
      await releaseScanHold(id);
      await wakeWorker('re-run');
      return Response.json(rerun);
    }
    const s = await db.gridScan.findFirst({ where: { id, userId } });
    if (!s) throw new InputError('Scan unavailable.', 404);
    if (s.targetType === 'mobile_conversation') throw new InputError('Use the admin conversation report.', 409);
    if (action === 'share') {
      // Chosen when the link is made: whether its visibility report carries Google's numbers.
      if (typeof google === 'boolean') await setShareGoogle(id, google);
      // Before the link exists, so it never opens the wrong report first.
      await startShareView(s);
      await db.gridScan.updateMany({
        where: { id, userId, shareToken: null },
        data: { shareToken: randomBytes(24).toString('hex') },
      });
      const record = await db.gridScan.findUniqueOrThrow({
        where: { id },
        select: { shareToken: true },
      });
      // An account with a white-label domain shares on that domain.
      const brand = await brandForUser(userId).catch(() => null);
      const path = '/share/' + record.shareToken;
      return Response.json({ path, url: brand ? 'https://' + brand.domain + path : null, shareView: await shareViewOf(s) });
    }
    // Which report the share link opens: Reporting 2.0 or the classic one.
    if (action === 'share_view') {
      if (view !== 'v2' && view !== 'classic') throw new InputError('Choose Reporting 2.0 or Classic.');
      if (view === 'v2' && !(await canShareStudio(s))) throw new InputError('Reporting 2.0 is not available for this scan’s link.', 409);
      await setShareView(id, view);
      return Response.json({ shareView: view });
    }
    // Whether the share link's visibility report carries Google's numbers (on unless turned off).
    if (action === 'share_google') {
      await setShareGoogle(id, on !== false);
      return Response.json({ shareGoogle: on !== false });
    }
    if (action === 'revoke') {
      await db.gridScan.update({ where: { id }, data: { shareToken: null } });
      return Response.json({ ok: true });
    }
    // The scan's own schedule is kept as it is (it may be set for a time of day); only whether it is paused changes.
    const cron = s.scheduleType === 'once' ? null : (s.scheduleCron ?? '').replace(/^PAUSED:/, '') || scheduleCron(s.scheduleType);
    if (!cron || !['pause', 'resume'].includes(action))
      throw new InputError('Invalid schedule action.');
    // Resuming a paused repeating scan tracks its business again: within the plan's businesses a month.
    if (action === 'resume' && s.scheduleCron?.startsWith('PAUSED:') && me.role !== 'ADMIN')
      await assertLocationRoom(userId, { business: s.targetBusiness, googleId: s.targetPlaceId || s.targetKgmid, lat: s.centerLat, lng: s.centerLng });
    await db.gridScan.update({
      where: { id },
      data: { scheduleCron: action === 'pause' ? 'PAUSED:' + cron : cron },
    });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

/**
 * Deletes a finished scan for good: its report, its points and their stored videos and evidence.
 * The owner, or an admin for any scan. A scan still running must be stopped first; a repeating
 * scan's schedule ends with it. Credits already charged or refunded stay as they are.
 */
export async function DELETE(_: Request, c: C) {
  try {
    const id = (await c.params).scanId,
      me = await getAuthenticatedUser();
    const s = await db.gridScan.findFirst({ where: { id, ...(me.role === 'ADMIN' ? {} : { userId: me.id }) }, select: { id: true, status: true, scheduleType: true } });
    if (!s) throw new InputError('Scan unavailable.', 404);
    if (['QUEUED', 'RUNNING', 'AWAITING_EMAIL', 'SCHEDULED'].includes(s.status)) throw new InputError(s.status === 'SCHEDULED' ? 'This scan is scheduled. Cancel it first (its phone sessions come back), then delete it.' : 'This scan is still running. Stop it first, then delete it.', 409);
    if (s.scheduleType !== 'once') {
      await removeStakeoutSchedule(id).catch((e) => console.warn('[delete] schedule not removed:', (e as Error).message));
    }
    await db.gridScan.delete({ where: { id } });
    // The files go last: if this fails they are only left over, never a report without its proof.
    const files = await deleteScanFiles(id).catch((e) => (console.warn('[delete] files of', id, 'not deleted:', (e as Error).message), null));
    return Response.json({ ok: true, files });
  } catch (e) {
    return errorResponse(e);
  }
}
