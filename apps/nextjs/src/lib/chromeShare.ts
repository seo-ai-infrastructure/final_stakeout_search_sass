import 'server-only';
import { db } from '@stakeout/db';
import { isPrimaryHost } from '@stakeout/core/brandHost';
import { brandForShare } from './brandShare';
import { studioScanEligible, type PrivateReportConfig } from './privateReportAccess';

/** A presentation preference on an existing bearer grant. The preference never grants access. */
export async function chromeShare(token: string, host: string): Promise<PrivateReportConfig | null> {
  if (!/^[a-f0-9]{48}$/.test(token) || !isPrimaryHost(host) || process.env.REPORTING_V2_ENABLED === 'false') return null;
  const scan = await db.gridScan.findFirst({
    where: { shareToken: token },
    select: { id: true, userId: true, targetType: true, status: true, completedPins: true },
  });
  if (!scan || !studioScanEligible(scan)) return null;
  const setting = await db.kept.findUnique({
    where: { scope_key: { scope: 'share-chrome-v2', key: scan.id } }, select: { value: true },
  });
  if (setting?.value !== 'on') return null;
  const { allowed, brand } = await brandForShare(token, host);
  // Preserve the existing white-label renderer on both custom and primary domains.
  return allowed && !brand ? { ownerId: scan.userId, scanId: scan.id } : null;
}
