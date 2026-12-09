import { NextRequest, NextResponse } from 'next/server';
import {canReadForecastReport} from '@/lib/intelligenceLab';
import { getAuthenticatedUser } from '@/lib/auth';
import { readClientKeywordForecastEvidence } from '@stakeout/core/clientKeywordForecastStore';
import { parseMarketForecastOptions } from '@stakeout/core/clientKeywordForecastScope';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(req: NextRequest) {
  let user;
  try { user = await getAuthenticatedUser(); } catch { return reply({ error: 'Unauthorized' }, 401); }
  const params = req.nextUrl.searchParams, options = parseMarketForecastOptions(params);
  const scanId = params.get('scanId'), sourceScanId = params.get('sourceScanId');
  if (!options || !scanId || !sourceScanId || ![scanId, sourceScanId].every(id => /^[A-Za-z0-9_-]{1,128}$/.test(id))) return reply({ error: 'Invalid evidence scope.' }, 400);
  try {
    if(!(await canReadForecastReport()))return reply({error:'This report is an Intelligence Lab preview.'},403);
    const result = await readClientKeywordForecastEvidence(scanId, sourceScanId, user.id, options);
    return result.status === 'not_found' ? reply({ error: 'Not found.' }, 404) : reply(result);
  } catch {
    return reply({ error: 'The evidence could not be loaded. Please retry.' }, 503);
  }
}
