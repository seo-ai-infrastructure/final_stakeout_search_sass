import type { Metadata } from 'next';
import { ClientKeywordForecastReport } from '@/components/ClientKeywordForecastReport';

export const metadata: Metadata = { title: 'Stakeout Search Forecast Intelligence Report' };

export default async function ForecastsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const scanId = typeof query.scanId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(query.scanId) ? query.scanId : '';
  const windowDays = typeof query.windowDays === 'string' && [0, 90, 180, 365].includes(Number(query.windowDays)) ? Number(query.windowDays) : 0;
  return <ClientKeywordForecastReport initialScanId={scanId} initialWindowDays={windowDays} />;
}
