import {inPack,normalize,signals} from './signals.mjs';
import {compareRanks} from './rankingWins.mjs';

export const measured=p=>!p.review&&['ranked','own_onebox','other_onebox','outside','none'].includes(p.kind);
export const knownAd=p=>Number.isInteger(p.above)&&p.above>=0;
export const firstPlace=p=>!p.review&&(p.kind==='own_onebox'||p.kind==='ranked'&&p.local===1);
export const reviewOf=p=>p.journey||{};
export const fmtShare=n=>n==null?'—':(n*100).toFixed(1)+'%';
export const percent=(n,d)=>d?Math.round(100*n/d)+'%':'—';
const validPower=p=>Number.isFinite(p.power)&&p.power>=0;
export const territoryName=(p,brand)=>!measured(p)||p.kind==='none'?null:firstPlace(p)?brand:p.kind==='other_onebox'?(p.holder||p.competitors?.[0]||null):p.competitors?.[0]||null;
export function market(scan){
 const pins=scan.pins.filter(p=>!p.status||p.status==='COMPLETED');
 const local=pins.filter(measured),top=local.filter(inPack),first=local.filter(firstPlace),below=local.filter(p=>!inPack(p));
 const finder=pins.filter(knownAd),ranked=first.filter(knownAd),paid=ranked.filter(p=>p.above>0);
 const near=below.filter(p=>p.kind==='ranked'&&p.local>=4&&p.local<=10).sort((a,b)=>a.local-b.local||(b.power||0)-(a.power||0));
 const weighted=local.filter(validPower);
 const total=weighted.reduce((n,p)=>n+p.power,0);
 const share=total>0?weighted.filter(inPack).reduce((n,p)=>n+p.power,0)/total:null;
 const leaders=new Map(),rivals=new Map(),colors=new Map();
 const brand=normalize(scan.targetBusiness);
 for(const p of local){
   const name=territoryName(p,scan.targetBusiness);
   if(name){
    const key=normalize(name);
    if(!leaders.has(key))leaders.set(key,{name,keys:[],mine:key===brand});
    leaders.get(key).keys.push(p);
   }
   if(!inPack(p)&&['ranked','outside'].includes(p.kind)){
    for(const name of new Set((p.competitors||[]).slice(0,3))){
     const key=normalize(name);
     if(!key||key===brand)continue;
     if(!rivals.has(key))rivals.set(key,{name,keys:[]});
     if(!rivals.get(key).keys.includes(p))rivals.get(key).keys.push(p);
    }
   }
 }
 const order=map=>[...map.values()].sort((a,b)=>b.keys.length-a.keys.length||a.name.localeCompare(b.name));
 const board=order(leaders),leader=board.find(x=>!x.mine),rival=order(rivals)[0];
 const palette=['#fbad59','#82bcff','#bb97ff','#ef829e','#edda71','#91d5e4'];
 let idx=0;
 for(const entry of board){
   entry.color=entry.mine?'#54deab':palette[idx++]||'hsl('+((idx*137)%360)+' 68% 70%)';
   for(const p of entry.keys)colors.set(p.key,entry);
 }
 const screen=pins.filter(p=>typeof p.journey?.visible==='boolean');
 const visible=screen.filter(p=>p.journey.visible);
 const ads=finder.filter(p=>p.above>0);
 const pairs=[];
 for(const a of ads)for(const b of finder){
   if(a.video&&b.video&&a.local===b.local&&a.kind==='ranked'&&b.kind==='ranked'&&b.above===0&&!a.review&&!b.review)
    pairs.push({a,b,distance:Math.hypot(a.row-b.row,a.col-b.col)});
 }
 const duo=pairs.sort((x,y)=>x.a.local-y.a.local||y.a.above-x.a.above||x.distance-y.distance)[0];
 const panels=local.filter(p=>p.kind.endsWith('onebox'));
 const listing=local.filter(p=>p.kind!=='none');
 const ai=pins.filter(p=>p.shown);
 const sparse=ai.length>0&&ai.length/pins.length<.2;
 const scenario=pins.length===1?'Single location':!listing.length&&ai.length?'AI visibility':
   panels.length&&panels.length>=listing.length*.5?'Single business':
   !ai.length?'Local search':sparse?'Local search + occasional AI':'Local + AI search';
 const pressure=finder.length>0&&ads.length>=finder.length/2;
 return {pins,local,top,first,below,near,weighted,share,finder,ranked,paid,ads,screen,visible,board,leader,colors,rival,duo,panels,ai,sparse,scenario,pressure};
}

