import {NextRequest,NextResponse} from 'next/server';
import {db} from '@stakeout/db';
import {TEMPORAL_MODEL} from '@stakeout/core/temporalForecast';
import {AI_FORECAST_SURFACES} from '@stakeout/core/aiForecast';
import {getAuthenticatedUser} from '@/lib/auth';
import {getSettings} from '@stakeout/core/settings';
const response=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req:NextRequest){
  let user;try{user=await getAuthenticatedUser();}catch{return response({error:'Unauthorized'},401);}
  const scanId=req.nextUrl.searchParams.get('scanId'),horizonDays=Number(req.nextUrl.searchParams.get('horizonDays')??7);
  if(!scanId||![7,14,30].includes(horizonDays))return response({error:'Invalid scan or horizon'},400);
  const scan=await db.gridScan.findFirst({where:{id:scanId,userId:user.id},select:{id:true,completedAt:true,targetType:true,status:true,completedPins:true,totalPins:true,failedPins:true,solv:true,aioTriggerRate:true}});
  if(!scan)return response({error:'Not found'},404);
  const aiSupported=AI_FORECAST_SURFACES.includes(scan.targetType),supported=aiSupported||scan.targetType==='mobile_maps';
  const observed={solv:scan.solv,aioTriggerRate:aiSupported?scan.aioTriggerRate:null,completedPins:scan.completedPins,totalPins:scan.totalPins};
  if(!supported)return response({status:'unsupported',observed,aiSupported});
  if(scan.status==='PARTIAL'||scan.status==='FAILED')return response({status:'incomplete',observed,aiSupported});
  if(scan.status!=='COMPLETED'||!scan.completedAt||scan.failedPins||scan.completedPins!==scan.totalPins)return response({status:'pending',observed,aiSupported});
  const flags=user.role==='ADMIN'||(await getSettings().catch(()=>null))?.aiFlagsForCustomers===true;
  const gridOnly=req.nextUrl.searchParams.get('scope')==='grid';
  const rows=await db.temporalForecast.findMany({where:{scanId,userId:user.id,modelVersion:TEMPORAL_MODEL,asOfTimestamp:scan.completedAt,...(gridOnly?{rowIdx:-1,colIdx:-1}:{OR:[{horizonDays},{rowIdx:-1,colIdx:-1}]})},orderBy:[{rowIdx:'asc'},{colIdx:'asc'}]});
  const allowed=['ai_trigger','ai_visible','ai_overall'];
  const project=(r:{rowIdx:number;colIdx:number;horizonDays:number;asOfTimestamp:Date;targetTimestamp:Date;metrics:unknown;evidence:unknown})=>({rowIdx:r.rowIdx,colIdx:r.colIdx,horizonDays:r.horizonDays,asOf:r.asOfTimestamp.toISOString(),target:r.targetTimestamp.toISOString(),metrics:Object.fromEntries(Object.entries(r.metrics as Record<string,unknown>).filter(([key])=>!key.startsWith('ai_')||flags||allowed.includes(key))),evidence:r.evidence});
  const rollup=rows.find(r=>r.rowIdx===-1&&r.colIdx===-1&&r.horizonDays===horizonDays);
  if(!rollup){
    // Do not leave older reports empty while historical snapshots are being rebuilt.
    const {loadTemporalGridPreview}=await import('@stakeout/core/temporalForecastStore');
    const preview=await loadTemporalGridPreview(scanId,user.id,scan.completedAt);
    if(preview.length){const horizons=preview.map(project);return response({status:'pending',observed,aiSupported,rollup:horizons.find(r=>r.horizonDays===horizonDays)??null,horizons,pins:[]});}
  }
  return response({status:rollup?'ready':'pending',observed,aiSupported,rollup:rollup?project(rollup):null,horizons:rows.filter(r=>r.rowIdx===-1&&r.colIdx===-1).map(project),pins:rows.filter(r=>r.rowIdx>=0&&r.horizonDays===horizonDays).map(project)});
}
