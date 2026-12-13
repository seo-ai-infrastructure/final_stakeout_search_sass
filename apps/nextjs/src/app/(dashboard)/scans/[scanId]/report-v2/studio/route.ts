import { db } from '@stakeout/db';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { privateReportConfiguration, privateReportResponse } from '@/lib/privateReportAccess';
import { privateChromePreviewAvailable, privateChromeSummarySelect, renderPrivateChromePending, type PrivateChromeScanRow } from '@/lib/private-reports/privateChromeIndex';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

/** A separate, account-specific report. Existing admin, team and share permissions do not grant access. */
export async function GET(_request: Request, context: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await context.params;
  let summary: PrivateChromeScanRow | null = null;
  return privateReportResponse({
    view: 'studio', config: privateReportConfiguration(),
    scanId,
    agent: isAgent(),
    getViewer: getSignedInUser,
    ownsScan: async ({ ownerId, scanId: id }) => {
      summary = await db.gridScan.findFirst({
        where: { id, userId: ownerId, targetType: 'mobile_chrome' },
        select: privateChromeSummarySelect,
      });
      return !!summary;
    },
    render: async (scope, nonce) => {
      if (summary && !privateChromePreviewAvailable(summary)) return renderPrivateChromePending(summary);
      const { premiumBundle } = await import('@/lib/private-reports/premiumBundle');
      const params = new URL(_request.url).searchParams;
      if (params.has('asset')) {
        const asset=await premiumBundle(scope,_request);
        if (!asset) throw Error('Unavailable evidence');
        return asset;
      }
      if (params.has('recording')) {
        const {recordingLocation}=await import('@/lib/private-reports/renderAdaptiveStudio');
        const redirect=await recordingLocation(scope,params.get('recording')!);
        if (!redirect) throw Error('Recording unavailable');
        return {body:'',type:'text/plain',redirect};
      }
      const { renderAdaptiveStudio } = await import('@/lib/private-reports/renderAdaptiveStudio');
      return renderAdaptiveStudio(scope, nonce);
    },
  });
}
