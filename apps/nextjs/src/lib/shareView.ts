import 'server-only';
import { db } from '@stakeout/db';
import { customerStudioEnabled } from './privateReportAccess';

/**
 * Which report a scan's share link opens: Reporting 2.0 or the classic one. Kept as a row in Kept
 * (scope "share-chrome-v2"). A link with no row was sent before there was a choice: it stays classic.
 */
export type ShareView = 'v2' | 'classic';
export const SHARE_VIEW_SCOPE = 'share-chrome-v2';

type ShareScan = { id: string; userId: string; targetType: string };

/** Whether this scan's link can open Reporting 2.0. */
export function canShareStudio(scan: ShareScan): boolean {
  return scan.targetType === 'mobile_chrome' && customerStudioEnabled({ id: scan.userId }, false);
}

/** What the link opens, or null when this scan has only the classic report. */
export async function shareViewOf(scan: ShareScan): Promise<ShareView | null> {
  if (!canShareStudio(scan)) return null;
  const row = await db.kept.findUnique({ where: { scope_key: { scope: SHARE_VIEW_SCOPE, key: scan.id } }, select: { value: true } });
  return row?.value === 'on' ? 'v2' : 'classic';
}

export async function setShareView(scanId: string, view: ShareView) {
  const value = view === 'v2' ? 'on' : 'off';
  await db.kept.upsert({
    where: { scope_key: { scope: SHARE_VIEW_SCOPE, key: scanId } },
    create: { scope: SHARE_VIEW_SCOPE, key: scanId, value },
    update: { value, updatedAt: new Date() },
  });
}

/** A new link opens Reporting 2.0, unless the owner already chose for this scan. Links already sent are never changed here. */
export async function startShareView(scan: ShareScan & { shareToken: string | null }) {
  if (scan.shareToken || !canShareStudio(scan)) return;
  await db.kept.createMany({ data: [{ scope: SHARE_VIEW_SCOPE, key: scan.id, value: 'on' }], skipDuplicates: true });
}
