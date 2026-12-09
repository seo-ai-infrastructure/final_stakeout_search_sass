import {matchingGrid,type DynamicsScan,type DynamicsPin} from './searchDynamics';
import {noLocalResults,oneBoxOf,localRankOf} from './localRank';
import {pinAi} from './aiFlags';
import type {PinInsights} from './pinInsights';
const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
const coord=(p:{rowIdx:number;colIdx:number})=>p.rowIdx+':'+p.colIdx;
const valid=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=1&&x<=20;
const round=(x:number)=>Math.round(x*10)/10;
const pct=(n:number,d:number)=>d?round(100*n/d):null;
type Rank={name:string;rank:number};
type Reading={ranks:Map<string,Rank>;depth:number;named:Map<string,string>|null;pin:DynamicsPin};
function reading(p:DynamicsPin,scan:DynamicsScan):Reading{
 const ranks=new Map<string,Rank>(),positions=new Map<number,Set<string>>(),duplicates=new Set<string>();
 const i=p.insights as PinInsights|null;
 if(!noLocalResults(p.proxyMeta)&&oneBoxOf(p.proxyMeta,p.rankFound)===null&&i?.v===1&&Array.isArray(i.finder)){
  for(const v of i.finder){
   if(v.ad||!valid(v.pos)||typeof v.name!=='string'||!norm(v.name))continue;
   const key=norm(v.name),pos=v.pos;
   if(ranks.has(key))duplicates.add(key);
   ranks.set(key,{name:v.name,rank:pos});
   const at=positions.get(pos)??new Set<string>();at.add(key);positions.set(pos,at);
  }
  for(const k of duplicates)ranks.delete(k);
 }
 let depth=0;
 for(let n=1;n<=20;n++){const at=positions.get(n);if(!at||at.size!==1||!ranks.has([...at][0]))break;depth=n;}
 // Named-list coverage is not a claim of all possible AIO citations.
 const named=scan.trackAiOverviews&&['mobile_chrome','mobile_google'].includes(scan.targetType)
  ? !p.hasAiOverview?new Map<string,string>()
   : i?.v===1&&i.ai?.shown&&pinAi(p).state!=='unparsed'&&Array.isArray(i.ai.named)&&i.ai.named.length>0
    ?new Map(i.ai.named.filter(v=>typeof v==='string'&&norm(v)).map(v=>[norm(v),v]))
    :null
  :null;
 return {ranks,depth,named,pin:p};
}
const rankAt=(v:Reading,k:string)=>v.ranks.get(k)?.rank??null;
export function largestGainCluster(points:{rowIdx:number;colIdx:number}[]){
 const todo=new Set(points.map(coord));let max=0;
 while(todo.size){
  const start=todo.values().next().value as string;todo.delete(start);const queue=[start];
  for(let i=0;i<queue.length;i++){const [r,c]=queue[i].split(':').map(Number);for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]){const k=(r+dr)+':'+(c+dc);if(todo.delete(k))queue.push(k);}}
  max=Math.max(max,queue.length);
 }
 return max;
}
export function computeCompetitorMomentum(current:DynamicsScan,earlier:DynamicsScan[]){
 const seenTimes=new Set<number>([current.completedAt.getTime()]);
 const scans=[...earlier].sort((a,b)=>b.completedAt.getTime()-a.completedAt.getTime()).filter(s=>{
  const t=s.completedAt.getTime();if(seenTimes.has(t)||s.targetBusiness!==current.targetBusiness||!matchingGrid(s,current))return false;seenTimes.add(t);return true;
 }).slice(0,11).reverse().concat(current);
 const dates=scans.map(s=>s.completedAt.toISOString());
 const maps=scans.map(s=>new Map(s.pins.map(p=>[coord(p),reading(p,s)])));
 const points=[...current.pins].sort((a,b)=>a.rowIdx-b.rowIdx||a.colIdx-b.colIdx).map(p=>({id:p.id,rowIdx:p.rowIdx,colIdx:p.colIdx}));
 const keys=points.map(coord),last=maps.length-1,index=new Map(keys.map((k,i)=>[k,i]));
 // Hold the denominator fixed across the displayed history for each metric.
 const top3Keys=keys.filter(k=>maps.every(m=>m.get(k)!.depth>=3));
 const top10Keys=keys.filter(k=>maps.every(m=>m.get(k)!.depth>=10));
 const aiKeys=keys.filter(k=>maps.every(m=>m.get(k)!.named!==null));
 const rivals=new Map<string,string>();
 for(const map of maps)for(const read of map.values()){
  for(const [key,v] of read.ranks)if(key!==norm(current.targetBusiness))rivals.set(key,v.name);
  for(const [key,name] of read.named??[])if(key!==norm(current.targetBusiness))rivals.set(key,name);
 }
 const footprint=(m:Map<string,Reading>,ks:string[],name:string,depth:number)=>ks.filter(k=>{const r=rankAt(m.get(k)!,name);return r!==null&&r<=depth;});
 const delta=(a:number|null,b:number|null)=>a===null||b===null?null:round(b-a);
 const rows=[...rivals].map(([key,name])=>{
  const series=maps.map((m,i)=>{
   const top3=footprint(m,top3Keys,key,3);
   return {date:dates[i],top3:pct(top3.length,top3Keys.length),top10:pct(footprint(m,top10Keys,key,10).length,top10Keys.length),aiNamed:pct(aiKeys.filter(k=>m.get(k)!.named!.has(key)).length,aiKeys.length),territory:top3.map(k=>index.get(k)!)};
  });
  const first=series[0],latest=series[last],prev=last>0?series[last-1]:null;
  const old=new Set(first.territory),end=new Set(latest.territory);
  const gained=last?latest.territory.filter(k=>!old.has(k)):[],lost=last?first.territory.filter(k=>!end.has(k)):[];
  const commonRanks=last?keys.flatMap(k=>{
   const a=rankAt(maps[0].get(k)!,key),b=rankAt(maps[last].get(k)!,key);
   return a!==null&&b!==null?[a-b]:[];
  }):[];
  const overlap=gained.filter(idx=>{
   const k=keys[idx],a=localRankOf(maps[0].get(k)!.pin.proxyMeta,maps[0].get(k)!.pin.rankFound),b=localRankOf(maps[last].get(k)!.pin.proxyMeta,maps[last].get(k)!.pin.rankFound);
   return a!==null&&a>=1&&a<=3&&b!==null&&b>3;
  });
  const positiveSteps=series.slice(1).filter((s,i)=>s.top3!==null&&series[i].top3!==null&&s.top3>series[i].top3!).length;
  return {key,name,series,top3Pins:latest.territory.length,top10Pins:footprint(maps[last],top10Keys,key,10).length,top3Delta:last?delta(first.top3,latest.top3):null,latestDelta:prev?delta(prev.top3,latest.top3):null,top10Delta:last?delta(first.top10,latest.top10):null,aiDelta:last?delta(first.aiNamed,latest.aiNamed):null,positiveSteps,
    rankMovement:commonRanks.length?round(commonRanks.reduce((s,n)=>s+n,0)/commonRanks.length):null,rankCompared:commonRanks.length,improvedPins:commonRanks.filter(n=>n>0).length,declinedPins:commonRanks.filter(n=>n<0).length,
    gained,lost,overlap,largestGainCluster:largestGainCluster(gained.map(k=>points[k]))};
 });
 rows.sort((a,b)=>(b.top3Delta??0)-(a.top3Delta??0)||(b.top10Delta??0)-(a.top10Delta??0)||b.improvedPins-a.improvedPins||b.top3Pins-a.top3Pins||b.top10Pins-a.top10Pins||a.name.localeCompare(b.name));
 return {dates,scanIds:scans.map(s=>s.id),points,top3Eligible:top3Keys.map(k=>index.get(k)!),top3Measured:top3Keys.length,top10Measured:top10Keys.length,aiMeasured:aiKeys.length,totalPins:points.length,rows};
}
export type CompetitorMomentum=ReturnType<typeof computeCompetitorMomentum>;
