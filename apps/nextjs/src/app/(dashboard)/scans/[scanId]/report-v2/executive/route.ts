import { db } from '@stakeout/db';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { privateReportConfiguration, privateReportResponse } from '@/lib/privateReportAccess';
import { privateChromePreviewAvailable, privateChromeSummarySelect, renderPrivateChromePending, type PrivateChromeScanRow } from '@/lib/private-reports/privateChromeIndex';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

/** The executive version has the same individual-owner gate as the private dashboard. */
export async function GET(_request: Request, context: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await context.params;
  let summary: PrivateChromeScanRow | null = null;
  return privateReportResponse({
    config: privateReportConfiguration(), scanId, view: 'executive', agent: isAgent(),
    getViewer: getSignedInUser,
    ownsScan: async ({ ownerId, scanId: id }) => {
      summary = await db.gridScan.findFirst({
        where: { id, userId: ownerId, targetType: 'mobile_chrome' },
        select: privateChromeSummarySelect,
      });
      return !!summary;
    },
    render: async (scope, nonce) => {
      if (summary && !privateChromePreviewAvailable(summary)) return renderPrivateChromePending(summary, 'executive');
      const { renderPrivateExecutiveReport } = await import('@/lib/private-reports/renderExecutiveReport');
      return renderPrivateExecutiveReport(scope, nonce);
    },
  });
}
