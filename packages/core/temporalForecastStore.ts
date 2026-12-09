import {db,Prisma} from '@stakeout/db';
import {aiForecastObservation,AI_FORECAST_SURFACES,AI_METRIC_KEYS} from './aiForecast';
import {noLocalResults,localRankOf,oneBoxOf} from './localRank';
import {evaluateTemporal,DAY,HORIZONS,TEMPORAL_MODEL,type Observation} from './temporalForecast';
const surfaces=['mobile_maps','mobile_chrome','mobile_google'];
type Pin={id:string;rowIdx:number;colIdx:number;lat:number;lng:number;rankFound:number|null;hasAiOverview:boolean;targetCitedInAi:boolean;proxyMeta:unknown;insights:unknown;evidenceSha256:string|null};
const avg=(v:number[])=>v.length?v.reduce((s,x)=>s+x,0)/v.length:null;
const pct=(v:number[])=>v.length?100*v.reduce((s,x)=>s+x,0)/v.length:null;
function measures(pins:Pin[],surface:string){
  const local=pins.filter(p=>!noLocalResults(p.proxyMeta)),ranks=local.map(p=>localRankOf(p.proxyMeta,p.rankFound));
  const result:Record<string,number|null>={localTop3:pct(ranks.map(r=>Number(r!==null&&r>=1&&r<=3))),localRank:avg(ranks.filter((r):r is number=>r!==null&&r>=1&&r<=20))};
  if(surface!=='mobile_maps')result.oneBox=pct(local.map(p=>Number(oneBoxOf(p.proxyMeta,p.rankFound)!==null)));
  if(AI_FORECAST_SURFACES.includes(surface)){
    const ai=pins.map(aiForecastObservation);
    for(const k of AI_METRIC_KEYS)result['ai_'+k]=pct(ai.flatMap(p=>p.values[k]===null?[]:[Number(p.values[k])]));
    result.ai_overall=pct(ai.flatMap(p=>p.values.trigger===false?[0]:p.values.visible===null?[]:[Number(p.values.visible)]));
    result.ai_cardPosition=avg(ai.flatMap(p=>p.cardPosition===null?[]:[p.cardPosition]));
  }
  return result;
}
const geometry=(pins:Pin[])=>pins.map(p=>[p.rowIdx,p.colIdx,p.lat,p.lng].join('|')).sort().join(';');
const pinSelect={id:true,rowIdx:true,colIdx:true,lat:true,lng:true,rankFound:true,hasAiOverview:true,targetCitedInAi:true,proxyMeta:true,insights:true,evidenceSha256:true} as const;
export async function computeTemporalForecasts(scanId:string,completedAt:string){
  const scan=await db.gridScan.findUnique({where:{id:scanId},include:{pins:{where:{status:'COMPLETED'},select:pinSelect}}});
  if(!scan||scan.status!=='COMPLETED'||!scan.completedAt||scan.completedAt.toISOString()!==completedAt||scan.failedPins||scan.completedPins!==scan.totalPins||scan.pins.length!==scan.totalPins||!surfaces.includes(scan.targetType))return 0;
  const existing=await db.temporalForecast.count({where:{scanId,asOfTimestamp:scan.completedAt,modelVersion:TEMPORAL_MODEL,rowIdx:-1,colIdx:-1,horizonDays:{in:[...HORIZONS]}}});if(existing===3)return 0;
  const earlier=await db.gridScan.findMany({where:{userId:scan.userId,campaignId:scan.campaignId,keyword:scan.keyword,targetType:scan.targetType,status:'COMPLETED',failedPins:0,completedAt:{lt:scan.completedAt}},orderBy:{completedAt:'desc'},take:119,include:{pins:{where:{status:'COMPLETED'},select:pinSelect}}});
  const fingerprint=geometry(scan.pins),sources=[scan,...earlier.filter(s=>s.completedPins===s.totalPins&&s.pins.length===s.totalPins&&geometry(s.pins)===fingerprint)];
  const asOf=scan.completedAt.getTime();
  const items=[{rowIdx:-1,colIdx:-1,pinId:null as string|null,evidenceSha256:null as string|null,series:sources.map(s=>({scanId:s.id,time:s.completedAt!.getTime(),values:measures(s.pins,s.targetType)}))},...scan.pins.map(p=>({rowIdx:p.rowIdx,colIdx:p.colIdx,pinId:p.id,evidenceSha256:p.evidenceSha256,series:sources.flatMap(s=>{const q=s.pins.find(q=>q.rowIdx===p.rowIdx&&q.colIdx===p.colIdx&&q.lat===p.lat&&q.lng===p.lng);return q?[{scanId:s.id,time:s.completedAt!.getTime(),values:measures([q],s.targetType)}]:[]})}))];
  const writes=HORIZONS.flatMap(horizonDays=>items.map(item=>{
    const keys=[...new Set(item.series.flatMap(s=>Object.keys(s.values)))];
    const metrics=Object.fromEntries(keys.map(key=>{
      const series:Observation[]=item.series.flatMap(s=>s.values[key]==null?[]:[{scanId:s.scanId,time:s.time,value:s.values[key]!}]);
      // AIO-only points are not local ranking failures. Withhold local projection where the origin has no local result.
      const applicable=!(key.startsWith('local')||key==='oneBox')||item.series[0].values.localTop3!==null;
      const bounds=key==='localRank'?{min:1,max:20}:key==='ai_cardPosition'?{min:1,max:100}:{min:0,max:100};
      return [key,evaluateTemporal(applicable?series:[],asOf,horizonDays,bounds,item.rowIdx===-1)];
    }));
    const data={userId:scan.userId,scanId,campaignId:scan.campaignId,keyword:scan.keyword,rowIdx:item.rowIdx,colIdx:item.colIdx,horizonDays,asOfTimestamp:scan.completedAt!,targetTimestamp:new Date(asOf+horizonDays*DAY),modelVersion:TEMPORAL_MODEL,metrics:metrics as unknown as Prisma.InputJsonValue,evidence:{scanIds:item.series.map(s=>s.scanId),gridPinId:item.pinId,evidenceSha256:item.evidenceSha256,exactGeometry:true,historyMode:'retrospective_reconstruction'} as Prisma.InputJsonValue};
    return db.temporalForecast.upsert({where:{scanId_rowIdx_colIdx_horizonDays_asOfTimestamp_modelVersion:{scanId,rowIdx:item.rowIdx,colIdx:item.colIdx,horizonDays,asOfTimestamp:scan.completedAt!,modelVersion:TEMPORAL_MODEL}},create:data,update:{}});
  }));
  await db.$transaction(writes);return writes.length;
}

