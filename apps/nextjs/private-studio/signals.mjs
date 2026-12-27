import {rankLabel,places} from './rankingWins.mjs';
export const normalize=name=>(name||'').trim().toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ');
const ranked=p=>p.kind==='ranked'&&p.local>0&&p.local<=20;
export const inPack=p=>p.kind==='own_onebox'||(ranked(p)&&p.local<=3);
const list=p=>['ranked','outside'].includes(p.kind)&&p.competitors?.length===3&&new Set(p.competitors.map(normalize).filter(Boolean)).size===3;
const measured=p=>['ranked','outside','other_onebox','own_onebox','none'].includes(p.kind);
export const aiRead=p=>p.shown===true&&typeof p.ai==='boolean';
export function opportunities(pins){
  const power=pins.filter(p=>Number.isFinite(p.power)&&p.power>0).map(p=>p.power).sort((a,b)=>a-b);
  const high=power[Math.floor(power.length/2)]??Infinity;
  return pins.map(p=>{
    const close=ranked(p)&&p.local>=4&&p.local<=10&&!p.review;
    const valuable=Number.isFinite(p.power)&&p.power>=high;
    const missing=aiRead(p)&&!p.ai;
    const contested=list(p)&&p.competitors.length===3&&!inPack(p);
    const tier=!close?0:valuable&&(missing||contested)?3:valuable||missing||contested?2:1;
    return {p,tier,valuable,missing,contested};
  }).sort((a,b)=>b.tier-a.tier||Number(b.missing)-Number(a.missing)||(b.p.power||0)-(a.p.power||0)||a.p.local-b.p.local);
}
export function signals(c){
  const moves=new Map(),entered=[],lost=[],aiGains=[],aiLosses=[],aiPairs=[],overtakes=new Map(),territory=new Map();
  let fullLists=0;
  for(const pair of c?.pairs||[]){
    const {p,was}=pair;
    if(aiRead(p)&&aiRead(was)){
      aiPairs.push(pair);
      if(p.ai&&!was.ai)aiGains.push(pair);
      if(was.ai&&!p.ai)aiLosses.push(pair);
    }
    if(p.review||was.review)continue;
    if(measured(p)&&measured(was)&&inPack(was)!==inPack(p))(inPack(p)?entered:lost).push(pair);
    if(ranked(p)&&ranked(was)&&p.local!==was.local)moves.set(p.key,{...pair,delta:was.local-p.local});
    if(!list(p)||!list(was))continue;
    const before=was.competitors.map(normalize),after=p.competitors.map(normalize);
    const target=normalize(c.now.targetBusiness);
    fullLists++;
    for(const name of new Set([...before,...after])){
      if(name===target)continue;
      const i=before.indexOf(name),j=after.indexOf(name);
      const row=territory.get(name)||{name:p.competitors[j]||was.competitors[i],start:0,end:0,gains:[]};
      if(i!==-1)row.start++;
      if(j!==-1)row.end++;
      if(i===-1&&j!==-1)row.gains.push(pair);
      territory.set(name,row);
      // A missing rival can only be called displaced if we have a complete three-pack.
      if(ranked(was)&&ranked(p)&&p.local<was.local&&after[p.local-1]===target&&
        (was.local>3||before[was.local-1]===target)&&i!==-1&&i+1<was.local&&(j===-1||j+1>p.local)){
        const rivals=overtakes.get(name)||{name:row.name,wins:[]};
        rivals.wins.push(pair);overtakes.set(name,rivals);
      }
    }
  }
  const leaders=[...territory.values()].filter(x=>x.end>x.start).sort((a,b)=>(b.end-b.start)-(a.end-a.start));
  const up=[...moves.values()].filter(x=>x.delta>0).sort((a,b)=>b.delta-a.delta);
  const down=[...moves.values()].filter(x=>x.delta<0).sort((a,b)=>a.delta-b.delta);
  return {moves,up,down,entered,lost,aiPairs,aiGains,aiLosses,leaders,fullLists,rivals:[...overtakes.values()].sort((a,b)=>b.wins.length-a.wins.length)};
}
export function reelChoices(c){
  if(!c)return [];
  const {aiPairs,aiGains,entered,rivals}=signals(c);
  const modes=[];
  if(c.hero)modes.push({...c,mode:'rank',label:'Ranking wins'});
  const make=(mode,label,wins,headline,stat,summary,detail,caption,more={})=>{
    const hero=wins[0];
    modes.push({...c,mode,label,wins,hero,headline,stat,summary,detail,
      caption:caption+' 📈\n\n“'+c.now.keyword+'” · '+c.city+'\n'+summary+'\n'+c.from+' → '+c.to+' · Google mobile search',...more});
  };
  if(aiGains.length&&c.now.trackAiOverviews!==false){
    const a=aiPairs.filter(x=>x.was.ai).length,b=aiPairs.filter(x=>x.p.ai).length;
    make('ai','AI wins',aiGains,'New AI appearances',String(aiGains.length),places(aiGains.length)+' gained AI inclusion.',
      'Included at '+a+' → '+b+' of '+places(aiPairs.length)+' with two readable AI answers.',
      c.now.targetBusiness+' appeared in Google’s AI answer at '+places(aiGains.length)+' where it was previously absent. '+a+' → '+b+' inclusions across '+aiPairs.length+' paired answers.',{pairs:aiPairs});
  }
  const tracked=c.pairs.filter(({p,was})=>!p.review&&!was.review&&measured(p)&&measured(was));
  const start=tracked.filter(x=>inPack(x.was)).length,end=tracked.filter(x=>inPack(x.p)).length;
  if(tracked.length===c.pairs.length&&end>start&&entered.length){
    const pct=n=>+(100*n/tracked.length).toFixed(1)+'%';
    const gain=places(end-start);
    const stat=pct(start)+' → '+pct(end);
    const label='Top 3 at '+end+' of '+places(tracked.length)+'.';
    const formerly=!c.old.oneName&&c.old.recordedBusiness&&c.old.recordedBusiness!==c.now.targetBusiness?' Previously tracked as '+c.old.recordedBusiness+'.':'';
    make('market','Market takeover',entered,'Local top 3 coverage',stat,label,'Net gain of '+gain+' in the local top 3.',
      c.now.targetBusiness+' went from '+start+' to '+end+' of '+places(tracked.length)+' in the local top 3 ('+stat+').'+formerly,
      {pairs:tracked,full:end===tracked.length});
  }
  // Keep the latest household weights fixed across both dates. Name the
  // matched subset, including when some pins were flagged for rank review.
  const weighted=tracked.filter(x=>Number.isFinite(x.p.power)&&x.p.power>0);
  const total=weighted.reduce((sum,x)=>sum+x.p.power,0);
  const weight=key=>Math.round(1000*weighted.reduce((n,x)=>n+(inPack(x[key])?x.p.power:0),0)/total)/10;
  const entries=entered.filter(x=>weighted.includes(x)).sort((a,b)=>b.p.power-a.p.power);
  if(total>0&&entries.length&&weight('p')>weight('was')){
   const value=weight('was')+'% → '+weight('p')+'%';
   make('power','Top 3 buying power',entries,'Top 3 buying power',value,
     'Estimated household buying power in the top 3.',
     'Fixed household weights across '+places(weighted.length)+'.',
     c.now.targetBusiness+' grew its share of estimated household buying power covered by top-three rankings from '+weight('was')+'% to '+weight('p')+'% across '+places(weighted.length)+' with comparable data.',{pairs:weighted});
  }
  for(const {name,wins} of rivals){
    make('rival:'+normalize(name),'Competitor wins · '+name,wins,'Moved ahead',places(wins.length),
      'Overtook '+name+' at '+places(wins.length)+'.',rankLabel(wins[0].was)+' → '+rankLabel(wins[0].p)+' at '+wins[0].p.key,
      c.now.targetBusiness+' passed '+name+' in local results.',{opponent:name});
  }
  return modes;
}
export function recommendation(scan){
 const pins=scan.pins;
 if(!pins.some(p=>ranked(p)||p.kind?.endsWith('onebox'))&&pins.some(aiRead))return 'ai';
 return pins.filter(aiRead).length>=Math.max(1,pins.length*.2)?'dual':'local';
}
