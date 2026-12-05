import { GeoGridDashboard } from '@/components/GeoGridDashboard';
import { reportEvidenceQuery, type ReportEvidenceQuery } from '@/lib/reportEvidenceQuery';
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ scanId: string }>;
  searchParams: Promise<ReportEvidenceQuery>;
}) {
  const [route, query] = await Promise.all([params, searchParams]);
  return <GeoGridDashboard identifier={route.scanId} {...reportEvidenceQuery(query)} />;
}
