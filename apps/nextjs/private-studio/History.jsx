import {rankMark} from './mapLayers.mjs';
import {ground,Neighborhoods,useAreas} from './Neighborhoods';
import {HistoryInsights} from './Local';
import {preference,remember} from './insights';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import { ChevronLeft, ChevronRight, Download, MapPin, Pause, Play, Plus, RotateCcw, X } from 'lucide-react';
import { s, all, date, time, map, miles, pct, top, loc, pinName, symbol, profile } from './data';


// Read only the fields needed for the comparison. Never render imported links,
// client data, videos, predictions, or arbitrary HTML from another report.
const normalize = value => typeof value === 'string' ? value.trim().replace(/\s+/g,' ').replace(/’/g,"'").toLowerCase() : '';
const numeric = ['centerLat','centerLng','spacingKm','gridSize','totalPins'];
const labels = ['targetBusiness','targetDomain','city','stateCode','keyword','targetType','network'];
const counterpart = new Map(all.map(p=>[p.key,p]));
const isBox = p => p.kind==='other_onebox' || p.kind==='own_onebox';
const scope = Object.fromEntries([...numeric,...labels].map(k=>[k,s[k]]));
const expect = (test,message) => {if(!test) throw new Error(message)};
function snapshot(input) {
  expect(input && Array.isArray(input.pins), 'Choose a Chrome scan JSON file.');
  expect(labels.every(k=>normalize(s[k])===normalize(input[k])) && (input.trackAiOverviews!==false)===s.trackAiOverviews,
    'Use the same business, website, market, keyword, Chrome search and network, with AI capture on.');
  expect(numeric.every(k=>input[k]===s[k]), 'Grid size, center or spacing differs from the report.');
  expect(input.status==='COMPLETED' && input.failedPins===0 && input.completedPins===s.totalPins &&
    input.pins.length===s.totalPins && all.length===s.totalPins, 'Only complete scans covering the full grid can be compared.');
  const timestamp=Date.parse(input.createdAt);
  expect(/^\d{4}-\d\d-\d\dT.+(?:Z|[+-]\d\d:\d\d)$/.test(input.createdAt) && Number.isFinite(timestamp), 'The scan needs a valid dated capture time.');
  const seen = new Set();
  const pins=input.pins.map(p=>{
    const row=p?.rowIdx??p?.row, col=p?.colIdx??p?.col;
    const key='R'+(row+1)+'C'+(col+1), ref=counterpart.get(key);
    expect(ref && p.status==='COMPLETED' && p.lat===ref.lat && p.lng===ref.lng && !seen.has(key) && Number.isInteger(row) && Number.isInteger(col),
      'All completed pins must match the same rows, columns and exact coordinates.');
    seen.add(key);
    const kind=p.packRank?.kind??p.kind, rank=p.packRank?.rank??p.local??null;
    const ai=p.targetCitedInAi??p.ai, shown=p.hasAiOverview??p.shown;
    expect(['ranked','outside','own_onebox','other_onebox','none','unknown'].includes(kind) &&
      (kind==='ranked'?Number.isInteger(rank)&&rank>=1&&rank<=20:rank===null||kind==='own_onebox'),
      'Missing or ambiguous local measurements prevent a like-for-like comparison.');
    expect((ai==null||typeof ai==='boolean') && (shown==null||typeof shown==='boolean') && (!ai||shown),
      'This scan needs an explicit AI result at each location.');
    const names=p.topCompetitors??p.competitors;
    const competitors=!isBox({kind}) && Array.isArray(names) ? names.slice(0,3).filter(n=>typeof n==='string'&&n.trim()&&n.length<260) : [];
    const adCount=p.insights ? p.insights.adsAboveYou : p.above;
    const above=rank&&Number.isSafeInteger(adCount)&&adCount>=0 ? adCount : null;
    const single=p.holder??names?.[0];
    const holder=isBox({kind})&&typeof single==='string'&&single.length<260?single:null;
    return {key,row,col,power:ref.power,review:!!p.review||(timestamp===Date.parse(s.createdAt)&&!!ref.review),x:ref.x,y:ref.y,lat:p.lat,lng:p.lng,status:'COMPLETED',kind,local:rank,ai,shown,competitors,above,holder,aiPack:p.aiPack===true};
  }).sort((a,b)=>a.row-b.row||a.col-b.col);
  return {...scope,recordedBusiness:input.recordedBusiness||input.targetBusiness,status:'COMPLETED',completedPins:pins.length,failedPins:0,trackAiOverviews:s.trackAiOverviews,createdAt:new Date(timestamp).toISOString(),pins};
}
const snapshots = [...historyScans,s].flatMap(value=>{
  try {return [snapshot(value)]} catch {return []}
}).filter((item,i,list)=>list.findIndex(t=>t.createdAt===item.createdAt)===i).sort(byTime);
function byTime(a,b){return a.createdAt.localeCompare(b.createdAt)}
// Imported comparisons live only in this document. Refreshing removes them.
let fileScans=[];
export const importedHistory=()=>fileScans;
const latestReport = new Date(s.createdAt).toISOString();
const day = t => new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:profile.zone});
const modes = [
  {key:'local',label:'Local top 3',test:top},
  {key:'ai',label:'AI inclusion',test:p=>p.ai},
  {key:'coverage',label:'Combined',test:p=>p.ai||top(p)},
  {key:'panels',label:'Single business',test:isBox},
  {key:'rival',label:'Competitors'},
  {key:'ads',label:'Finder ads',test:p=>p.above}
];
const localText=p=>p.kind==='own_onebox'?'Own panel':p.kind==='other_onebox'?'Other panel':loc(p);
const aiText=p=>p.ai==null?'Unverified':p.ai?'Included':p.shown?'Excluded':'No overview';
const ranked = p=>new Set(p.competitors.map(normalize));
const present=(p,mode)=>mode.key==='rival'?ranked(p).has(mode.name):mode.test(p);
const position=(p,mode)=>p.competitors.map(normalize).indexOf(mode.name)+1;
const note = (p,mode)=>{
  if(mode.key==='panels')return isBox(p)?p.holder||localText(p):'No panel';
  if(mode.key==='ads')return p.above===null?'Unmeasured':p.above+' above';
  if(mode.key==='rival')return ranked(p).size!==3?'Unavailable':position(p,mode)?'#'+position(p,mode):'Outside top 3';
  return mode.key==='local'?localText(p):mode.key==='ai'?aiText(p):top(p)?p.ai?'Both':'Top 3 only':p.ai?'AI only':'Neither';
};
function playable(scans,mode){
  // Use the exact same point set throughout playback, including additional local imports.
  const eligible=p=>mode.key==='ai'?p.ai!=null:mode.key==='ads'?p.above!==null:!p.review&&(mode.key==='coverage'?p.ai!=null&&p.kind!=='unknown':mode.key==='rival'?ranked(p).size===3:p.kind!=='unknown');
  return new Set(scans[0].pins.filter((_,i)=>scans.every(scan=>eligible(scan.pins[i]))).map(p=>p.key));
}
function rivalNames(scans,keys){
  const choices=new Map();
  for(const scan of scans)for(const pin of scan.pins)if(keys.has(pin.key)){
    for(const name of pin.competitors){
      const key=normalize(name);
      if(key===normalize(s.targetBusiness))continue;
      choices.set(key,{name,key,n:(choices.get(key)?.n||0)+1});
    }
  }
  return [...choices.values()].sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name));
}
function showPin(p,mode,matched){
  if(!matched)return ['—','grey'];
  if(mode.key==='rival')return position(p,mode)?[position(p,mode),'cyan']:['×','grey'];
  if(mode.key==='panels')return p.kind==='own_onebox'?['Own','green']:isBox(p)?['1-Box','sky']:['—','grey'];
  return value(p,mode.key);
}
const value = (p,key)=>key==='local'&&isBox(p)?[p.kind==='own_onebox'?'Own':'1-Box','sky']:
  key==='ai'?[p.ai?'AI':p.shown?'×':'—',p.ai?'purple':p.shown?'red':'grey']:symbol(p,key);