export async function loadTemporalGridPreview(scanId:string,userId:string,completedAt:Date){
 const scan=await db.gridScan.findFirst({where:{id:scanId,userId},include:{pins:{where:{status:'COMPLETED'},select:pinSelect}}});
 if(!scan||scan.status!=='COMPLETED'||!scan.completedAt||scan.completedAt.getTime()!==completedAt.getTime()||scan.failedPins||scan.completedPins!==scan.totalPins||scan.pins.length!==scan.totalPins||!surfaces.includes(scan.targetType))return [];
 const earlier=await db.gridScan.findMany({where:{userId,campaignId:scan.campaignId,keyword:scan.keyword,targetType:scan.targetType,status:'COMPLETED',failedPins:0,completedAt:{lt:completedAt}},orderBy:{completedAt:'desc'},take:119,include:{pins:{where:{status:'COMPLETED'},select:pinSelect}}});
 const fingerprint=geometry(scan.pins),sources=[scan,...earlier.filter(s=>s.completedPins===s.totalPins&&s.pins.length===s.totalPins&&geometry(s.pins)===fingerprint)];
 const series=sources.map(s=>({scanId:s.id,time:s.completedAt!.getTime(),values:measures(s.pins,s.targetType)})),asOf=completedAt.getTime();
 return HORIZONS.map(horizonDays=>{
  const metrics=Object.fromEntries(Object.keys(series[0].values).map(key=>{
    const values:Observation[]=series.flatMap(s=>s.values[key]==null?[]:[{scanId:s.scanId,time:s.time,value:s.values[key]!}]);
    const applicable=!(key.startsWith('local')||key==='oneBox')||series[0].values.localTop3!==null;
    return [key,evaluateTemporal(applicable?values:[],asOf,horizonDays,key==='localRank'?{min:1,max:20}:key==='ai_cardPosition'?{min:1,max:100}:{min:0,max:100},true)];
  }));
  return {rowIdx:-1,colIdx:-1,horizonDays,asOfTimestamp:completedAt,targetTimestamp:new Date(asOf+horizonDays*DAY),metrics,evidence:{scanIds:sources.map(s=>s.id),gridPinId:null,evidenceSha256:null,exactGeometry:true,historyMode:'read_only_preview'}};
 });
}
