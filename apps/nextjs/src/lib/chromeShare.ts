import 'server-only';
import { db } from '@stakeout/db';
import { isPrimaryHost } from '@stakeout/core/brandHost';
import { brandForShare } from './brandShare';
import { studioScanEligible, type PrivateReportConfig } from './privateReportAccess';
import { SHARE_VIEW_SCOPE } from './shareView';

/** A presentation preference on an existing bearer grant. The preference never grants access. */
export async function chromeShare(token: string, host: string): Promise<PrivateReportConfig | null> {
  if (!/^[a-f0-9]{48}$/.test(token) || !isPrimaryHost(host) || process.env.REPORTING_V2_ENABLED === 'false') return null;
  const scan = await db.gridScan.findFirst({
    where: { shareToken: token },
    select: { id: true, userId: true, targetType: true, status: true, completedPins: true },
  });
  if (!scan || !studioScanEligible(scan)) return null;
  const setting = await db.kept.findUnique({
    where: { scope_key: { scope: SHARE_VIEW_SCOPE, key: scan.id } }, select: { value: true },
  });
  if (setting?.value !== 'on') return null;
  const { allowed, brand } = await brandForShare(token, host);
  // Preserve the existing white-label renderer on both custom and primary domains.
  return allowed && !brand ? { ownerId: scan.userId, scanId: scan.id } : null;
}

/** Whether the link still works at all: one switched to the classic report sends an old Reporting 2.0 address there. */
export async function linkIsLive(token: string): Promise<boolean> {
  return /^[a-f0-9]{48}$/.test(token) && Boolean(await db.gridScan.findFirst({ where: { shareToken: token }, select: { id: true } }));
}
