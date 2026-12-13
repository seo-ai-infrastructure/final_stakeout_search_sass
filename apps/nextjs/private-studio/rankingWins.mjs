// Only compare observations from complete, geographically identical Chrome searches.
const identity=['keyword','targetBusiness','targetDomain','city','stateCode','targetType','network','trackAiOverviews','gridSize','centerLat','centerLng','spacingKm','totalPins'];
const complete=s=>s?.status==='COMPLETED' && s.failedPins===0 && s.totalPins>0 &&
  s.completedPins===s.totalPins && s.pins?.length===s.totalPins && s.pins.every(p=>p.status==='COMPLETED'&&
    p.key==='R'+(p.row+1)+'C'+(p.col+1)&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)) &&
  new Set(s.pins.map(p=>p.key)).size===s.totalPins;
const ranked=p=>p.kind==='ranked' && Number.isInteger(p.local) && p.local>=1 && p.local<=20;
const top=p=>p.kind==='own_onebox'||(ranked(p)&&p.local<=3);
const measured=p=>ranked(p)||['outside','own_onebox','other_onebox','none'].includes(p.kind);
export const rankLabel=p=>ranked(p)?'#'+p.local:p.kind==='outside'?'20+':p.kind==='own_onebox'?'Your 1-Box':p.kind==='other_onebox'?'Rival 1-Box':'—';
export const places=n=>n+' location'+(n===1?'':'s');

export function compareRanks(now,old,zone='America/New_York',{verifiedOnly=false}={}){
  if(!complete(now)||!complete(old)||identity.some(k=>old[k]!==now[k])||
    !(Date.parse(old.createdAt)<Date.parse(now.createdAt)))return null;
  const before=new Map(old.pins.map(p=>[p.key,p]));
  const pairs=now.pins.map(p=>({p,was:before.get(p.key)}));
  if(pairs.some(({p,was})=>!was||was.lat!==p.lat||was.lng!==p.lng))return null;
  const comparable=pairs.filter(({p,was})=>(!verifiedOnly||(!p.review&&!was.review))&&measured(p)&&measured(was));
  const start=comparable.filter(x=>top(x.was)).length,end=comparable.filter(x=>top(x.p)).length;
  const wins=pairs.filter(({p,was})=>!p.review&&!was.review&&ranked(p)&&
    ((ranked(was)&&p.local<was.local)||(was.kind==='outside'&&was.local==null)))
    .map(({p,was})=>({p,was,change:ranked(was)?was.local-p.local:null,entered:!top(was)&&top(p)}))
    .sort((a,b)=>Number(b.p.local===1)-Number(a.p.local===1)||Number(b.entered)-Number(a.entered)||
      (b.change??0)-(a.change??0)||a.p.local-b.p.local||a.p.key.localeCompare(b.p.key));
  const fmt=(d,clock=false)=>new Date(d).toLocaleString('en-US',{timeZone:zone,month:'short',day:'numeric',year:'numeric',
    ...(clock?{hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'}:{})});
  const sameDay=fmt(old.createdAt)===fmt(now.createdAt);
  const from=fmt(old.createdAt,sameDay),to=fmt(now.createdAt,sameDay);
  const city=[now.city,now.stateCode].filter(Boolean).join(', ');
  const hero=wins[0],n=comparable.length;
  const population=n===pairs.length?places(n):n+' verified locations';
  const coverage=start===end?'Local top 3 held at '+end+' of '+population+'.':
    'Local top 3 moved from '+start+' to '+end+' of '+population+'.';
  const headline=hero?.p.local===1?'Reached #1':hero?.entered?'Cracked the top 3':
    hero?.change?'Up '+hero.change+' position'+(hero.change===1?'':'s'):'Into the top 20';
  const highlight=hero?.p.local===1?'Took the #1 spot':hero?.entered?'Broke into the local top 3':'Climbed in local search';
  const caption=hero?`${highlight} for “${now.keyword}”${city?' in '+city:''} 📈\n\n${now.targetBusiness} moved up at ${places(wins.length)}, including ${rankLabel(hero.was)} → ${rankLabel(hero.p)} at ${hero.p.key}.\n${coverage}\n\n${from} → ${to} · Google mobile search`:'';
  return {now,old,pairs,wins,hero,city,from,to,caption,headline,coverage,start,end,n};
}

export function comparisons(now,history,zone){
  const cutoff=Date.parse(now.createdAt)-30*86400000;
  return (history||[]).map(old=>compareRanks(now,old,zone,{verifiedOnly:true})).filter(Boolean)
    .sort((a,b)=>Date.parse(a.old.createdAt)-Date.parse(b.old.createdAt))
    .map(c=>({...c,recent:Date.parse(c.old.createdAt)>=cutoff}));
}
export const preferred=list=>list.find(c=>c.recent&&c.wins.length)||list.find(c=>c.recent)||list.at(-1);
