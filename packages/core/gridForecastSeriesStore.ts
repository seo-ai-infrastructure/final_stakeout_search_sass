import {db,Prisma} from '@stakeout/db';
import {predictTemporal,evaluateTemporal,TEMPORAL_MODEL,type TemporalMetric,type SeriesHorizon,type Observation} from './temporalForecast';
import {buildGridForecastSeries,metricKey,metricBounds,SERIES_HORIZONS,type ForecastSeriesMetric,type PeerError} from './gridForecastSeries';
import {loadTemporalGridPreview} from './temporalForecastStore';
const norm=(v:string)=>v.trim().toLowerCase().replace(/\s+/g,' ');
const identities=(s:{business:string;kgmid:string|null;placeId:string|null;domain:string|null})=>['name:'+norm(s.business),...(s.kgmid?['kgmid:'+s.kgmid]:[]),...(s.placeId?['place:'+s.placeId]:[]),...(s.domain?['domain:'+norm(s.domain).replace(/^https?:\/\//,'').replace(/^www\./,'').split('/')[0]]:[])];
export async function readGridForecastSeries(scanId:string,userId:string,metric:ForecastSeriesMetric){
 const scan=await db.gridScan.findFirst({where:{id:scanId,userId},select:{id:true,userId:true,campaignId:true,keyword:true,targetBusiness:true,targetKgmid:true,targetPlaceId:true,targetDomain:true,targetType:true,network:true,gridSize:true,spacingKm:true,trackAiOverviews:true,totalPins:true,completedPins:true,failedPins:true,status:true,completedAt:true}});
 if(!scan)return {status:'not_found' as const};
 if(scan.status!=='COMPLETED'||!scan.completedAt||scan.failedPins||scan.completedPins!==scan.totalPins)return {status:'unavailable' as const,reason:'Scan not fully completed'};
 if(!['mobile_maps','mobile_chrome','mobile_google'].includes(scan.targetType)||(metric==='aio_visibility'&&(!scan.trackAiOverviews||!['mobile_chrome','mobile_google'].includes(scan.targetType))))return {status:'unavailable' as const,reason:'Metric not supported'};
 const key=metricKey[metric],asOf=scan.completedAt.getTime(),bounds=metricBounds(metric);
 const row=await db.temporalForecast.findFirst({where:{scanId,userId,rowIdx:-1,colIdx:-1,horizonDays:7,modelVersion:TEMPORAL_MODEL,asOfTimestamp:scan.completedAt},select:{metrics:true}});
 const raw=row?.metrics??(await loadTemporalGridPreview(scanId,userId,scan.completedAt)).find(r=>r.horizonDays===7)?.metrics;
 const m=(raw as unknown as Record<string,TemporalMetric>|undefined)?.[key];
 if(!Array.isArray(m?.history)||!m.history.length||m.observed===null)return {status:'unavailable' as const,reason:'No current measured grid observation'};
 // A persisted forecast may predate a scan edit/deletion or the stricter cohort rules.
 // Revalidate its target history as well as its peers; a campaign ID alone does not
 // establish that the same business and measurement regime were observed.
 const targetIds=[...new Set(m.history.map(p=>p.scanId))];
 const targetScans=await db.gridScan.findMany({where:{id:{in:targetIds},userId,status:'COMPLETED',failedPins:0,campaignId:scan.campaignId,targetType:scan.targetType,network:scan.network,gridSize:scan.gridSize,spacingKm:scan.spacingKm,trackAiOverviews:scan.trackAiOverviews},select:{id:true,keyword:true,targetBusiness:true,targetKgmid:true,targetPlaceId:true,targetDomain:true,completedAt:true,completedPins:true,totalPins:true,_count:{select:{pins:{where:{status:'COMPLETED'}}}}}});
 const targetById=new Map(targetScans.map(s=>[s.id,s]));
 const targetHistory=m.history.filter(p=>{
  const s=targetById.get(p.scanId);
  return s&&norm(s.keyword)===norm(scan.keyword)&&norm(s.targetBusiness)===norm(scan.targetBusiness)&&s.targetKgmid===scan.targetKgmid&&s.targetPlaceId===scan.targetPlaceId&&s.targetDomain===scan.targetDomain&&s.completedAt?.getTime()===p.time&&p.time<=asOf&&s.totalPins>0&&s.completedPins===s.totalPins&&s._count.pins===s.totalPins;
 });
 if(!targetHistory.some(p=>p.scanId===scanId&&p.time===asOf))return {status:'unavailable' as const,reason:'Latest observation unavailable'};
 const targetKeys=new Set(identities({business:scan.targetBusiness,kgmid:scan.targetKgmid,placeId:scan.targetPlaceId,domain:scan.targetDomain}));
 // Only matching owner and configuration, historical snapshots at or before the origin.
 // Aggregate errors, never expose peer histories, identities or individual residuals.
 const peers=await db.$queryRaw<{campaign:string;business:string;kgmid:string|null;placeId:string|null;domain:string|null;metrics:Prisma.JsonValue}[]>`
 SELECT DISTINCT ON (s."campaignId") s."campaignId" AS campaign,s."targetBusiness" AS business,s."targetKgmid" AS kgmid,s."targetPlaceId" AS "placeId",s."targetDomain" AS domain,f.metrics
 FROM "TemporalForecast" f JOIN "GridScan" s ON s.id=f."scanId" AND s."userId"=f."userId" AND s."completedAt"=f."asOfTimestamp"
 WHERE f."userId"=${userId} AND f."modelVersion"=${TEMPORAL_MODEL} AND f."rowIdx"=-1 AND f."colIdx"=-1 AND f."horizonDays"=7 AND f."asOfTimestamp"<=${scan.completedAt}
 AND s."campaignId"<>${scan.campaignId} AND lower(trim(s.keyword))=lower(trim(${scan.keyword})) AND s."targetType"=${scan.targetType} AND s.network=${scan.network}
 AND s."gridSize"=${scan.gridSize} AND s."spacingKm"=${scan.spacingKm} AND s."trackAiOverviews"=${scan.trackAiOverviews}
 AND s.status='COMPLETED' AND s."failedPins"=0 AND s."completedPins"=s."totalPins"
 AND COALESCE((f.metrics->(${key}::text)->>'sampleScans')::integer,0)>=2
 ORDER BY s."campaignId",f."asOfTimestamp" DESC LIMIT 200`;
 const candidates=peers.flatMap(peer=>{
  const ids=identities(peer),history=(peer.metrics as unknown as Record<string,TemporalMetric>)?.[key]?.history;
  return ids.some(k=>targetKeys.has(k))||!history||history.length<2?[]:[{peer,ids,history}];
 });
 // Recheck every historical observation against live scan revision/ownership/configuration;
 // old snapshots may have been captured under a different network or business identity.
 const ids=[...new Set(candidates.flatMap(c=>c.history.map(p=>p.scanId)))];
 const verified=ids.length?await db.gridScan.findMany({where:{id:{in:ids},userId,status:'COMPLETED',failedPins:0,targetType:scan.targetType,network:scan.network,gridSize:scan.gridSize,spacingKm:scan.spacingKm,trackAiOverviews:scan.trackAiOverviews},select:{id:true,campaignId:true,keyword:true,targetBusiness:true,targetKgmid:true,targetPlaceId:true,targetDomain:true,completedAt:true,completedPins:true,totalPins:true}}):[];
 const byId=new Map(verified.map(s=>[s.id,s]));
 const pools:Partial<Record<SeriesHorizon,PeerError[]>>={};
 for(const c of candidates){
  const history:Observation[]=c.history;
  if(!history.every(p=>{const s=byId.get(p.scanId);return s&&s.campaignId===c.peer.campaign&&norm(s.keyword)===norm(scan.keyword)&&norm(s.targetBusiness)===norm(c.peer.business)&&s.targetKgmid===c.peer.kgmid&&s.targetPlaceId===c.peer.placeId&&s.targetDomain===c.peer.domain&&s.completedAt?.getTime()===p.time&&p.time<=asOf&&s.completedPins===s.totalPins;}))continue;
  for(const h of SERIES_HORIZONS){
   const list=pools[h]??[];
   for(const b of evaluateTemporal(history,asOf,h,bounds,true).backtests??[]){
    const prediction=predictTemporal(history,b.origin,h,bounds);if(prediction)list.push({identities:c.ids,origin:b.origin,outcome:b.outcome,error:b.error,baselineError:b.baselineError,method:prediction.method});
   }
   pools[h]=list;
  }
 }
 const series=buildGridForecastSeries({campaignId:scan.campaignId,scanId,keyword:scan.keyword,targetBusiness:scan.targetBusiness,metric,gridSize:scan.totalPins},targetHistory,asOf,pools);
 return series?{status:'ready' as const,series}:{status:'unavailable' as const,reason:'Latest observation unavailable'};
}
