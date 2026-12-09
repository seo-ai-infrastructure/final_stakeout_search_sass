import {NextRequest,NextResponse} from 'next/server';
import {getAuthenticatedUser} from '@/lib/auth';
import {readGridForecastSeries} from '@stakeout/core/gridForecastSeriesStore';
import {SERIES_METRICS,type ForecastSeriesMetric} from '@stakeout/core/gridForecastSeries';
export const runtime='nodejs';
const reply=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(req:NextRequest){
 let user;try{user=await getAuthenticatedUser();}catch{return reply({error:'Unauthorized'},401);}
 const scanId=req.nextUrl.searchParams.get('scanId'),metric=req.nextUrl.searchParams.get('metric') as ForecastSeriesMetric|null;
 if(!scanId||!metric||!SERIES_METRICS.includes(metric))return reply({error:'Invalid scan or metric'},400);
 const data=await readGridForecastSeries(scanId,user.id,metric);
 return data.status==='not_found'?reply({error:'Not found'},404):data.status==='ready'?reply(data.series):reply({status:data.status,reason:data.reason},422);
}
