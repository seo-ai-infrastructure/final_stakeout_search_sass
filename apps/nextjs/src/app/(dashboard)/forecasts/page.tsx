import { ClientKeywordForecastReport } from '@/components/ClientKeywordForecastReport';

export default async function ForecastsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const scanId = typeof query.scanId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(query.scanId) ? query.scanId : '';
  const radiusKm = typeof query.radiusKm === 'string' && [10, 25, 50].includes(Number(query.radiusKm)) ? Number(query.radiusKm) : 25;
  const windowDays = typeof query.windowDays === 'string' && [0, 90, 180, 365].includes(Number(query.windowDays)) ? Number(query.windowDays) : 0;
  return <ClientKeywordForecastReport initialScanId={scanId} initialRadiusKm={radiusKm} initialWindowDays={windowDays} />;
}
