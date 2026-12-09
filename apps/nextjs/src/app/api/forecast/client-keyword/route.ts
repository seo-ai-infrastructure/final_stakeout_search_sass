import { NextRequest, NextResponse } from 'next/server';
import {canReadForecastReport} from '@/lib/intelligenceLab';
import { getAuthenticatedUser } from '@/lib/auth';
import {getSettings} from '@stakeout/core/settings';
import { listClientKeywordForecastOptions, readClientKeywordForecast } from '@stakeout/core/clientKeywordForecastStore';
import { parseMarketForecastOptions } from '@stakeout/core/clientKeywordForecastScope';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(req: NextRequest) {
  let user;
  try { user = await getAuthenticatedUser(); } catch { return reply({ error: 'Unauthorized' }, 401); }
  const params = req.nextUrl.searchParams;
  const options = parseMarketForecastOptions(params), scanId = params.get('scanId');
  if (!options || (scanId !== null && !/^[A-Za-z0-9_-]{1,128}$/.test(scanId))) return reply({ error: 'Invalid forecast scope.' }, 400);
  try {
    if((params.get('view')!=='summary'||!scanId)&&!(await canReadForecastReport()))return reply({error:'This report is an Intelligence Lab preview.'},403);
    if (!scanId) return reply({ status: 'select_scope', ...(await listClientKeywordForecastOptions(user.id)) });
    const summary = params.get('view') === 'summary';
    const includeRoles=!summary&&(user.role==='ADMIN'||(await getSettings().catch(()=>null))?.aiFlagsForCustomers===true);
    const [result, discovery] = await Promise.all([
      readClientKeywordForecast(scanId, user.id, options,{includeHistorical:!summary,includeRoles}),
      summary ? Promise.resolve({ options: [], notices: [] as string[] }) : listClientKeywordForecastOptions(user.id),
    ]);
    if (result.status === 'not_found') return reply({ error: 'Not found.' }, 404);
    if (result.status !== 'ready') return reply({ ...result, ...discovery });
    return reply({
      ...result,
      // The overview carries only aggregate series. Drill-down lists belong to the report.
      report: summary ? { ...result.report, competitors: [], sources: [] } : result.report,
      options: discovery.options, notices: [...discovery.notices, ...result.notices],
    });
  } catch {
    return reply({ status: 'error', error: 'The forecast report is temporarily unavailable. Please retry.' }, 503);
  }
}
