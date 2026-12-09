import {noLocalResults,oneBoxOf,localRankOf} from './localRank';
import {pinAi} from './aiFlags';
import {isGoogleSource} from './googleSource';
import type {PinInsights} from './pinInsights';
export const DYNAMICS_MODEL='observed-dynamics-v1';
export const DAY=86400000;
export type DynamicsPin={id:string;rowIdx:number;colIdx:number;lat:number;lng:number;status:string;rankFound:number|null;hasAiOverview:boolean;targetCitedInAi:boolean;proxyMeta:unknown;insights:unknown};
export type DynamicsScan={id:string;targetBusiness:string;targetType:string;trackAiOverviews:boolean;completedAt:Date;pins:DynamicsPin[];totalPins:number};
export type Point={id:string;rowIdx:number;colIdx:number;before:number|null;after:number|null};
const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
const valid=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=1&&x<=20;
const top=(x:number|null)=>valid(x)&&x<=3;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const round=(x:number)=>Math.round(x*10)/10;
const avg=(a:number[])=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
const pct=(n:number,d:number)=>d?round(n*100/d):null;
const slot=(p:DynamicsPin)=>p.rowIdx+':'+p.colIdx;
const coord=(p:DynamicsPin)=>[p.rowIdx,p.colIdx,p.lat,p.lng].join('|');
const localRank=(p:DynamicsPin)=>localRankOf(p.proxyMeta,p.rankFound);
const aiSupported=(s:DynamicsScan)=>s.trackAiOverviews&&['mobile_chrome','mobile_google'].includes(s.targetType);
const complete=(s:DynamicsScan)=>s.totalPins>0&&s.pins.length===s.totalPins&&s.pins.every(p=>p.status==='COMPLETED');
export function matchingGrid(a:DynamicsScan,b:DynamicsScan){
 if(!complete(a)||!complete(b)||a.totalPins!==b.totalPins||a.targetType!==b.targetType||a.trackAiOverviews!==b.trackAiOverviews||a.completedAt>=b.completedAt)return false;
 const old=new Set(a.pins.map(coord)),next=new Set(b.pins.map(coord));
 return old.size===a.totalPins&&next.size===b.totalPins&&[...old].every(k=>next.has(k));
}
function ranked(p:DynamicsPin){
 if(noLocalResults(p.proxyMeta)||oneBoxOf(p.proxyMeta,p.rankFound)!==null)return null;
 const i=p.insights as PinInsights|null;if(i?.v!==1||!Array.isArray(i.finder))return null;
 const m=new Map<string,{name:string;rank:number}>(),dup=new Set<string>();
 for(const r of i.finder){if(r.ad||!valid(r.pos)||typeof r.name!=='string'||!r.name.trim())continue;const k=norm(r.name);if(m.has(k))dup.add(k);m.set(k,{name:r.name,rank:r.pos});}
 for(const k of dup)m.delete(k);
 const top3=[...m.values()].filter(v=>v.rank<=3);return top3.length===3&&new Set(top3.map(v=>v.rank)).size===3?m:null;
}
function names(p:DynamicsPin){
 const i=p.insights as PinInsights|null;
 if(!p.hasAiOverview||i?.v!==1||!i.ai?.shown||pinAi(p).state==='unparsed'||!Array.isArray(i.ai.named))return null;
 return new Set(i.ai.named.filter(v=>typeof v==='string').map(norm));
}
function sources(p:DynamicsPin){
 if(!p.hasAiOverview)return new Set<string>(); // only called on a surface with AIO capture enabled
 const i=p.insights as PinInsights|null;
 if(i?.v!==1||!i.ai?.shown||pinAi(p).state==='unparsed'||!Array.isArray(i.ai.sources))return null;
 const out=new Set<string>();
 for(const s of i.ai.sources){if(typeof s!=='string')continue;const d=s.toLowerCase().trim().replace(/^https?:\/\//,'').replace(/^www\./,'').split(/[/?#]/)[0];if(/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(d)&&!isGoogleSource(d))out.add(d);}
 return out.size?out:null;
}
function distance(a:Set<string>,b:Set<string>){const union=new Set([...a,...b]);return union.size?1-[...a].filter(k=>b.has(k)).length/union.size:0;}
const topSet=(m:Map<string,{name:string;rank:number}>)=>new Set([...m].filter(([,v])=>top(v.rank)).map(([k])=>k));
const point=(p:DynamicsPin,before:number|null,after:number|null):Point=>({id:p.id,rowIdx:p.rowIdx,colIdx:p.colIdx,before,after});
function spatial(s:DynamicsScan){
 const v=s.pins.map(localRank).filter(valid);if(v.length<2)return null;const mean=avg(v)!;
 return clamp(Math.sqrt(avg(v.map(x=>(x-mean)**2))!)/5);
}
export function computeDynamics(current:DynamicsScan,prior:DynamicsScan|null){
 const before=prior&&matchingGrid(prior,current)?prior:null;
 const previous=new Map((before?.pins??[]).map(p=>[coord(p),p]));
 const currentLists=current.pins.flatMap(p=>{const list=ranked(p);return list?[{p,list}]:[];});
 const pairs=currentLists.flatMap(({p,list})=>{const old=previous.get(coord(p)),oldList=old?ranked(old):null;return old&&oldList?[{p,list,old,oldList}]:[];});
 const currentWins=new Map<string,Set<string>>(),counts=new Map<string,{name:string;before:number;after:number;gains:Point[];advances:Point[];adjacent:number;overlap:number}>();
 for(const {p,list} of currentLists)for(const [k,r] of list)if(top(r.rank)){const v=currentWins.get(k)??new Set<string>();v.add(slot(p));currentWins.set(k,v);}
 for(const {p,list,old,oldList} of pairs){
  for(const k of new Set([...list.keys(),...oldList.keys()])){
   if(k===norm(current.targetBusiness))continue;
   const a=oldList.get(k),b=list.get(k),r=counts.get(k)??{name:b?.name??a!.name,before:0,after:0,gains:[],advances:[],adjacent:0,overlap:0};
   if(a&&top(a.rank))r.before++;if(b&&top(b.rank))r.after++;
   if(b&&top(b.rank)&&(!a||!top(a.rank))){r.gains.push(point(p,a?.rank??null,b.rank));if([[1,0],[-1,0],[0,1],[0,-1]].some(([dr,dc])=>currentWins.get(k)?.has((p.rowIdx+dr)+':'+(p.colIdx+dc))))r.adjacent++;if(top(localRank(old))&&!top(localRank(p)))r.overlap++;}
   if(a&&b&&b.rank<=6&&a.rank-b.rank>=3)r.advances.push(point(p,a.rank,b.rank));
   counts.set(k,r);
  }
 }
 const eligiblePinCount=pairs.length;
 const scores=currentLists.flatMap(({p,list})=>{
  const target=localRank(p);if(!valid(target))return []; // unknown target rank is not rank 21
  const previousPin=previous.get(coord(p)),old=previousPin?ranked(previousPin):null;
  const named=aiSupported(current)?names(p):null;
  const candidates=[...list].filter(([k,v])=>k!==norm(current.targetBusiness)&&v.rank>=4&&v.rank<=6).map(([k,v])=>{
   const c=counts.get(k),delta=before&&eligiblePinCount&&c?c.after-c.before:null;
   const velocity=delta===null?0:Math.max(0,delta/eligiblePinCount);
   const oldRank=old?.get(k)?.rank??null,gain=oldRank===null?null:oldRank-v.rank;
   const neighbor=[[1,0],[-1,0],[0,1],[0,-1]].some(([dr,dc])=>currentWins.get(k)?.has((p.rowIdx+dr)+':'+(p.colIdx+dc)));
   const border=v.rank<=5?.6*Number(neighbor)+.4*clamp((gain??0)/4):0;
   const vulnerability=clamp((target-1)/6),aioNamed=named?.has(k)??null;
   const z=-1.65+2.4*velocity+1.55*border+.95*vulnerability+.85*Number(aioNamed===true);
   return {id:p.id,rowIdx:p.rowIdx,colIdx:p.colIdx,name:v.name,rank:v.rank,previousRank:oldRank,gridTop3Delta:delta,adjacentTop3:neighbor,aioNamed,pressureScore:round(100/(1+Math.exp(-z)))};
  }).sort((a,b)=>b.pressureScore-a.pressureScore||a.name.localeCompare(b.name));
  return candidates.length?[candidates[0]]:[];
 });
 const sorted=[...scores].sort((a,b)=>b.pressureScore-a.pressureScore);
 const pressure=avg(sorted.slice(0,Math.max(1,Math.ceil(sorted.length/4))).map(s=>s.pressureScore));
 const alerts=[...counts.values()].filter(r=>r.gains.length>=2||r.advances.length>0).sort((a,b)=>b.overlap-a.overlap||b.gains.length-a.gains.length||b.advances.length-a.advances.length||a.name.localeCompare(b.name)).slice(0,12);
 // Temporal components require paired readable evidence. Rank displacement is common-entity
 // movement only because these captures do not guarantee a complete 20-result list.
 const rankMoves=pairs.flatMap(({list,oldList})=>{const a=[...list].flatMap(([k,r])=>oldList.has(k)?[Math.abs(r.rank-oldList.get(k)!.rank)]:[]);return a.length?[avg(a)!]:[];});
 const rankChurn=avg(rankMoves),packChurn=avg(pairs.map(({list,oldList})=>distance(topSet(list),topSet(oldList))));
 const allPairs=before?current.pins.map(p=>({p,old:previous.get(coord(p))!})):[];
 const aip=aiSupported(current)?allPairs:[];
 const triggerDelta=aip.length?Math.abs(aip.filter(({p})=>p.hasAiOverview).length-aip.filter(({old})=>old.hasAiOverview).length)/aip.length:null;
 const triggerFlip=aip.length?aip.filter(({p,old})=>p.hasAiOverview!==old.hasAiOverview).length/aip.length:null;
 const citationPairs=aip.flatMap(({p,old})=>{const a=sources(old),b=sources(p);return a&&b?[{p,a,b}]:[];});
 const citeChurn=avg(citationPairs.map(({a,b})=>distance(a,b)));
 const sourceGains=new Map<string,Point[]>();
 for(const {p,a,b} of citationPairs)for(const d of b)if(!a.has(d)){const v=sourceGains.get(d)??[];v.push(point(p,null,null));sourceGains.set(d,v);}
 const spatialDispersion=spatial(current),rankComponent=rankChurn===null?null:clamp(rankChurn/6);
 const aiComponent=triggerDelta!==null&&citeChurn!==null?.5*triggerDelta+.5*citeChurn:null;
 // A single scan cannot measure time volatility. Require >= half of the grid and
 // all applicable components; for Maps only, renormalize the non-AIO weights.
 const enough=before!==null&&pairs.length>=Math.ceil(current.totalPins/2)&&rankMoves.length>=Math.ceil(current.totalPins/2)&&spatialDispersion!==null&&rankComponent!==null&&packChurn!==null;
 const full=aiSupported(current);
 const adequateAI=!full||(aiComponent!==null&&citationPairs.length>=Math.ceil(current.totalPins/2));
 const score=enough&&adequateAI?round(100*(.35*rankComponent!+.30*packChurn!+.10*spatialDispersion!+(full?.25*aiComponent!:0))/(full?1:.75)):null;
 const regime=score===null?null:score>=45?'spike':score>=22?'elevated':'normal';
 const matchedLocal=allPairs.filter(({p,old})=>!noLocalResults(p.proxyMeta)&&!noLocalResults(old.proxyMeta));
 const knownAi=aip.filter(({p,old})=>pinAi(p).visible!==null&&pinAi(old).visible!==null);
 const local=current.pins.filter(p=>!noLocalResults(p.proxyMeta)),wins=local.filter(p=>top(localRank(p))),near=local.filter(p=>valid(localRank(p))&&localRank(p)!>=4&&localRank(p)!<=6);
 const momentum=(old:number,newer:number,n:number)=>({before:pct(old,n),after:pct(newer,n),delta:pct(newer-old,n),points:n});
 const aiPins=aiSupported(current)?current.pins:[],known=aiPins.filter(p=>pinAi(p).visible!==null);
 return {modelVersion:DYNAMICS_MODEL,asOf:current.completedAt.toISOString(),priorAt:before?.completedAt.toISOString()??null,days:before?round((current.completedAt.getTime()-before.completedAt.getTime())/DAY):null,totalPins:current.totalPins,matchedLists:pairs.length,
  pressure:{score:pressure===null?null:round(pressure),scoredPins:scores.length,points:sorted.slice(0,20),alerts},
  local:{measured:local.length,top3:wins.length,near:near.length,other:local.length-wins.length-near.length,nearPoints:near.map(p=>point(p,null,localRank(p))),momentum:momentum(matchedLocal.filter(({old})=>top(localRank(old))).length,matchedLocal.filter(({p})=>top(localRank(p))).length,matchedLocal.length),losses:matchedLocal.filter(({p,old})=>top(localRank(old))&&!top(localRank(p))).map(({p,old})=>point(p,localRank(old),localRank(p)))},
  ai:{supported:aiSupported(current),triggered:aiPins.filter(p=>p.hasAiOverview).length,measured:aiPins.length,known:known.length,visible:known.filter(p=>pinAi(p).visible===true).length,momentum:momentum(knownAi.filter(({old})=>pinAi(old).visible===true).length,knownAi.filter(({p})=>pinAi(p).visible===true).length,knownAi.length),losses:knownAi.filter(({p,old})=>pinAi(old).visible===true&&pinAi(p).visible===false).map(({p})=>point(p,1,0)),sourceGains:[...sourceGains].filter(([,v])=>v.length>=2).sort((a,b)=>b[1].length-a[1].length).slice(0,8).map(([domain,points])=>({domain,points}))},
  volatility:{score,regime,rankChurn:rankComponent===null?null:round(100*rankComponent),packTurnover:packChurn===null?null:round(100*packChurn),aioChurn:aiComponent===null?null:round(100*aiComponent),triggerFlip:triggerFlip===null?null:round(100*triggerFlip),citationTurnover:citeChurn===null?null:round(100*citeChurn),spatial:spatialDispersion===null?null:round(100*spatialDispersion),citationCompared:citationPairs.length,rankCompared:rankMoves.length}};
}
export type Dynamics=ReturnType<typeof computeDynamics>;
export type FleetRow={owner:string;market:string;score:number;time:number};
export function fleetSummary(rows:FleetRow[]){
 const one=new Map<string,FleetRow>();
 for(const r of [...rows].sort((a,b)=>b.time-a.time)){if(!r.owner||!r.market||!Number.isFinite(r.score)||r.score<0||r.score>100)continue;const key=JSON.stringify([r.owner,r.market]);if(!one.has(key))one.set(key,r);}
 const owners=new Map<string,number>(),markets=new Map<string,number[]>();
 for(const r of one.values()){owners.set(r.owner,(owners.get(r.owner)??0)+1);const a=markets.get(r.market)??[];a.push(r.score);markets.set(r.market,a);}
 if(owners.size<5||markets.size<10||[...owners.values()].some(n=>n>one.size*.35))return {status:'insufficient' as const,score:null,spikeShare:null};
 const med=(v:number[])=>{const a=[...v].sort((a,b)=>a-b);return a.length%2?a[(a.length-1)/2]:(a[a.length/2-1]+a[a.length/2])/2;};
 const scores=[...markets.values()].map(med),score=med(scores),share=scores.filter(v=>v>=45).length/scores.length;
 return {status:share>.30?'spike' as const:score>=22?'elevated' as const:'normal' as const,score:Math.round(score/5)*5,spikeShare:Math.round(share*20)*5};
}
