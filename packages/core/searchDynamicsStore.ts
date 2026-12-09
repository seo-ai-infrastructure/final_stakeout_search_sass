import {db,Prisma} from '@stakeout/db';
import {computeDynamics,matchingGrid,fleetSummary,DYNAMICS_MODEL,DAY,type Dynamics,type DynamicsScan} from './searchDynamics';
import {computeCompetitorMomentum} from './competitorMomentum';
const surfaces=['mobile_chrome','mobile_google','mobile_maps'];
const pins={id:true,rowIdx:true,colIdx:true,lat:true,lng:true,status:true,rankFound:true,hasAiOverview:true,targetCitedInAi:true,proxyMeta:true,insights:true} as const;
const select={id:true,userId:true,campaignId:true,keyword:true,targetBusiness:true,targetKgmid:true,targetPlaceId:true,targetDomain:true,targetType:true,trackAiOverviews:true,network:true,gridSize:true,spacingKm:true,totalPins:true,completedPins:true,failedPins:true,status:true,completedAt:true,pins:{where:{status:'COMPLETED'},select:pins}} as const;
type Scan=Prisma.GridScanGetPayload<{select:typeof select}>;
const eligible=(s:Scan):s is Scan&DynamicsScan=>s.status==='COMPLETED'&&s.completedAt!==null&&s.failedPins===0&&s.completedPins===s.totalPins&&s.pins.length===s.totalPins&&s.totalPins>0;
function same(a:Scan,b:Scan){return a.userId===b.userId&&a.campaignId===b.campaignId&&a.keyword===b.keyword&&a.targetBusiness===b.targetBusiness&&a.targetKgmid===b.targetKgmid&&a.targetPlaceId===b.targetPlaceId&&a.targetDomain===b.targetDomain&&a.targetType===b.targetType&&a.network===b.network&&a.trackAiOverviews===b.trackAiOverviews&&a.gridSize===b.gridSize&&a.spacingKm===b.spacingKm;}
async function comparableHistory(s:Scan&DynamicsScan){
 const earlier=await db.gridScan.findMany({where:{userId:s.userId,campaignId:s.campaignId,keyword:s.keyword,targetType:s.targetType,network:s.network,gridSize:s.gridSize,spacingKm:s.spacingKm,trackAiOverviews:s.trackAiOverviews,status:'COMPLETED',failedPins:0,completedAt:{lt:s.completedAt}},orderBy:{completedAt:'desc'},take:30,select});
 return earlier.filter((p):p is Scan&DynamicsScan=>eligible(p)&&same(p,s)&&matchingGrid(p,s));
}
async function calculate(s:Scan&DynamicsScan){
 const earlier=await comparableHistory(s);
 return computeDynamics(s,earlier[0]??null);
}
export async function persistScanDynamics(scanId:string,completedAt:string){
 const s=await db.gridScan.findUnique({where:{id:scanId},select});if(!s||!eligible(s)||s.completedAt.toISOString()!==completedAt||!surfaces.includes(s.targetType))return false;
 const where={scanId_asOfTimestamp_modelVersion:{scanId,asOfTimestamp:s.completedAt,modelVersion:DYNAMICS_MODEL}};
 if(await db.scanDynamics.findUnique({where,select:{id:true}}))return true;
 const summary=await calculate(s);
 await db.scanDynamics.upsert({where,create:{scanId,userId:s.userId,asOfTimestamp:s.completedAt,modelVersion:DYNAMICS_MODEL,summary:summary as unknown as Prisma.InputJsonValue},update:{}});
 return true;
}
export async function readScanDynamics(scanId:string,userId:string){
 const s=await db.gridScan.findFirst({where:{id:scanId,userId},select});if(!s)return null;
 if(!eligible(s)||!surfaces.includes(s.targetType))return {status:'unavailable' as const,surface:s.targetType,network:s.network,trackAi:s.trackAiOverviews,summary:null,momentum:null};
 const existing=await db.scanDynamics.findFirst({where:{scanId,userId,asOfTimestamp:s.completedAt,modelVersion:DYNAMICS_MODEL},select:{summary:true}});
 const earlier=await comparableHistory(s);
 return {status:'ready' as const,surface:s.targetType,network:s.network,trackAi:s.trackAiOverviews,summary:existing?existing.summary as unknown as Dynamics:computeDynamics(s,earlier[0]??null),momentum:computeCompetitorMomentum(s,earlier)};
}
type Fleet=ReturnType<typeof fleetSummary>&{asOf:string};
const cache=new Map<string,{expires:number;value:Promise<Fleet>}>();
async function loadFleet(surface:string,trackAi:boolean,now:number):Promise<Fleet>{
 // Fixed UTC daily publication; no arbitrary slices or per-customer exclusions. One latest
 // eligible reading per owner and market, matched seven-day cadence, mobile network only.
 const rows=await db.$queryRaw<{owner:string;market:string;score:number;time:number}[]>`
 SELECT DISTINCT ON (s."userId",lower(trim(s.city)),lower(trim(s."stateCode")))
 s."userId" AS owner, lower(trim(s.city))||':'||lower(trim(s."stateCode")) AS market,
 (d.summary->'volatility'->>'score')::double precision AS score,
 extract(epoch from d."asOfTimestamp")::double precision*1000 AS time
 FROM "ScanDynamics" d JOIN "GridScan" s ON s.id=d."scanId" AND s."userId"=d."userId" AND s."completedAt"=d."asOfTimestamp"
 WHERE d."modelVersion"=${DYNAMICS_MODEL} AND s.network='mobile' AND s."targetType"=${surface} AND s."trackAiOverviews"=${trackAi}
 AND s.status='COMPLETED' AND s."failedPins"=0 AND s."completedPins"=s."totalPins"
 AND d."asOfTimestamp">=${new Date(now-DAY)} AND d."asOfTimestamp"<${new Date(now)}
 AND (d.summary->>'days')::double precision BETWEEN 6 AND 8
 AND d.summary->'volatility'->>'score' IS NOT NULL
 AND length(trim(s.city))>0 AND length(trim(s."stateCode"))>0
 ORDER BY s."userId",lower(trim(s.city)),lower(trim(s."stateCode")),d."asOfTimestamp" DESC,s.id LIMIT 2000`;
 return {...fleetSummary(rows),asOf:new Date(now).toISOString()};
}
export function readFleetDynamics(surface:string,network:string,trackAi:boolean):Promise<Fleet>{
 const now=Math.floor(Date.now()/DAY)*DAY;
 if(network!=='mobile'||!surfaces.includes(surface))return Promise.resolve({...fleetSummary([]),asOf:new Date(now).toISOString()});
 const key=surface+':'+trackAi,hit=cache.get(key);if(hit&&hit.expires>Date.now())return hit.value;
 const value=loadFleet(surface,trackAi,now).catch(e=>{cache.delete(key);throw e;});cache.set(key,{expires:now+DAY,value});return value;
}