export function plan(scan,m){
 const tasks=[];
 const used=new Set();
 const add=(name,body,pins,layer,action='local')=>{
  if(pins.length&&tasks.length<3&&!used.has(name)){tasks.push({name,body,pins,layer,action});used.add(name)}
 };
 const ends=[];
 for(const [key,neg,pos] of [['row','north','south'],['col','west','east']]){
  const values=m.pins.map(p=>p[key]),lo=Math.min(...values),hi=Math.max(...values);
  if(lo===hi)continue;
  for(const [x,label] of [[lo,neg],[hi,pos]]){
   const row=m.pins.filter(p=>p[key]===x);
   if(row.length>=2&&row.every(p=>measured(p)&&!inPack(p)))ends.push({label,row});
  }
 }
 const weak=ends.sort((a,b)=>b.row.length-a.row.length)[0];
 if(weak)add('Review the '+weak.label+' edge','All '+weak.row.length+' locations on this edge missed the top three. Compare their leading listings with the center of the grid.',weak.row,'local');
 if(m.rival)add('Compare with '+m.rival.name,'This rival placed in the top three at '+m.rival.keys.length+' of '+m.below.length+' locations you missed. Check service relevance, reviews and distance.',m.rival.keys,'territory');
 if(m.near.length){
   const best=m.near[0];
   add('Start at '+best.key+' · #'+best.local,'Inspect the listings ahead of you'+(knownAd(best)?best.above?' and the '+best.above+' paid placements above you in Local Finder.':'. No paid placements were recorded above you in Local Finder.':'. Ad position was unmeasured.'),[best],'opportunity');
 }
 const paid=m.paid.length?m.paid:m.ads;
 if(paid.length)add('Check paid competition','Inspect the sponsored listings above your business in Local Finder. Compare the first screen with your local position.',paid,'reality','ads');
 const missing=m.screen.filter(p=>!p.journey.visible&&inPack(p));
 if(missing.length)add('Check first-screen visibility','Your listing ranked in the top three but went undetected on the first readable screen. Check the recording to confirm.',missing,'screen','opening');
 const missed=m.ai.filter(p=>p.ai===false);
 if(missed.length)add('Check AI exclusions','Compare the businesses and sources in the answers that left you out.',missed,'ai','ai');
 if(m.panels.length)add('Inspect single-business results','Check the business Google chose when it showed a single listing.',m.panels,'local');
 if(m.below.length)add('Investigate coverage gaps','Compare your listing with the businesses present where you missed the top three.',m.below,'local');
 if(m.top.length)add('Protect top-three coverage','Review the nearest competitors, hours and contact options in these results.',m.top,'local');
 if(m.ai.length)add('Inspect the AI answers','Check which businesses and websites appeared at each location.',m.ai,'ai','ai');
 if(m.pins.length)add('Repeat this search','Use the same keyword, network and pin coordinates to measure change on the next scan.',m.pins,'local','summary');
 return tasks;
}

// Require exactly matched scans. Apply today's weights to both dates so a census
// revision cannot look like a ranking win.
export function movementSummary(now,history){
 const scans=history.map(old=>compareRanks(now,old)).filter(Boolean).sort((a,b)=>Date.parse(a.old.createdAt)-Date.parse(b.old.createdAt));
 if(!scans.length)return null;
 const c=scans.at(-1),changes=signals(c);
 const valid=c.pairs.filter(x=>measured(x.was)&&measured(x.p));
 const weighted=valid.filter(x=>validPower(x.p));
 const total=weighted.reduce((n,x)=>n+x.p.power,0);
 const power=k=>total?weighted.reduce((n,x)=>n+(inPack(x[k])?x.p.power:0),0)/total:null;
 const ads=c.pairs.filter(x=>knownAd(x.p)&&knownAd(x.was));
 const avg=k=>ads.length?ads.reduce((n,x)=>n+x[k].above,0)/ads.length:null;
 const lists=scans.map(x=>new Map(x.pairs.map(({p,was})=>[p.key,was])));
 const stable=[],breakthrough=[],comparable=[],numeric=[];
 for(const p of now.pins){
   const prior=lists.map(m=>m.get(p.key));
   if(![p,...prior].every(measured))continue;
   comparable.push(p);
   if([p,...prior].every(x=>x.kind==='ranked')){
    numeric.push(p);
    if(prior.every(x=>x.local===p.local))stable.push(p);
   }
   if(inPack(p)&&prior.every(x=>!inPack(x)))breakthrough.push(p);
 }
 return {changes,powerFrom:power('was'),powerTo:power('p'),weighted,ads,avgFrom:avg('was'),avgTo:avg('p'),stable,breakthrough,numeric,comparable,dates:scans.length+1};
}
