import { db } from '@stakeout/db';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { privateReportConfiguration, privateReportResponse } from '@/lib/privateReportAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

/** The executive version has the same individual-owner gate as the private dashboard. */
export async function GET(_request: Request, context: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await context.params;
  return privateReportResponse({
    config: privateReportConfiguration(), scanId, view: 'executive', agent: isAgent(),
    getViewer: getSignedInUser,
    ownsScan: async ({ ownerId, scanId: id }) => !!(await db.gridScan.findFirst({
      where: { id, userId: ownerId }, select: { id: true },
    })),
    render: async (scope, nonce) => {
      const { renderPrivateExecutiveReport } = await import('@/lib/private-reports/renderExecutiveReport');
      return renderPrivateExecutiveReport(scope, nonce);
    },
  });
}
