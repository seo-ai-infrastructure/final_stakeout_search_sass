import type { Metadata } from 'next';
import {canReadForecastReport} from '@/lib/intelligenceLab';
import Link from 'next/link';
import { ClientKeywordForecastReport } from '@/components/ClientKeywordForecastReport';

export const metadata: Metadata = { title: 'Stakeout Search Forecast Intelligence Report' };

export default async function ForecastsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if(!(await canReadForecastReport().catch(()=>false)))return <main className="mx-auto max-w-3xl p-8"><h1 className="text-3xl font-semibold">Stakeout Search Forecast Intelligence Report</h1><p className="mt-3 text-slate-300">This detailed report is currently an Intelligence Lab preview.</p><Link href="/intelligence-lab" className="mt-4 inline-block underline">Intelligence Lab</Link></main>;
  const query = await searchParams;
  const scanId = typeof query.scanId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(query.scanId) ? query.scanId : '';
  const windowDays = typeof query.windowDays === 'string' && [0, 90, 180, 365].includes(Number(query.windowDays)) ? Number(query.windowDays) : 0;
  return <ClientKeywordForecastReport initialScanId={scanId} initialWindowDays={windowDays} />;
}
