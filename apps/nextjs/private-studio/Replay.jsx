import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React,{useRef,useEffect,useState} from 'react';
import {ArrowRight,ArrowUpRight,Play,Pause,ChevronLeft,ChevronRight,RotateCcw,MapPin,Clapperboard,GripVertical,X,Eye,PhoneCall,Columns2,Video,Layers,ScanLine} from 'lucide-react';
import {s,map,all,top,ai,organic,loc,pct,filters,total,count,aival,business,pinName,stamp,panel,either} from './data';
const paid=p=>p.ads.filter(a=>['results','local_services'].includes(a.where));
const firstPhone=p=>p.frame?.openingPhone;
const measured=count(p=>p.above!=null);
const stages=[
  ['opening','First screen','Start',p=>p.chapters[0],count(firstPhone)+' of '+total+' showed the number', 'The first visible result is marked at each location. A phone icon means the full business number was visible.',p=>(p.chapters[0]?.label||'Unmarked')+(firstPhone(p)?' · Phone visible':'')],
  ['paid','Sponsored','Ads',p=>p.chapters.find(m=>m.type==='ads'),count(p=>paid(p).length)+' searches showed ads','Pins count Local Services and search ads. Ads inside Local Finder are counted separately.',p=>paid(p).length?paid(p).length+' ads · '+(p.frame?.openingAd||paid(p)[0].name):'No search ads captured'],
  ['ai','AI Overview','AI',p=>p.chapters.find(m=>m.type==='ai'),pct(count(ai))+' AI visibility',count(p=>p.phone)+' of '+count(ai)+' inclusions showed the phone number in AI text. Numbers on the map indicate card order.',p=>aival(p)+(p.phone?' · Number in AI':'')],
  ['local','Local pack','Local',p=>p.chapters.find(m=>m.type==='local'&&m.label!=='Local map'),count(top)+' top-three rankings',count(p=>p.local===1)+' locations ranked first. A single business panel replaces the pack at '+count(panel)+' locations.',p=>panel(p)?'Single business · '+p.competitors[0]:'Local '+loc(p)+(p.review?' · Review rank':'')],
  ['ads','Local Finder','Finder',p=>p.chapters.find(m=>m.type==='finder'),count(p=>p.above>0)+' of '+measured+' had ads above', 'Pins count sponsored listings above '+business+' in Finder. A dash means ad position was unavailable.',p=>p.above!=null?p.above+' ads above · Local '+loc(p):'Ad position unmeasured'],
  ['organic','Organic','Web',p=>p.chapters.find(m=>m.type==='organic'),count(organic)+' website appearances','Pins show the first recorded organic position of '+s.targetDomain+'. Only '+count(p=>p.chapters.some(m=>m.type==='organic'))+' recordings have a verified organic scene.',p=>organic(p)?'Organic #'+organic(p):'Website not captured']
];
const sorted=[...all].sort((a,b)=>Date.parse(a.started)-Date.parse(b.started));
const rankInScan=new Map(sorted.map((a,i)=>[a.key,i]));
const chapter=(p,i)=>stages[i]?.[3](p);
const seek=(p,i)=>chapter(p,i)?.time??'play';
function railName(i){return stages[i]?.[1]||'Search stages'}
function Rail({step,playing,speed,rate,play,stage,end}) {
 if(!count(p=>p.chapters.length))return null;
 return <div className={'rep-rail'+(step<0?' idle':'')}>
   <button className="rep-start" onClick={play} aria-label={playing?'Pause Search stages':step<0?'Play Search stages':'Resume Search stages'}><i>{playing?<Pause size={15} fill="currentColor"/>:step===5?<RotateCcw size={17}/>:<Play size={14} fill="currentColor"/>}</i><span>{playing?'Pause stages':step===5?'Play again':'Search stages'}</span></button>
   <div className="rep-sequence" aria-label="Search stages">{stages.map(([layer,name,short],i)=><button key={layer} onClick={()=>stage(i)} aria-label={name} aria-pressed={i===step} className={step>i?'seen':''}><i/><span>{name}</span><b>{short}</b></button>)}</div>
   {step>=0&&<><button className="rep-speed" aria-label={'Replay speed '+speed+'×'} onClick={()=>rate(speed===1?2:speed===2?.5:1)}>{speed}×</button><button aria-label="Exit replay" className="rep-end" onClick={end}><X size={16}/></button></>}
 </div>
}
function ReplayInspector({p,step,move,open,stage}) {
 const [,label,,,headline,sub,value]=stages[step],m=chapter(p,step);
 const list=all.filter(x=>chapter(x,step));
 return <aside className="panel rep-ins" aria-label="Replay evidence">
  <div className="rep-caption" key={step}><div className="rep-kicker"><Clapperboard size={14}/>0{step+1} / 06 · {label}</div><h2>{headline}</h2><p>{sub}</p></div>
  <div className="rep-near"><button aria-label="Previous location" onClick={()=>move(-1)}><ChevronLeft size={17}/></button><strong>{pinName(p)} · {p.zip}</strong><button aria-label="Next location" onClick={()=>move(1)}><ChevronRight size={17}/></button></div>
  <button className="rep-shot" onClick={()=>open(p)}>{m?<><img key={p.key+step} src={'?asset=chapters/'+p.key+'-'+m.time+'.webp'} alt={m.label}/><time>{stamp(m.time)}</time></>:<span><Video size={25}/>No verified {label.toLowerCase()} timestamp at this pin.</span>}</button>
  <div className="rep-verdict">{value(p)}</div>
  <button className="rep-open" disabled={!p.video} onClick={()=>open(p)}><Play size={14} fill="currentColor"/>{m?'Inspect at '+stamp(m.time):'Play full recording'}</button>
  <button className="rep-next" disabled={!list.length} onClick={()=>open(list[(list.indexOf(p)+1)%list.length])}>Next marked scene · {list.length} pins<ArrowRight size={14}/></button>
 </aside>
}
function FloatView({p,step,inspect,move}) {
 const [hidden,hide]=useState(false),drag=useRef(),box=useRef();
 const m=chapter(p,step);
 useEffect(()=>{const reset=()=>{if(box.current){box.current.style.left='';box.current.style.top=''}};addEventListener('resize',reset);return()=>removeEventListener('resize',reset)},[]);
 function down(e){if(e.target.closest('button'))return;const r=box.current.getBoundingClientRect();drag.current=[e.clientX-r.x,e.clientY-r.y];e.currentTarget.setPointerCapture(e.pointerId)}
 function pan(e){if(!drag.current)return;const el=box.current,r=el.offsetParent.getBoundingClientRect();el.style.left=Math.max(5,Math.min(r.width-el.offsetWidth-5,e.clientX-r.x-drag.current[0]))+'px';el.style.top=Math.max(5,Math.min(r.height-el.offsetHeight-5,e.clientY-r.y-drag.current[1]))+'px'}
 return hidden?<button className="rep-reveal" onClick={()=>hide(false)}><Eye size={14}/>Show pin</button>:<aside className="rep-float" ref={box}>
 <div onPointerDown={down} onPointerMove={pan} onLostPointerCapture={()=>drag.current=null}><GripVertical size={16}/>{pinName(p)} · {p.zip}<button aria-label="Hide pin inspector" onClick={()=>hide(true)}><X size={15}/></button></div>
 <button className="rep-mini" onClick={inspect}>{p.media&&(m||step<0)&&<img src={m?'?asset=chapters/'+p.key+'-'+m.time+'.webp':'?asset=frames/'+p.key+'.webp'} alt=""/>}<span>{step>=0?railName(step):'Local '+loc(p)}<small>{step>=0?(m?stamp(m.time):'Full recording'):'AI '+aival(p)}</small><Play fill="currentColor" size={16}/></span></button>
 <div><button onClick={()=>move(-1)} aria-label="Previous pin"><ChevronLeft size={16}/></button><button onClick={inspect}>Open recording</button><button onClick={()=>move(1)} aria-label="Next pin"><ChevronRight size={16}/></button></div>
 </aside>
}
// Estimate only between the outermost rows of this rectangular sample.
function Heat({layer}){
 const el=useRef(null);
 const x=p=>p.x,y=p=>p.y;
 const ox=Math.min(...all.map(x)),oy=Math.min(...all.map(y)),w=Math.max(...all.map(x))-ox,h=Math.max(...all.map(y))-oy;
 useEffect(()=>{
  if(!w||!h)return;
  const ctx=el.current.getContext('2d'),n=160,img=ctx.createImageData(n,n);
  const src=all.filter(p=>layer==='ai'?p.ai!=null:p.localMeasured).map(p=>[(x(p)-ox)/w,(y(p)-oy)/h,Number(layer==='ai'?ai(p):top(p))]);
  if(!src.length)return;
  const hot=layer==='ai'?[176,103,255]:[17,230,159];
  for(let i=0;i<n*n;i++){
   const a=(i%n+.5)/n,b=(Math.floor(i/n)+.5)/n;
   let num=0,den=0;
   for(const [cx,cy,z] of src){const weight=((cx-a)**2+(cy-b)**2+.00001)**-1.55;num+=z*weight;den+=weight}
   const v=num/den,alpha=Math.min(1,Math.min(a,b,1-a,1-b)*18);
   img.data.set([...hot.map((c,j)=>[255,76,56][j]*(1-v)+c*v),alpha*(45+160*Math.abs(v-.5))],4*i);
  }
  ctx.putImageData(img,0,0);
 },[layer]);
 return <canvas className="rep-heat" aria-hidden="true" ref={el} width="160" height="160" style={{left:ox*100+'%',top:oy*100+'%',width:w*100+'%',height:h*100+'%'}}/>
}
const duos=all.filter(p=>p.local===1&&p.featured===1&&p.above!=null&&p.video&&chapter(p,4));
const pairA=duos.find(p=>p.above>0),pairB=duos.find(p=>p.above===0);
function Pair({pair}){
 if(!pairA||!pairB)return null;
 return <button className="rep-pair panel" onClick={()=>pair(pairA,pairB)}><span className="rep-twins">{[pairA,pairB].map(a=><img key={a.key} src={'?asset=chapters/'+a.key+'-'+chapter(a,4)?.time+'.webp'} alt=""/>)}</span><span><strong>Both ranked #1. One had {pairA.above} ads above it.</strong><small>{pairA.key} vs. {pairB.key} · Watch the two Local Finder recordings in sync.</small></span><b><Columns2 size={15}/>Compare recordings<ArrowUpRight size={15}/></b></button>
}
function FirstScreens({jump,open}){
 const shown=all.filter(p=>p.frame&&p.chapters[0]);
 if(!shown.length)return null;
 const rows=[[3,'Combined reach','cyan'],[2,'Included in AI','purple'],[1,'Local top three','green'],[10,'Phone number in AI','purple'],[31,'Number before scrolling','gold'],[-1,'Call button before scrolling','red'],[23,'Call button in later frame','green']];
 const [idx,choose]=useState(4);
 const stats=rows.map(([id,title,tone])=>{
  const f=id===-1?{fn:p=>p.frame?.openingCall,layer:'opening',label:title,id}:filters[id];
  const pins=all.filter(f.fn),den=[31,-1,23].includes(id)?shown.length:total;
  return {f,title,tone,pins,den};
 });
 const {f,pins,title}=stats[idx],sample=pins.length?pins:shown,p=sample.find(x=>idx===4?x.frame.openingPhone:x.phone&&x.local)||sample[0];
 let chapterPoint=idx===4||idx===5?chapter(p,0):idx===2?chapter(p,3):idx===1?chapter(p,2):null;
 const source=chapterPoint?'?asset=chapters/'+p.key+'-'+chapterPoint.time+'.webp':'?asset=frames/'+p.key+'.webp';
 return <section className="rep-proof panel">
   <div><div className="rep-kicker"><ScanLine size={16}/>First screen intelligence</div><h2>How easy was it to call?</h2>
    <div className="rep-bars">{stats.map(({title,tone,pins,den},i)=><button key={i} aria-pressed={idx===i} className={tone} onClick={()=>choose(i)}><span>{title}</span><i><i style={{width:pct(pins.length,den)}}/></i><b>{pct(pins.length,den)}</b><small>{pins.length}/{den}</small></button>)}</div>
    <p>Each row counts locations independently. A visible number or button shows a chance to call. This scan doesn’t measure taps or completed calls.</p>
   </div>
   <div className="rep-evidence"><button className="rep-real" onClick={()=>open(p,sample,chapterPoint?.time??'frame')}><img loading="lazy" alt={pinName(p)+' · '+title} src={source}/><i><Play size={15} fill="currentColor"/></i></button>
    <div><small>{pinName(p)} · {stamp(chapterPoint?.time??p.media?.time??0)}</small><h3>{title}</h3><p>{!pins.length?'No opening frame showed a Call button for this business. Review all '+shown.length+' locations.':idx===4?'The full phone number appeared on the first screen here.':idx===6?'A Call button was visible in the reviewed frame after scrolling.':idx===3?'The AI answer included the full phone number.':loc(p)+' local · '+aival(p)+' in AI'}</p>
    <button onClick={()=>open(p,sample,chapterPoint?.time??'frame')}><Play size={13} fill="currentColor"/>Inspect frame</button><button onClick={()=>jump(pins.length?f:filters[30])}><MapPin size={13}/>{pins.length?'Show '+pins.length+' on map':'All opening screens'}</button></div>
   </div>
  </section>
}
export {Rail,ReplayInspector,stages,paid,chapter,seek,rankInScan,Heat,FloatView,Pair,FirstScreens};
