import {intel,localFirst,intro} from './experience';
import React from 'react';
import {ArrowUpRight,ArrowDownRight,Target,ArrowRight,MessageSquare,History,MapPin,Video,Clapperboard,BookOpen,ChevronRight,TrendingUp} from 'lucide-react';
import {s,all,loc,relative,filters,top} from './data';
import {input} from './input';
import {near,changes,previous,summary,byKey} from './insights';

export function Summary({show,classic}){
 return <div className="insight-strip">
  <div><TrendingUp size={17}/><span>{localFirst?intro:summary}</span></div>
  <div>{classic&&<a href={'/scans/'+classic}>Switch to Classic</a>}
   {!input.brand&&<a aria-label="Send feedback by email" href={'mailto:support@stakeoutsearch.com?subject='+encodeURIComponent('Reporting 2.0 feedback')}><MessageSquare size={14}/>Feedback</a>}
  </div>
 </div>
}
export function Opportunities({p,open,choose}){
 const current=byKey.get(p.key);
 return <section className="op-list">
 <div><strong>{near.length?near.length+' ranked #4–10':'No confirmed positions #4–10'}</strong>
 <details><summary>How priorities work</summary><p>Start with #4–10. High priority requires an above-median or median share of estimated buying power and either a complete rival top three or a readable AI answer that omitted the business. Medium means one or more of these signals. Other near misses are marked Watch. Missing evidence adds no weight.</p>
 <p>Buying power uses median household income × owner-occupied homes, divided among pins in the same tract. The percentage is a share of the grid estimate. It does not predict sales.</p></details></div>
 {near.length?<><div className="op-scroll">{near.map(o=><button key={o.p.key} aria-pressed={o.p.key===p.key} onClick={()=>choose(o.p)}>
 <b>{o.p.key}</b> {loc(o.p)}</button>)}</div>
 <div className="op-current"><span>{p.key} · {relative(p)} · {loc(p)}{current.valuable?' · Higher buying power':''}{p.power!=null?' · '+(p.power*100).toFixed(1)+'% share':' · No buying-power estimate'}{current.missing?' · Missing from AI':''}{current.contested?' · Three rivals ahead':''}</span><button onClick={()=>open(p,near.some(o=>o.p===p)?near.map(o=>o.p):all,'local')}>Inspect <ChevronRight size={14}/></button></div></>:<p>Review the local layer for existing wins or gaps outside this range.</p>}
 </section>
}

export function Highlights({open,jump,history,opportunity}){
 const {up,down,entered,lost,aiGains,aiLosses,leaders,fullLists}=changes;
 const leader=leaders[0];
 const rows=[];
 function add(label,arr,detail,layer='local',tone='positive'){
   if(arr.length)rows.push({label,arr,detail,layer,tone});
 }
 if(previous){
  const display=x=>x&&x.p.key+' · '+loc(x.was)+' → '+loc(x.p);
  const biggest=arr=>arr.filter(x=>x.delta===arr[0]?.delta);
  for(const [label,items,tone] of [['Biggest climb',up,'positive'],['Biggest drop',down,'negative']]){
    const group=biggest(items);
    if(group.length)add(label,group,display(group[0])+(group.length>1?' +'+(group.length-1)+' tied':''),'local',tone);
  }
  add('New top 3',entered,entered.length+' entered');
  add('Lost top 3',lost,lost.length+' confirmed exits','local','negative');
  add('New AI inclusions',aiGains,aiGains.length+' gained','ai');
  add('Lost AI inclusions',aiLosses,aiLosses.length+' lost','ai','negative');
  if(leader)add('Competitor gaining ground',leader.gains,leader.name+' · '+leader.start+' → '+leader.end+' of '+fullLists,'local','neutral');
 }
 return <section className="highlights panel">
  <div className="high-head"><div><h2>{previous?'Biggest wins & losses':'Where to focus'}</h2>
  <span>{previous?previous.from+' → '+previous.to+' · Same locations'+(all.some(p=>p.review)?' · Flagged moves excluded':''):input.history===null?'History unavailable. Reload to retry.':'Repeat this keyword on the same grid to track gains and losses.'}</span></div>
  <button onClick={history}><History size={15}/>History</button></div>
  <div className="high-grid">
   <button onClick={opportunity}><span><Target size={16}/>Opportunity map</span><b>{near.length?near.length+' ranked #4–10':'No pins at #4–10'}</b><small>{near.length?'Start with '+near[0].p.key+' · '+loc(near[0].p):'View the full grid'}</small></button>
   {rows.map(({label,arr,detail,layer,tone})=>{
    const pins=arr.map(x=>x.p),first=pins[0],dir=tone==='negative';
    return <button className={tone} key={label} onClick={()=>{
      const which=new Set(pins.map(p=>p.key));jump({id:'trend-'+label,fn:p=>which.has(p.key),label,layer});
      if(pins.length===1)open(first,pins,layer);
    }}><span>{dir?<ArrowDownRight size={16}/>:<ArrowUpRight size={16}/>}{label}</span><b>{detail}</b><small>{pins.length===1?'Inspect '+first.key:'Show '+pins.length+' on map'}</small></button>;
   })}
   {!previous&&<button onClick={()=>jump(filters[0])}><span><MapPin size={16}/>Local coverage</span><b>{all.filter(top).length} top-three locations</b><small>Explore local results</small></button>}
   {previous&&!rows.length&&<p>No confirmed movement for the metrics compared.</p>}
  </div>
 </section>
}
export function MobileBar({tab,go,show,opportunity,point,open}){
 return <div role="navigation" aria-label="Quick actions" className="mobile-bar">
  <button onClick={()=>{go(0);requestAnimationFrame(()=>document.querySelector('.mapcard')?.scrollIntoView({block:'start'}))}}><MapPin/>Map</button>
  <button onClick={opportunity}><Target/>Focus</button>
  <button onClick={()=>open(point,all,point.video?'play':'summary')}><Video/>Evidence</button>
  <button aria-pressed={tab===5} onClick={()=>go(5)}><History/>History</button>
  <button onClick={()=>show('story')}><BookOpen/>Story</button>
 </div>
}
