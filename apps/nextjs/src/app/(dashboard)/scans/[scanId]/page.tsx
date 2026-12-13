import { db } from '@stakeout/db';
import { GeoGridDashboard } from '@/components/GeoGridDashboard';
import { reportEvidenceQuery, type ReportEvidenceQuery } from '@/lib/reportEvidenceQuery';
import { getAuthenticatedUser, getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { customerStudioEnabled, isPrivateReportViewer, privateReportConfiguration } from '@/lib/privateReportAccess';
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ scanId: string }>;
  searchParams: Promise<ReportEvidenceQuery>;
}) {
  const [route, query] = await Promise.all([params, searchParams]);
  const config = privateReportConfiguration();
  let privatePreview = false;
  let studio = false;
  if (!isAgent()) {
    try {
      const user = await getAuthenticatedUser();
      privatePreview = config?.ownerId === user.id &&
        isPrivateReportViewer(config, route.scanId, await getSignedInUser(), false);
      studio = (privatePreview || customerStudioEnabled(user, false)) &&
        !!await db.gridScan.findFirst({
          where: { id: route.scanId, userId: user.id, targetType: 'mobile_chrome',
            status: { in: ['COMPLETED', 'PARTIAL'] }, completedPins: { gt: 0 } },
          select: { id: true },
        });
    } catch {
      // The dashboard's existing session gate handles signed-out visitors.
    }
  }
  const dashboard = <GeoGridDashboard identifier={route.scanId} {...reportEvidenceQuery(query)} />;
  if (!studio) return dashboard;
  return <>
    <div className="mb-3 flex flex-wrap justify-end gap-2">
      <a href={`/scans/${route.scanId}/report-v2/studio`} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-500">
        Try Reporting 2.0 <span aria-hidden="true">↗</span>
      </a>
      {privatePreview && <a href={`/scans/${route.scanId}/report-v2`} className="rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-200 hover:bg-red-500/20">
        Private report v2 <span aria-hidden="true">↗</span>
      </a>}
    </div>
    {dashboard}
  </>;
}
