import React,{useState} from 'react';
import {ArrowRight,ArrowUpRight,MapPin,Play,Columns2,ChevronRight,Eye,Phone,MousePointerClick,Star,TrendingUp,Target,Crown,Layers3,ChartNoAxesColumnIncreasing,ShieldCheck,Clock3,ChevronsDown,Map as MapIcon} from 'lucide-react';
import {s,all,loc,filters,stamp,top,business} from './data';
import {input} from './input';
import {intel as m,actions,localFirst,intro,lenses,filterFor} from './experience';
import {movementSummary,percent,fmtShare,knownAd} from './local.mjs';
import {thumbnail} from './StudioProof';
const count=(rows,fn)=>rows.filter(fn).length;
const noun=(n,t='location')=>n+' '+t+(n===1?'':'s');
const score=(a,b)=>a.length+' of '+b.length;
const matched=()=>m.pins.filter(p=>p.journey?.first!=null);
export function LocalBand({setFilter,active,power}){
 const cards=[];
 const add=(label,value,detail,pins,layer,Icon,tone)=>cards.push({label,value,detail,pins,layer,Icon,tone});
 const rate=(label,rows,den,layer,Icon,tone)=>{
   if(den.length)add(label,percent(rows.length,den.length),score(rows,den),rows,layer,Icon,tone);
 };
 rate('Local top 3',m.top,m.local,'local',MapPin,'mint');
 rate('First locally',m.first,m.local,'local',Crown,'gold');
 if(m.share!=null)add('Top 3 buying power',fmtShare(m.share),m.weighted.length===all.length?'Household estimate':m.weighted.length+' weighted pins',m.weighted.filter(top),'local',Layers3,'sky');
 if(m.ranked.length)rate('Ads above #1',m.paid,m.ranked,'reality',ChartNoAxesColumnIncreasing,'coral');
 else rate('Ads above listing',m.ads,m.finder,'reality',ChartNoAxesColumnIncreasing,'coral');
 if(m.screen.length)rate('First screen',m.visible,m.screen,'screen',Eye,'mint');
 else if(m.ai.length)rate('AI shown',m.ai,all,'ai',Eye,'lilac');
 else if(m.panels.length)rate('Single business',m.panels,m.local,'local',Eye,'sky');
 add('Ranked #4–10',m.near.length,'Near the top 3',m.near,'opportunity',Target,'gold');
 return <section className="li-band panel" aria-label="Local search scorecard" style={{'--num':cards.length}}>
 {cards.map(({label,value,detail,pins,layer,Icon,tone})=>{
  const f=filterFor(label,pins,layer);
  return <button key={label} className={'li-'+tone} disabled={!pins.length&&Icon!==Layers3} aria-pressed={active.id===f.id} onClick={()=>{if(Icon===Layers3&&all.length>1)power();else if(pins.length)setFilter(active.id===f.id?filters[0]:f)}}>
    <span><Icon size={15}/>{label}</span><b>{value}</b><small>{detail}</small>
  </button>;
 })}</section>
}
export function RealityBar({reality,leaders,layer,go}){
 const screened=m.screen.length;
 return <section className="li-switch" aria-label="Explore market">
  <div>{lenses.length>0&&<button aria-pressed={layer==='reality'} onClick={reality}><Columns2/>Green Grid vs. Reality</button>}
   {m.board.length>0&&<button aria-pressed={layer==='territory'} onClick={leaders}><MapIcon/>Territory</button>}</div>
  {screened>0?<button className="li-fact" onClick={()=>go(4)}><Eye/>First results <strong>{score(m.visible,m.screen)}</strong><ChevronRight/></button>:
   m.ai.length>0&&localFirst?<button className="li-fact" onClick={()=>go(1)}>AI Overviews <strong>{score(m.ai,all)}</strong><ChevronRight/></button>:
   m.leader?<button className="li-fact" onClick={()=>go(2)}>Top rival <strong>{m.leader.name} · {m.leader.keys.length} first</strong><ChevronRight/></button>:null}
 </section>;
}
export function Priorities({jump,open}){
 if(!actions.length)return null;
 return <section className="li-section li-plan panel">
  <div className="li-head"><div><small>Action plan</small><h2>Where to focus next</h2></div><span>{s.keyword}</span></div>
  <div className="li-cards">{actions.map(({name,body,pins,layer,action},i)=>{
   const proof=pins.filter(p=>p.video||p.media);
   return <article key={name}><span>0{i+1} <i/> {noun(pins.length)}</span><h3>{name}</h3><p>{body}</p>
    <div><button onClick={()=>jump(filterFor(name,pins,layer))}><MapPin/>Explore on map</button>
    <button onClick={()=>open(proof[0]||pins[0],proof.length?proof:pins,action)}>{proof.length?<><Play/>Watch evidence</>:<>Inspect results<ArrowUpRight/></>}</button></div>
   </article>
  })}</div>
 </section>
}
export function Battle({jump,compare,open}){
 const [selected,change]=useState(m.leader?.name||m.board[0]?.name);
 const row=m.board.find(x=>x.name===selected)||m.board[0];
 if(!row)return null;
 const known=m.board.reduce((a,b)=>a+b.keys.length,0),rival=m.rival;
 const wins=row.keys;
 const ahead=wins.filter(p=>!top(p));
 return <section className="li-section li-battle panel">
 <div className="li-head"><div><small>Competitive territory</small><h2>Who ranks first?</h2></div>
 <button onClick={()=>jump(filterFor('First place',m.board.flatMap(x=>x.keys),'territory'))}><MapIcon/>Open territory map</button></div>
 <div className="li-two"><div className="li-ranking">
 {m.board.map(r=><button key={r.name} style={{'--t':r.color}} aria-pressed={r===row} onClick={()=>change(r.name)}><i/><span>{r.name}{r.mine?' · You':''}</span><b>{r.keys.length}</b>
 <em style={{width:100*r.keys.length/known+'%'}}/></button>)}
 </div><div className="li-rival" style={{'--t':row.color}}>
 <small>{row.name}</small><strong>{percent(wins.length,known)} <span>first at {wins.length} of {known}</span></strong>
 <p>{row.mine?'Your first-place footprint across the captured locations.':'You were outside the top three at '+ahead.length+' of the '+wins.length+' locations this business led.'}</p>
 <div>{!row.mine&&<button onClick={()=>compare(row.name)}><Columns2/>Head to head</button>}
 <button onClick={()=>jump(filterFor(row.name,wins,'territory'))}>Show territory<ArrowRight/></button></div>
 <div className="li-keys">{wins.map(p=><button key={p.key} onClick={()=>open(p,wins,'local')}>{p.key}{p.video?<Play/>:<ChevronRight/>}</button>)}</div>
 </div></div>
 {rival&&<p className="li-note">{rival.name} appeared in the top three at {rival.keys.length} of {m.below.length} locations you missed. {known<all.length?'First-place shares exclude locations without a confirmed leader.':''}</p>}
 </section>
}
export function PairProof({pair}){
 const duo=m.duo;
 if(!duo)return null;
 const {a,b}=duo;
 const pic=p=>thumbnail(p)||(p.media?'?asset=frames/'+p.key+'.webp':null);
 const first=a.journey?.first!=null&&b.journey?.first!=null;
 return <button className="li-pair panel" onClick={()=>pair(a,b,first?'opening':'summary')}>
 <span className="li-previews">{[a,b].map(p=>pic(p)?<img key={p.key} alt="" src={pic(p)} loading="lazy"/>:<VideoIcon key={p.key}/>)}</span>
 <span><small>Compare customer experiences</small><strong>Both ranked {loc(a)}. One had {a.above} paid {a.above===1?'listing':'listings'} above it.</strong>
 <span>{a.key} vs. {b.key} · Local Finder ad counts{first?' · Start at the first screens':''}</span></span><b><Columns2/>Play side by side</b></button>
}
function VideoIcon(){return <Play size={22}/>}
export function PinPath({p,open}){
 const x=p.journey;
 if(!x&&!knownAd(p))return null;
 return <div className="li-pin">
 {knownAd(p)&&<span>Finder ads above <b>{p.above}</b></span>}
 {typeof x?.visible==='boolean'&&<button onClick={()=>open(p,all,'opening')}>First screen <b>{x.visible?'Listing detected':'Not detected'} <ArrowUpRight/></b></button>}
 {x?.depth!=null&&<button onClick={()=>open(p,all,x.at)}>To listing <b>{noun(x.depth,'screen change')} <ArrowUpRight/></b></button>}
 </div>
}
export function Audit({open,jump,pair}){
 const pins=matched();
 const comp=all.find(p=>p.journey?.comparison);
 const [metric,set]=useState(null), [miss,flip]=useState(false);
 const rows=[];
 function add(name,icon,denom,test,layer,detail,time){
  const good=denom.filter(test);
  if(denom.length)rows.push({name,icon,denom,good,layer,detail,time})
 }
 const known=prop=>pins.filter(p=>typeof p.journey?.[prop]==='boolean');
 const ads=m.finder;
 const listings=pins.filter(p=>p.journey?.hours);
 const withDepth=pins.filter(p=>p.journey?.depth!=null);
 const first=p=>p.journey?.first??'opening',listing=p=>p.journey?.listing??'summary';
 add('Listing on first screen',Eye,m.screen,p=>p.journey.visible,'screen','We look for the listing name and rating together on the first readable results screen. Check the frame if the name is cut off.',first);
 add('Ads above a #1 result',ChartNoAxesColumnIncreasing,m.ranked,p=>p.above>0,'reality','Paid placements above first-place listings in Local Finder. This can differ from the first search screen.',first);
 add('Sponsored on first screen',ChartNoAxesColumnIncreasing,known('sponsored'),p=>p.journey.sponsored,'local','A sponsored label was detected on the first results screen. Local Finder ad counts are measured separately.',first);
 add('Call button on first screen',Phone,known('call'),p=>p.journey.call,'call','Only a call button associated with this business counts. A button on an ad for a rival is excluded.',first);
 add('Number on first screen',MousePointerClick,known('phone'),p=>p.journey.phone,'local','Full business phone number visible on the opening result.',first);
 add('Listing on a later screen',ChevronsDown,withDepth,p=>p.journey.depth>0,'depth','Counts screen changes before the first listing match. Loading and expanding results can also change the screen. Only recordings with a measured change count are included.',p=>p.journey.at);
 add('Open at capture',Clock3,listings,p=>/^open/i.test(p.journey.hours),'local','Status displayed on the business listing during the scan. Hours may have changed.',listing);
 add('Clear top-three result',ShieldCheck,ads.filter(top),p=>p.above===0,'clear','Top-three locations with no ads above the business in Local Finder. Other obstacles may still exist.',first);
 add('Single business shown',MapPin,m.local,p=>p.kind.endsWith('onebox'),'local','A business panel appeared in place of the local pack.',p=>'local');
 if(!rows.length)return null;
 const selected=rows.find(r=>r.name===metric)||rows[0],{good,denom,time,detail,name}=selected;
 const cases=miss?denom.filter(p=>!good.includes(p)):good;
 const subset=cases.length?cases:denom;
 const shot=subset[0];
 return <section className="li-section li-audit panel"><div className="li-head"><div><small>Conversion intelligence</small><h2>From search to contact</h2></div><span>Observed on mobile · Calls and sales unmeasured</span></div>
 <div className="li-two">
 <div className="li-meters">{rows.map(r=><button key={r.name} aria-pressed={selected===r} onClick={()=>{set(r.name);flip(!r.good.length)}}><r.icon/><span>{r.name}</span><b>{r.good.length} / {r.denom.length}</b><ChevronRight/><i style={{width:100*r.good.length/r.denom.length+'%'}}/></button>)}</div>
 <article className="li-proof"><small>{name}</small><strong>{percent(good.length,denom.length)}</strong><p>{detail}</p>
 <div className="li-seg"><button disabled={!good.length} aria-pressed={!miss&&good.length>0} onClick={()=>flip(false)}>Yes · {good.length}</button><button disabled={good.length===denom.length} aria-pressed={miss||!good.length} onClick={()=>flip(true)}>No · {denom.length-good.length}</button></div>
 <div className="li-keys">{subset.map(p=><button key={p.key} onClick={()=>open(p,subset,time(p))}>{p.key}{p.video&&typeof time(p)==='number'?' · '+stamp(time(p)):''}{p.video?<Play/>:<ChevronRight/>}</button>)}</div>
 <div className="li-proof-foot"><button onClick={()=>jump(filterFor(name,subset,selected.layer))}><MapPin/>Explore on map</button><button onClick={()=>open(shot,subset,time(shot))}>{shot.video?'Watch evidence':'Inspect results'}<ArrowRight/></button></div>
 </article></div>
 {comp&&<button className="li-review" onClick={()=>open(comp,[comp],listing(comp))}><Star/><span><strong>{business} · {comp.journey.stars} ★ · {comp.journey.reviews} reviews</strong>
 <span>{comp.journey.comparison.name} ranked above you at {comp.key} with {comp.journey.comparison.stars} stars and {comp.journey.comparison.reviews} reviews. The scan does not establish why.</span></span><ArrowUpRight/></button>}
 <p className="li-note">{pins.length?'Watch any marked location to inspect the supporting frame. ':'Only scan results are available here. '}Unmeasured details are excluded. {m.screen.length?'Screen changes can include loading, scrolling and expanding results.':''}</p>
 </section>
}
export function HistoryInsights({scan,previous,open}){
 const trend=movementSummary(scan,previous);
 if(!trend)return null;
 const {changes,weighted,powerFrom,powerTo,ads,avgFrom,avgTo,stable,numeric,breakthrough,dates}=trend;
 const rows=[
 ['Territory gained',noun(changes.entered.length),changes.entered.map(x=>x.p)],
 ['Territory lost',noun(changes.lost.length),changes.lost.map(x=>x.p)],
 ...(weighted.length&&powerTo!=null?[['Top 3 buying power',fmtShare(powerFrom)+' → '+fmtShare(powerTo),weighted.filter(x=>top(x.p)!==top(x.was)).map(x=>x.p)]]:[]),
 ...(ads.length?[['Avg. ads above',avgFrom.toFixed(2)+' → '+avgTo.toFixed(2),ads.filter(x=>x.p.above!==x.was.above).map(x=>x.p)]]:[]),
 ...(numeric.length?[['Same numeric rank',score(stable,numeric),stable]]:[]),
 ['First top 3 in window',noun(breakthrough.length),breakthrough],
 ...changes.rivals.map(x=>['Passed '+x.name,noun(x.wins.length),x.wins.map(y=>y.p)])
 ];
 return <div className="li-history"><h3>Market changes</h3><p>Compared with the previous scan. Stability and first entries use all {dates} scans through this date.</p>
 <div>{rows.map(([label,value,pins])=><button key={label} disabled={!pins.length} onClick={()=>{const group=all.filter(p=>pins.some(q=>q.key===p.key));if(group.length)open(group[0],group,'local')}}><span>{label}</span><b>{value}</b>{pins.length>0&&<small>Latest evidence <ChevronRight/></small>}</button>)}</div>
 <p>Fixed household weights on {weighted.length} matched pins · Ad position measured at both dates on {ads.length} pins. Flagged ranks are excluded from movement.</p></div>
}
