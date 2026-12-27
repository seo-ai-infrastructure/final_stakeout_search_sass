import BusinessHistory from './BusinessHistory';
import {LocalBand,RealityBar,Priorities,Audit,PairProof} from './Local';
import {intel,localFirst,lenses} from './experience';
import {Summary,Highlights,MobileBar} from './Highlights';
import {near,canUseLayer,suggested,preference,remember as savePreference,swipe} from './insights';
import {BookOpen as StoryIcon,Target} from 'lucide-react';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import {Share,readBrand} from './Share';
import {logoTile} from './brand.mjs';
import ShareLink from './ShareLink';
import {Rail,ReplayInspector,stages,chapter,seek,FirstScreens,Pair} from './Replay';
import {Presentation as DeckIcon, Clapperboard, Palette, Play, MessageCircleQuestion, ScanLine, Link2} from 'lucide-react';
import Ask from './Ask';
import Presentation from './Presentation';
import React, { useState as state, useRef as ref, useEffect as effect } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, ArrowUpRight, ArrowLeft, Check, CheckCircle2, CalendarDays, Download, FileText, Table2, Search, MapPin, LayoutGrid, Grid3X3, Layers3, Video, UsersRound, ScanSearch, Sparkles, Phone, Filter, Info, BookOpen, ShieldCheck } from 'lucide-react';
import { organic as organicRank, s, profile, map, all, total, business, place, miles, date, time, pct, count, pinName, panel, top, ai, both, filters } from './data';
import { Menu, Dots, exportCSV, Inspector } from './ui';
import {summary,OverviewLead,OverviewSide,PinChange} from './Overview';
import PointMap from './PointMap';
import Studio from './Studio';
import { Conversion, Inference, Coverage, Brief, AI, Rivals, Evidence } from './Tabs';
import { ChartNoAxesCombined, UserRound, ChartSpline } from 'lucide-react';
const metrics = [[1, MapPin, 'green', 'The business ranked first, second or third in local results.'], [2, Sparkles, 'purple', 'Google included the business in an AI Overview, in the answer or a business card.'], [3, Layers3, 'cyan', 'The business appeared in the local top three, the AI Overview or both. Each location counts once.'], [4, ScanSearch, 'red', 'The business was missing from both the local top three and the AI Overview.']];
document.title = business + ' · Chrome report | ' + (input.brand?.name || 'Stakeout Search');
const reelReady=total>0;
const homeLayer=suggested;
const tabs = [['Overview', LayoutGrid, 0], ['AI visibility', Sparkles, 1], ['Conversion', Phone, 4], ['Competitors', UsersRound, 2], ['Evidence', Video, 3], ['History', ChartSpline, 5]];
function Header({show,
  tab,
  go,
  client,
  switchMode
}) {
  const menu = (input.shared ? tabs : client ? [tabs[0], ['Brief', BookOpen, 6], tabs[2], tabs[4]] : tabs).filter(x=>hasAI||x[2]!==1);
  return <><header><div className="container navbar">
  <button className="brand" aria-label="Report overview" onClick={() => go(0)}>{input.brand?input.brand.logo?<img className="account-logo" src={input.brand.logo} alt={input.brand.name} />:<strong>{input.brand.name}</strong>:<img src={input.logo} alt="Stakeout Search" />}</button>
  <nav aria-label="Report">{menu.map(([label, Icon, i]) => <button key={i} aria-current={tab === i ? 'page' : undefined} onClick={() => go(i)}><Icon size={16} />{label}</button>)}
 {(!client||input.shared) && <Menu kind="overflowNav" label={<>{[2, 3, 5].includes(tab) ? tabs.find(x => x[2] === tab)[0] : 'More'}</>}>{tabs.slice(3).map(([label, I, i]) => <button key={i} onClick={() => go(i)}><I size={16} />{label}</button>)}</Menu>}</nav>
  <div className="actions">{!input.shared&&<Menu kind="mode" label={client ? <><UserRound size={16} />Client</> : <><ChartNoAxesCombined size={16} />Analyst</>}>
    <button onClick={() => switchMode(false)}><ChartNoAxesCombined size={16} />Analyst view{!client && <Check size={14} />}</button>
    <button onClick={() => switchMode(true)}><UserRound size={16} />Client view{client && <Check size={14} />}</button>
    {input.classicId&&<a href={'/scans/'+input.classicId}><LayoutGrid size={16}/>Switch to Classic</a>}
   </Menu>}
   {input.classicId&&<button className="trigger share-link" aria-label="Share with a client" onClick={()=>show('link')}><Link2 size={15}/><span>Share</span></button>}
   <Menu kind="export" label={<><Download size={15} />Export</>}>
    {reelReady&&<button onClick={()=>show('film')}><Clapperboard size={16}/>Generate highlight reel</button>}
    <button onClick={()=>show('present')}><DeckIcon size={16}/>Present &amp; export slides</button>
    {!input.shared&&<button onClick={()=>show('brand')}><Palette size={16}/>Agency branding</button>}
    {profile.pdf && <a href={profile.pdf} target="_blank" rel="noopener" download><FileText size={16} />Original client PDF</a>}
    {!client && <button onClick={exportCSV}><Table2 size={16} />All locations CSV</button>}
   </Menu>
  </div>
 </div></header>
 <div className="identity container">
  <div><div className="title"><h1>{business}</h1><span className="status"><CheckCircle2 size={13} />{total === s.totalPins ? 'Complete' : 'Partial'}</span></div>
   <div className="query"><span><Search />{s.keyword}</span><b /><span><MapPin />{place}</span></div>
   {s.recordedBusiness&&<p className="recorded-name">Google showed this listing as “{s.recordedBusiness}” when this scan ran.</p>}
  </div>
  <div className="metadata"><div className="li-scenario">{intel.scenario} intelligence{intel.pressure?' · High ad pressure':''}</div><div><span><i className="chrome" />Mobile Chrome</span><b /><span><Grid3X3 />{s.totalPins===1?'Single location':s.totalPins!==s.gridSize*s.gridSize?s.totalPins+'-pin grid':s.gridSize+' × '+s.gridSize+' grid'}</span><b /><span>{miles} mi spacing</span></div><div><span><CalendarDays />{date()}</span><b />{time(s.createdAt)}</div></div>
 </div></>;
}
function RecordingStatus({status}) {
 if(!status?.total)return null;
 const {ready,pending,unavailable,total}=status;
 return <aside className="recording-state" aria-label="Recording analysis">
  <Video size={16}/><div><strong>Automatic chapters · {ready} of {total} ready</strong>
   {!!pending&&<span> · {pending} processing</span>}
   {!!unavailable&&<span> · {unavailable} with playback only</span>}
   <small>{ready?'Text detection can miss a listing. Select a chapter to check the original frame.':'You can watch the recordings now.'}</small>
  </div>
  {!!pending&&<button onClick={()=>window.location.reload()}>Refresh chapters</button>}
 </aside>
}
function Band({active,setFilter,power}){
 if(localFirst)return <LocalBand {...{active,setFilter,power}}/>;
 const spec={
  top:[1,MapPin,'green'],coverage:[2,Sparkles,'purple'],reach:[3,Layers3,'cyan'],
  shown:[18,ScanSearch,'cyan'],included:[2,Sparkles,'purple'],first:[21,MapPin,'green'],
  web:[13,Search,'cyan'],paid:[27,Layers3,'gold'],video:[0,Video,'cyan'],panels:[9,MapPin,'sky']
 };
 const order=completeAI&&input.aiMode==='present'?['top','coverage','reach','gaps']:hasAI?['top','shown','included','coverage','reach','video']:['top','first','panels','web','paid','video'];
 const cards=order.map(id=>id==='gaps'?{id,label:'Visibility gaps',count:count(filters[4].fn),denominator:total,hint:metrics[3][3]}:input.cards.find(c=>c.id===id)).filter(Boolean).slice(0,4);
 return <section className="band panel" style={{'--metrics':cards.length}} aria-label="Filter the map by metric">{cards.map(c=>{
  const [id,Icon,color]=spec[c.id]||[4,ScanSearch,'red'];
  const f=c.id==='video'?{id:'recorded',fn:p=>!!p.receipt,layer:homeLayer,label:'Recordings'}:c.id==='panels'?{...filters[9],fn:p=>p.kind.endsWith('onebox')}:filters[id];
  const label=c.id==='coverage'?'AI visibility':c.label;
  return <button key={c.id} className={'metric '+color} aria-pressed={active.id===f.id} disabled={!c.count} onClick={()=>setFilter(active.id===f.id?filters[0]:f)}>
    <span><span className="metriclabel"><Icon size={16}/>{label}</span><span className="value"><strong>{pct(c.count,c.denominator)}</strong>{c.count} of {c.denominator}</span></span>
    <Dots fn={f.fn} color={color}/><span className="tip">{c.hint}</span>
  </button>
 })}</section>
}
const routes = ['overview', 'ai', 'competitors', 'evidence', 'conversion', 'history', 'brief'];
function Report(){
 const [heightMap,tilt]=state(false);
 function power(){setLayer('local');tilt(true);focusMap()}
 const [tab,page]=state(0),[clientMode,mode]=state(false),[point,pick]=state(all.find(p=>p.featured===1&&p.phone&&p.local>3)||all[0]),[filter,filterBy]=state(filters[0]),[layer,paint]=state(()=>{const saved=preference('layer','auto');return location.hash==='#power'?'local':canUseLayer(saved)?saved:homeLayer}),[opponent,oppose]=state('');
 const client=input.shared||clientMode;
 const [big,expand]=state(false),[detail,inspect]=state(null),[subset,narrow]=state(null),[second,duet]=state(null),[overlay,modal]=state(''),[brand,save]=state(readBrand);
 const [step,stepTo]=state(-1),[playing,run]=state(false),[speed,rate]=state(1),[atStage,remember]=state(null);
 const m=ref(),manual=ref(false);
 const [showPin,showSelected]=state(false);
 const overviewMode=!big&&step<0&&!heightMap&&total>1&&(
   layer==='ai'?hasAI:['local','dual'].includes(layer)&&(summary.n('panels')>0||summary.comparable>0));
 const overviewProps={layer,active:filter,select,setFilter:f=>{
   setFilter(f);
   if(matchMedia('(max-width:900px)').matches)focusMap();
 }};
 const group=detail!=null&&subset?subset:all.filter(filter.fn);
 function move(d){
  run(false);manual.current=true;
  const next=group[(group.indexOf(point)+d+group.length)%group.length];
  if(!next)return;
  if(overviewMode)showSelected(true);
  if(detail!=null&&atStage!=null)inspect(seek(next,atStage));
  pick(next);
 }
 function stop(){stepTo(-1);run(false);manual.current=false}
 function setLayer(id,savePref=false){
   showSelected(false);
   stop();tilt(false);filterBy(filters[0]);oppose('');
   if(savePref)savePreference('layer',id);
   paint(id==='auto'?homeLayer:id);
   if(id==='opportunity'&&near.length)pick(near[0].p);
 }
 function opportunity(){if(tab!==0)go(0);setLayer('opportunity');focusMap()}
 function setFilter(f){
  if(!f?.fn||!count(f.fn))return;
  showSelected(false);
  stop();if(!f.legend)tilt(false);filterBy(f);
  if(f.id!==0&&!f.legend){paint(f.layer||homeLayer);oppose('')}
  else if(!f.legend&&!filter.legend&&['opening','paid'].includes(layer))paint(homeLayer);
  if(!f.fn(point))pick(all.find(f.fn))
 }
 function route(part,asClient=client){
   const next='#'+(asClient?'client/':'')+part;
   if(next!==location.hash)history.pushState(null,'',next)
 }
 function go(i,fromRoute=false,asClient=client){
  showSelected(false);
  if(!fromRoute)route(routes[i],asClient);
  stop();tilt(false);page(!hasAI&&i===1?0:i);expand(false);modal('');inspect(null);narrow(null);duet(null);
  if(i===0){const saved=preference('layer','auto');filterBy(filters[0]);paint(canUseLayer(saved)?saved:homeLayer);oppose('')}
  window.scrollTo(0,0)
 }
 function show(key){if(input.shared&&key==='brand')return;run(false);modal(key)}
 function dismiss(){
  modal('');if(['film','brand','present','ask','story'].includes(location.hash.split('/').pop().replace('#','')))history.replaceState(null,'','#'+(client?'client/':'')+routes[tab])
 }
 function focusMap(){requestAnimationFrame(()=>m.current?.scrollIntoView({block:'start',behavior:'instant'}))}
 function jump(f){if(tab!==0)go(0);dismiss();if(f===filters[0])setLayer('local');else setFilter(f);focusMap()}
 function compare(name){go(0);paint('compare');oppose(name);focusMap()}
 function open(p,list,where='play',stageId=null){
   if(!p)return;run(false);narrow(list?.length?list:all);pick(p);duet(null);remember(stageId);inspect(where);
 }
 function pair(a,b,at='finder'){open(a,all,at);duet(b)}
 function close(){
  if(location.hash.startsWith('#recording/')||location.hash==='#journey')history.replaceState(null,'','#overview');
  inspect(null);narrow(null);duet(null);remember(null);
  if(!filter.fn(point))filterBy(filters[0])
 }
 function stage(i,playOn=false){
   if(i>=stages.length){run(false);return}
   if(i<0){setLayer(homeLayer);return}
   if(step<0)manual.current=false;
   if(!manual.current){
    const demo=all.find(x=>chapter(x,i)&&(i===0?x.frame?.openingPhone:i===1?true:i===2?x.featured===1&&x.local>3&&x.phone:i===3?x.local===1&&x.above>0:i===4?x.local===1&&x.above>0:!!organicRank(x)))||all.find(x=>chapter(x,i));
    if(demo)pick(demo)
   }
   filterBy(filters[0]);oppose('');paint(stages[i][0]);stepTo(i);run(playOn)
 }
 function play(){if(playing)run(false);else{if(step===5)manual.current=false;stage(step<0||step===5?0:step,true);focusMap()}}
 function scene(p){manual.current=true;open(p,all,seek(p,step),step)}
 function select(p,full=false){
  if(!filter.fn(p))filterBy(filters[0]);
  if(step>=0){scene(p);return}
  pick(p);
  if(overviewMode&&!full&&(!showPin||point!==p)){
    showSelected(true);
    if(matchMedia('(max-width:900px)').matches)
      requestAnimationFrame(()=>m.current?.querySelector('.inspector')?.scrollIntoView({block:'nearest'}));
    return;
  }
  if(full||matchMedia('(max-width:800px)').matches||p===point)inspect(opponent?'compare':layer==='opening'?'opening':'summary')
 }
 effect(()=>{
  if(!playing)return;
  const t=setTimeout(()=>stage(step+1,true),4350/speed);
  return()=>clearTimeout(t);
 },[step,playing,speed]);
 effect(()=>{
  function fromHash(){
    const [prefix,child]=location.hash.slice(1).split('/');
    const asClient=input.shared||prefix==='client'||prefix==='brief',part=prefix==='client'?child:prefix;
    const index=routes.indexOf(part==='inference'?'history':part);
    mode(asClient);go(index<0||!input.shared&&asClient&&![0,3,4,6].includes(index)?0:index,true,asClient);
    if(prefix==='recording'){const pin=all.find(p=>p.key===child);if(pin)open(pin,all,pin.review?'review':'frame')}
    if(part==='reality'&&lenses.length){setLayer('reality');focusMap()}
    if(part==='territory'&&intel.board.length){setLayer('territory');focusMap()}
    if(part==='journey'&&intel.duo)pair(intel.duo.a,intel.duo.b,'opening')
    if(part==='plan')requestAnimationFrame(()=>document.querySelector('.li-plan')?.scrollIntoView({block:'start'}))
    if(part==='opportunity'){setLayer('opportunity');focusMap()}
    if(part==='power'&&total>1&&all.some(p=>p.power!=null))power()
    if(part==='replay'){mode(false);go(5,true,false)}
    if(part==='stages'&&count(filters[30].fn)){stage(0,!matchMedia('(prefers-reduced-motion: reduce)').matches);focusMap()}
    if(['present','ask','brand','story'].includes(part)||(part==='film'&&reelReady))show(part);
  }
  if(location.hash)fromHash();
  addEventListener('hashchange',fromHash);
  return()=>removeEventListener('hashchange',fromHash)
 },[]);
 effect(()=>{
  document.body.style.overflow=detail!=null||big||overlay?'hidden':'';
  const key=e=>{
   if(e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||['VIDEO','INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;
   if(overlay&&detail==null)return;
   if(e.key==='Escape'&&detail==null){if(big)expand(false);else if(step>=0)setLayer(homeLayer);else showSelected(false);return}
   if(detail!=null||tab===0){if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1)}
  };
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
 });
 const vs=opponent&&layer==='compare'?opponent:null;
 const replay={history:()=>{mode(false);route('replay',false);go(5,true,false)},step,playing,speed,rate,play,stage,pause:()=>run(false),open:scene,end:()=>{stage(-1);if(location.hash.endsWith('replay'))history.replaceState(null,'','#'+(client?'client/':'')+'overview')}};
 const review=all.filter(filters[26].fn);
 return <div className={input.shared?'client-view shared-view':client?'client-view':'analyst-view'}>
 <Header tab={tab} go={go} client={client} switchMode={v=>{mode(v);go(0,false,v)}} show={show}/>
 <main className="container">
 {tab===0&&total>1&&<Band active={filter} power={power} setFilter={jump}/>}
 {input.listingMatch&&<aside className="recording-state"><Info size={16}/><div>
  <strong>Previously tracked as “{input.listingMatch.former}”</strong>
  <small>Ranks use the current listing name in the saved local results. History keeps each scan’s original name. The first-screen listing check used the former name, so we’ve excluded it.</small>
 </div></aside>}
 {tab===0&&<Summary show={show} classic={input.classicId}/>}
 {([3,4].includes(tab)||(tab===0&&input.analysis?.pending>0))&&<RecordingStatus status={input.analysis}/>}
 <div className="rep-tools">
 {tab===0&&localFirst&&intel.screen.length?<button className="rep-story" onClick={()=>go(4)}><ScanLine size={17}/><span><b>{intel.top.length} ranked top 3</b> · {intel.visible.length} detected on the first results screen</span><ArrowUpRight size={14}/></button>:tab===0&&count(filters[30].fn)?<button className="rep-story" onClick={()=>go(4)}><ScanLine size={17}/><span><b>{pct(count(filters[3].fn))}</b> combined reach <i/> <b>{pct(count(filters[31].fn))}</b> showed the phone number before scrolling</span><ArrowUpRight size={14}/></button>:<span className="rep-filler"/>}
 <div>{tab===0&&<button aria-pressed={layer==='opportunity'} onClick={opportunity}><Target size={16}/>Opportunity map</button>}<button className="tell" onClick={()=>show('story')}><StoryIcon size={16}/>Tell the story</button><button onClick={()=>show('ask')}><MessageCircleQuestion size={16}/>{input.brand?'Ask this report':'Ask Stakeout'}</button><button onClick={()=>show('present')}><DeckIcon size={16}/>Present</button>{reelReady&&<button onClick={()=>show('film')}><Clapperboard size={16}/>Reel Maker</button>}</div>
 </div>
 {tab===0&&total>1&&<RealityBar {...{layer,go}} reality={()=>{setLayer(layer==='reality'?'local':'reality');focusMap()}} leaders={()=>{setLayer(layer==='territory'?'local':'territory');focusMap()}}/>}
 {tab===0?<><div className={'workspace '+(big?'big ':'')+(step>=0?'replaying':'')+(overviewMode?' ov-layout':'')} ref={m}>
 {overviewMode&&<OverviewLead {...overviewProps}/>}
 <PointMap selected={!overviewMode||showPin} {...{heightMap,tilt,select,layer,setLayer,setFilter,big,inspect,client,replay,move}} p={point} active={filter} setBig={expand} choose={pick} open={open} opponent={vs} setOpponent={oppose}/>
 {!big&&(step>=0?<ReplayInspector p={point} step={step} move={move} open={scene}/>:overviewMode&&!showPin?<OverviewSide {...overviewProps}/>:
   <Inspector open={open} opening={layer==='opening'} p={point} number={group.length} move={move} inspect={inspect} opponent={vs}>
    {overviewMode&&<PinChange p={point} client={client} back={()=>{showSelected(false);focusMap()}}/>}
   </Inspector>)}</div>
 <PairProof pair={pair}/><Priorities {...{jump,open}}/>{(intel.ai.length>0||historyScans.length>0)&&<Highlights {...{jump,open,opportunity}} history={replay.history}/>}{total>1&&completeAI&&<Coverage jump={jump} active={filter}/>}<FirstScreens jump={jump} open={open}/><Brief jump={jump} open={open} go={go}/>
 {review.length>0&&<button className="auditRow panel" onClick={()=>open(review[0],review,'review')}><Info size={17}/><span>Verify {review.length} reported rank{review.length===1?'':'s'} against the recording</span><b>{pinName(review[0])}</b><ArrowRight size={16}/></button>}</>
 :tab===1?<AI jump={jump}/>:tab===2?<Rivals {...{jump,compare,open}}/>:tab===3?<><PairProof pair={pair}/><Evidence open={open}/></>:tab===4?<><Audit {...{pair,open,jump}}/><PairProof pair={pair}/><Conversion {...{pair,open,jump,client}}/></>:tab===5?<>{!client&&input.classicId&&s.status==="COMPLETED"&&s.totalPins===total&&<BusinessHistory/>}<Inference jump={jump} open={open}/></>:<><Brief {...{jump,open,go}}/>{total>1&&completeAI&&<Coverage jump={jump} active={filter}/>}</>}
 <footer><span><ShieldCheck size={15}/>{total} of {s.totalPins} searches completed · {count(p=>p.receipt)} recordings</span>{input.shared?<button onClick={()=>go(0)}>Back to overview</button>:client&&profile.pdf?<a href={profile.pdf} download>Original client PDF <Download size={14}/></a>:<a href={input.classicId?'/scans/'+input.classicId:s.share} rel="noreferrer" target={input.classicId?"_self":undefined}>{input.classicId?"Switch to Classic":"Report overview"} <ArrowUpRight size={14}/></a>}</footer></main>
 {!big&&!overlay&&detail==null&&!client&&<MobileBar {...{tab,go,show,opportunity,point,open}}/>}
 {['story','present'].includes(overlay)&&<Presentation storyMode={overlay==='story'} {...{brand,open,compare,jump}} close={dismiss}/>}
 {overlay==='ask'&&<Ask {...{open,compare,jump,client,go}} selected={point} close={dismiss}/>}
 {['film','brand'].includes(overlay)&&<Share type={overlay} {...{brand,save}} viewHistory={()=>{mode(false);go(5,false,false)}} close={dismiss}/>}
 {overlay==='link'&&<ShareLink close={dismiss}/>}
 {detail!=null&&<Studio p={point} move={move} number={group.length} close={close} initial={detail} opponent={vs} brand={brand} secondPin={second}/>}</div>
}
async function start(){
 if(input.brand?.logo)input.brand.logo=await logoTile(input.brand.logo).catch(()=>input.brand.logo);
 createRoot(document.getElementById('root')).render(total ? <Report /> : <main className="container content"><h1>{business}</h1><p>No completed locations to display for this scan.</p></main>);
}
start();