function movement(current, prior, mode, keys=playable([current,prior].filter(Boolean),mode)) {
  const pairs=current.pins.map((p,i)=>{
    const was=prior?.pins[i];
    const eligible=keys.has(p.key);
    const delta=eligible&&was?Number(present(p,mode))-Number(present(was,mode)):0;
    return {p,was,eligible,delta};
  });
  const matches=pairs.filter(({p,was})=>!p.review&&!was?.review&&p.local&&was?.local);
  const lists=pairs.filter(({p,was})=>was&&!p.review&&!was.review&&ranked(p).size===3&&ranked(was).size===3);
  return {
    pairs,
    gains:pairs.filter(r=>r.delta>0), losses:pairs.filter(r=>r.delta<0),
    matched:matches.length,
    up:matches.filter(({p,was})=>p.local<was.local).length,
    down:matches.filter(({p,was})=>p.local>was.local).length,
    changed:lists.filter(({p,was})=>p.competitors.some(n=>!ranked(was).has(normalize(n)))).length,
    lists:lists.length
  };
}
function saveBaseline(current){
  const blob=new Blob([JSON.stringify(current,null,2)],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='chrome-baseline-'+current.createdAt.slice(0,10)+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
const motion=mode=>mode.key==='ads'?['More','Fewer']:mode.key==='panels'?['New','Gone']:['Gained','Lost'];
const direction=(mode,d)=>mode.key==='ads'||mode.key==='rival'||mode.key==='panels'?(d>0?'lost':'won'):(d>0?'won':'lost');
function ReplayMap({rows,mode,focused,onPick}){
  const areas=useAreas(!!map.vintage&&preference('income',true)!==false)
  const base=ground('dark',map.image)
  const node=useRef(null),[size,resize]=useState([500,350]);
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([el])=>resize([el.contentRect.width,el.contentRect.height]));
    observer.observe(node.current);
    return ()=>observer.disconnect();
  },[]);
  const [w,h]=size,aspect=map.widthMiles/map.heightMiles;
  const span=Math.max(.001,miles,(s.gridSize-1)*miles);
  const width=Math.max(1,Math.min(Math.max(w,aspect*h),Math.min(w-52,h-76)*map.widthMiles/span));
  const px=Math.max(18,Math.min(38,width*miles/map.widthMiles*.59));
  return <div ref={node} className="hist-map">
    <div className="hist-mapImage" style={{width,height:width/aspect,'--point':px+'px'}}>
      <div className={'geo-ground'+(base.night?' osm-night':'')+(base.wide?' wide':'')} style={{backgroundImage:'url('+base.image+')'}}/>
      <Neighborhoods areas={areas} width="100%" height="100%"/>
      {rows.map(({p,delta,eligible})=>{
        const mark=eligible&&mode.key==='local'?rankMark(p):null;
        const [label,color]=showPin(p,mode,eligible);
        const text = p.key+' · '+(eligible?note(p,mode):'Not matched')+(delta?' · '+motion(mode)[delta>0?0:1]:'');
        return <button key={p.key} className={'hist-pin '+color+(mark?' rank-disc':'')+(isBox(p)&&['local','panels'].includes(mode.key)?' square':'')+(String(label).length>2?' compact':'')}
          style={{...mark?.style,left:(100*p.x)+'%',top:(100*p.y)+'%'}}
          onClick={()=>onPick(p.key)} aria-pressed={p.key===focused} title={text} aria-label={text}>
          {mark?.label??label}{delta!==0&&<i className={direction(mode,delta)}>{delta>0?'+':'−'}</i>}
        </button>;
      })}
    </div>
    <span className="hist-source">{map.credit}</span>
  </div>;
}
function PointDetails({row,prior,current,open,jump,mode}){
  const {p,was}=row;
  const real=counterpart.get(p.key);
  const detail=mode.key==='rival'?'Rival rank':mode.key==='ads'?'Finder ads':mode.key==='panels'?'Panel holder':'AI Overview';
  const read=x=>detail==='AI Overview'?aiText(x):note(x,mode);
  const event=mode.key==='ads'?'finder':mode.key==='rival'||mode.key==='panels'?'local':null;
  const scene=event?real.chapters.find(m=>m.type===event)?.time:null;
  const show=()=>open?open(real,all,scene??(real.review?'review':'frame')):jump({label:p.key,id:'history-'+p.key,fn:x=>x.key===p.key,layer:'local'});
  return <div className="hist-inspect">
    <div className="hist-pinHead"><strong><MapPin size={14}/>{pinName(p)}</strong><button onClick={show}><Play size={12}/> {day(s.createdAt)} recording</button></div>
    <div className="hist-pinLine"><span>Scan</span><span>Local</span><span>{detail}</span></div>
    {was&&<div className="hist-pinLine"><span>{day(prior.createdAt)}</span><b>{localText(was)}</b><b>{read(was)}</b></div>}
    <div className="hist-pinLine active"><span>{day(current.createdAt)}</span><b>{localText(p)}</b><b>{read(p)}</b></div>
    {real.review&&(prior?.createdAt===latestReport||current.createdAt===latestReport)&&<small>Reported rank flagged for video review.</small>}
  </div>
}
export default function History({open,jump}){
  const [imports,setImports]=useState(fileScans), [range,setRange]=useState(()=>[30,90,0].includes(preference('range',30))?preference('range',30):30);
  const archive=[...snapshots,...imports].filter(x=>x.createdAt<=latestReport).sort(byTime);
  const windowed=days=>archive.filter(x=>!days||Date.parse(latestReport)-Date.parse(x.createdAt)<=days*86400000);
  const scans=windowed(range);
  const auto=typeof location!=='undefined'&&location.hash==='#replay'&&scans.length>1;
  const [index,setIndex]=useState(auto?0:scans.length-1);
  const [layer,setMode]=useState(modes[0]),[rival,setRival]=useState(''), [point,pick]=useState(null),[playing,play]=useState(auto);
  const [message,setMessage]=useState(''), [busy,setBusy]=useState(false), fileInput=useRef(null);

  const latest=scans.length-1;
  useEffect(()=>{
    if(!playing)return;
    const timer=setTimeout(()=>{if(index+1>=latest)play(false);setIndex(Math.min(index+1,latest))},3000);
    return ()=>clearTimeout(timer);
  },[playing,index,latest]);
  if(!scans.length)return <section className="panel hist"><h2>Scan history</h2><p>Replay needs a complete scan with the same keyword and pin coordinates.</p></section>;
  const current=scans[index],prior=scans[index-1];
  const keys=playable(scans,layer);
  const rivals=layer.key==='rival'?rivalNames(scans,keys):[];
  const mode={...layer,name:(rivals.find(x=>x.key===rival)||rivals[0])?.key};
  const ads=mode.key==='ads',matching=ads||mode.key==='rival';
  const {pairs,gains,losses,up,down,matched,changed,lists}=movement(current,prior,mode,keys);
  const row=pairs.find(({p})=>p.key===point)||gains[0]||losses[0]||pairs.find(x=>x.eligible&&present(x.p,mode))||pairs.find(x=>x.eligible)||pairs[0];
  const score=scan=>scan.pins.reduce((sum,p)=>keys.has(p.key)?sum+Number(present(p,mode)):sum,0);
  const visible=score(current),before=prior?score(prior):null;
  const size=current.pins.length,den=keys.size;
  const percent=!den?'—':ads?(visible/den).toFixed(2):pct(visible,den);
  const delta=prior&&den?Math.round((visible-before)/den*(ads?100:1000))/(ads?100:10):0;
  const [gainLabel,lossLabel]=motion(mode);
  const description=ads?'ads above per pin · '+den+' matched':visible+' of '+den+' · '+(mode.key==='rival'?'Rival in top 3':mode.key==='panels'?'Single panels':mode.label);
  const places = (n,singular,plural)=>n+' '+(n===1?singular:plural);
  const box=[prior,current].filter(Boolean).filter(scan=>scan.pins.some(p=>p.kind==='own_onebox'));
  function seek(i){play(false);setIndex(i)}
  function clear(){fileScans=[];setImports([]);setRange(0);seek(snapshots.length-1);setMessage('Comparison files removed.')}
  async function add(files){
    if(!files.length)return;
    play(false); setBusy(true);setMessage('');
    try{
      expect(files.length<=40&&files.every(f=>f.size<=10485760)&&files.reduce((n,f)=>n+f.size,0)<=25000000,'Select up to 40 JSON files, 10 MB per file and 25 MB in total.');
      const additions=[];let duplicates=0;
      for(const file of files){
        const scan=snapshot(JSON.parse(await file.text()));
        expect(scan.createdAt<=latestReport,'Choose a scan no later than this report.');
        if(archive.concat(additions).some(x=>x.createdAt===scan.createdAt))duplicates++;
        else additions.push(scan);
      }
      if(additions.length){
        fileScans=[...imports,...additions];setImports(fileScans);setRange(0);setIndex(archive.length+additions.length-1);
      }
      setMessage([additions.length&&places(additions.length,'scan added','scans added'),duplicates&&places(duplicates,'duplicate skipped','duplicates skipped')].filter(Boolean).join(' · '));
    }catch(err){setMessage('No scans added. '+(err instanceof SyntaxError?'Choose a valid JSON report.':err.message))}
    finally{setBusy(false)}
  }
  return <section className="hist panel" aria-label="Scan history">
    <div className="hist-head">
      <div><h2>Market Replay</h2><select style={{background:'#182333',color:'white',border:'1px solid #364357',borderRadius:7,padding:6,marginRight:10}} aria-label="History window" value={range} onChange={e=>{const d=Number(e.target.value);remember("range",d);setRange(d);seek(windowed(d).length-1)}}><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={0}>All history</option></select><small>{places(scans.length,'scan','scans')} · {den} of {size} comparable locations · {miles} mi spacing</small></div>
      <div className="hist-switch">{modes.filter(m=>!["ai","coverage"].includes(m.key)||scans.some(v=>v.pins.some(p=>p.shown))).map(m=><button key={m.key} aria-pressed={mode.key===m.key} onClick={()=>{setMode(m);pick(null)}}>{m.label}</button>)}</div>
    </div>
    {historyScans.some(h=>h.recordedBusiness&&h.recordedBusiness!==s.targetBusiness)&&<p className="li-note">{day(current.createdAt)} · Tracked as <strong>{current.recordedBusiness}</strong></p>}
    {historyScans.some(h=>h.identityFallback)&&<p className="muted">A Google business ID was missing. We matched the business, website, campaign, keyword and exact grid across these scans.</p>}
    <div className="hist-grid">
      <div className="hist-left">
        <ReplayMap rows={pairs} mode={mode} focused={row.p.key} onPick={pick}/>
        <div className="hist-track">
          {latest>0?<><button className="hist-play" aria-label={playing?'Pause replay':'Play scans chronologically'} onClick={()=>{if(!playing&&index===latest)setIndex(0);play(!playing)}}>
          {playing?<Pause size={15} fill="currentColor"/>:index===latest?<RotateCcw size={16}/>:<Play size={14} fill="currentColor"/>}</button>
          <button aria-label="Earlier scan" disabled={!prior} onClick={()=>seek(index-1)}><ChevronLeft size={17}/></button>
          <div className="hist-rail">
            <input type="range" aria-label="Scan timeline" min="0" max={latest} step="1" value={index} onChange={e=>seek(+e.target.value)} aria-valuetext={date(current.createdAt)+' '+time(current.createdAt)} style={{'--progress':pct(index,latest)}}/>
            <div><button onClick={()=>seek(0)}>{day(scans[0].createdAt)}</button><button onClick={()=>seek(latest)}>{day(scans[latest].createdAt)}</button></div>
          </div>
          <button aria-label="Later scan" disabled={index===latest} onClick={()=>seek(index+1)}><ChevronRight size={17}/></button></>:<small>{input.history===null?'History could not be loaded. Reload to retry.':'One matching scan. Extend the window or repeat this grid to play history.'}</small>}
        </div>
      </div>
      <div className="hist-right">
        <div className="hist-label" aria-live="polite">
          <strong>{date(current.createdAt)}</strong><span>{time(current.createdAt)} · {index+1}/{scans.length}</span>
        </div>
        {mode.key==='rival'&&!!rivals.length&&<select className="hist-rivals" aria-label="Compare competitor across scans" value={mode.name} onChange={e=>{setRival(e.target.value);pick(null)}}>{rivals.map(x=><option key={x.key} value={x.key}>{x.name}</option>)}</select>}
        <div className="hist-value"><strong>{percent}</strong><span>{den?description:'No shared measurements'}</span>
          {!!den&&prior&&<b className={delta&&mode.key!=='panels'?direction(mode,delta):''}>{delta>0?'+':''}{delta}{ads?' ads':' pp'}</b>}
        </div>
        {!den?<p>These files have no matching {ads?'ad counts above the business':mode.key==='rival'?'complete top-three lists':'verified results'} across every date.</p>:prior?<div className={'hist-changes'+(mode.key==='panels'?' panels':'')}>
          <span>Since {day(prior.createdAt)}</span>
          {[[gains,gainLabel,direction(mode,1)],[losses,lossLabel,direction(mode,-1)]].map(([items,title,c])=><div key={title} className={c}>
            <strong>{title} {items.length}</strong>
            {items.map(x=><button key={x.p.key} onClick={()=>pick(x.p.key)} aria-pressed={row.p.key===x.p.key}>{x.p.key}</button>)}
          </div>)}
        </div>:<p className="hist-first">{latest?'First matching scan. Advance the timeline to see which locations changed.':'Add a later scan to see how rankings changed at each location.'}</p>}
        <PointDetails mode={mode} row={row} prior={prior} current={current} open={open} jump={jump}/>
        {matching&&den>0&&<small>{ads?'Paid listings above the business in Local Finder.':'Numbers show the selected competitor’s position in the top three. × means outside.'} A dash excludes points without comparable data on every date.</small>}
        {mode.key==='panels'&&<small>{current.pins.filter(p=>p.kind==='own_onebox').length} owned · {current.pins.filter(p=>p.kind==='other_onebox').length} held by others. A dash means no single-business panel.</small>}
        {['local','coverage'].includes(mode.key)&&box.length>0&&<small>Owned single-business panels are counted as first place. {box.map(x=>day(x.createdAt)+' had '+places(x.pins.filter(p=>p.kind==='own_onebox').length,'owned single-business panel','owned single-business panels')+'.').join(' ')}</small>}
        {mode.key==='ai'&&<small>AI means included. × means excluded. A dash means no AI Overview.</small>}
      </div>
    </div>
    {prior&&<HistoryInsights scan={current} previous={scans.slice(0,index)} open={open}/>}
    {prior&&<div className="hist-moves">
      <div><strong>{matched?up+' improved · '+(matched-up-down)+' unchanged · '+down+' declined':'No matched ranks'}</strong><small>{matched} locations had numeric ranks in both scans.</small></div>
      <div><strong>{lists?changed+' of '+lists+' locations changed top-three businesses':'No complete top-three lists'}</strong><small>Counts a business entering or leaving the top three where both lists were complete.</small></div>
      {hasAI&&pairs.every(r=>r.p.ai!=null&&r.was.ai!=null)&&<div><strong>{places(pairs.filter(r=>r.p.ai!==r.was.ai).length,'AI inclusion change','AI inclusion changes')}</strong><small>{pairs.filter(r=>!r.was.ai&&r.p.ai).length} gained · {pairs.filter(r=>r.was.ai&&!r.p.ai).length} lost across {size} locations.</small></div>}
    </div>}
    <div className="hist-files">
      <input hidden ref={fileInput} type="file" accept=".json,application/json" multiple onChange={e=>{add([...e.currentTarget.files]);e.currentTarget.value=''}}/>
      <button disabled={busy} onClick={()=>fileInput.current.click()}><Plus size={15}/>{busy?'Reading…':'Add scan JSON'}</button>
      <button onClick={()=>saveBaseline(current)}><Download size={15}/>Export {day(current.createdAt)} baseline</button>
      {!!imports.length&&<button disabled={busy} onClick={clear}><X size={14}/>Clear imports</button>}
      <small>Matching Chrome scans only. Files stay in this tab until refresh.</small>
    </div>
    {message&&<p className="hist-msg" role="status">{message}</p>}
  </section>
}
