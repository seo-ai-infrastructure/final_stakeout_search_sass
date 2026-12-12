import { db } from '@stakeout/db';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { privateReportConfiguration, privateReportResponse } from '@/lib/privateReportAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

/** A separate, account-specific report. Existing admin, team and share permissions do not grant access. */
export async function GET(_request: Request, context: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await context.params;
  return privateReportResponse({
    config: privateReportConfiguration(),
    scanId,
    agent: isAgent(),
    getViewer: getSignedInUser,
    ownsScan: async ({ ownerId, scanId: id }) => !!(await db.gridScan.findFirst({
      where: { id, userId: ownerId },
      select: { id: true },
    })),
    render: async (scope, nonce) => {
      const { renderPrivateChromeReport } = await import('@/lib/private-reports/renderChromeReport');
      return renderPrivateChromeReport(scope, nonce);
    },
  });
}
