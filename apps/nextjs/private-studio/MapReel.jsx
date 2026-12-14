import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Check,Clapperboard,Copy,Download,History,Image as Picture,Pause,Play,Share2,ShieldCheck} from 'lucide-react';
import {s,map,profile} from './data';
import {input,historyScans} from './input';
import {importedHistory} from './History';
import {planReels,project,footageFor,scenes,seconds} from './reelStory.mjs';
import {compositor} from './reelCanvas.mjs';
import {loadPair} from './reelMedia.mjs';
import {renderVideo} from './reelExport.mjs';

const clock=t=>'0:'+String(Math.floor(t)).padStart(2,'0');
const titles=['Opening','Earlier grid','Before','After','Movement','Results'];
const filename=ext=>'Search-highlights-'+s.createdAt.slice(0,10)+ext;
function save(blob,ext){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(blob);
 a.download=filename(ext);
 document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function defaultPrivacy(){
 try{const prefs=JSON.parse(sessionStorage.getItem('stakeout.reel.privacy.v1'));
   return {hideName:!!prefs?.hideName,hideKeyword:!!prefs?.hideKeyword}
 }catch{return {hideName:false,hideKeyword:false}}
}
function Preview({model,paths,controls,settings,lock}){
 const canvas=useRef(null),pos=useRef(0);
 const [play,playing]=useState(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches);
 const [time,seek]=useState(0),[art,ready]=useState(null),[problem,error]=useState('');
 const [media,setMedia]=useState(null),[range,adjust]=useState([null,null]);
 const [clipMode,useClips]=useState(true),[notice,info]=useState('');
 const [progress,update]=useState(null),[cached,cache]=useState(null);
 const [copied,copy]=useState(false),[manual,display]=useState(false);
 const job=useRef(null),lifetime=useRef(null);
 const busy=progress!==null;
 // File sharing needs a fresh tap after encoding. Send only the finished file,
 // never a report URL, original recording or draft caption.
 const shareData=useMemo(()=>{
   if(!cached||!navigator.share||!navigator.canShare)return null;
   try{
     const file=new File([cached],filename(cached.type==='video/mp4'?'.mp4':'.webm'),{type:cached.type});
     const data={files:[file]};
     return navigator.canShare(data)?data:null;
   }catch{return null}
 },[cached]);
 async function shareVideo(){
   try{await navigator.share(shareData)}
   catch(e){if(e.name!=='AbortError')error('Sharing is unavailable here. Download the video and share it from your device.')}
 }
 useEffect(()=>{
   const controller=new AbortController();lifetime.current=controller;
   return ()=>{controller.abort();job.current?.abort()}
 },[]);
 useEffect(()=>{
   const controller=new AbortController();
   const signal=controller.signal;
   ready(null);cache(null);error('');info('');setMedia(null);
   async function prepare(){
     let frames=null;
     if(paths&&clipMode){
       try{
         frames=await loadPair(paths,model.mode,range,signal);
         if(!signal.aborted&&frames.includes(null))info((frames[0]?'Before':'After')+' phone clip available. The other date uses a rank card.');
       }
       catch{if(!signal.aborted)info('No matching phone scenes. Showing rank cards instead.')}
     }
     if(signal.aborted)return;
     const art=await compositor(model,map,input.logo,frames);
     if(signal.aborted)return;
     setMedia(frames);ready(art);
   }
   prepare().catch(()=>{if(!signal.aborted)error('Unable to prepare the preview. Reopen the reel to retry.')});
   return ()=>controller.abort();
 },[model,paths,range,clipMode]);
 useEffect(()=>{
   if(!art)return;
   let request,last;
   function draw(now){
     if(last!=null&&play)pos.current=(pos.current+(now-last)/1000)%seconds;
     last=now;art.paint(canvas.current,pos.current);
     seek(Math.floor(pos.current*10)/10);
     if(play)request=requestAnimationFrame(draw);
   }
   draw(performance.now());
   return ()=>cancelAnimationFrame(request);
 },[art,play]);
 function jump(t){
   pos.current=t;seek(t);playing(false);art?.paint(canvas.current,t);
 }
 function reset(){
   job.current?.abort();job.current=null;ready(null);cache(null);
 }
 async function download(){
   if(busy||!art||job.current)return;
   if(cached){save(cached,cached.type==='video/mp4'?'.mp4':'.webm');return}
   const controller=new AbortController();job.current=controller;
   lock(true);update(0);error('');playing(false);
   try{
     const blob=await renderVideo(art.paint,controller.signal,p=>{
       if(!controller.signal.aborted){update(Math.round(p*100));jump(Math.min(p*seconds,17.95))}
     });
     if(controller.signal.aborted)return;
     cache(blob);save(blob,blob.type==='video/mp4'?'.mp4':'.webm');
   }catch(e){if(!controller.signal.aborted)error(e.message||'Video export failed. Try a different browser.')}
   finally{if(!controller.signal.aborted){job.current=null;lock(false);update(null)}}
 }
 function cancel(){job.current?.abort();job.current=null;lock(false);update(null);jump(0)}
 function cover(){
   const signal=lifetime.current.signal;
   art.cover().toBlob(blob=>{
     if(signal.aborted)return;
     if(blob)save(blob,'.jpg');else error('Could not create the cover.');
   },'image/jpeg',.95);
 }
 async function caption(){
   try{await navigator.clipboard.writeText(model.caption);copy(true)}catch{display(true)}
 }
 const stage=Math.max(0,scenes.findLastIndex(x=>time>=x));
 const loading=!art&&!problem;
 return <>
   <div className="rm-player">
     <div className="win-screen">
       <canvas ref={canvas} width="1080" height="1920" aria-label={model.caption} />
       {!art&&<div role="status">{loading?(paths&&clipMode?'Finding phone scenes…':'Drawing your map…'):'Preview unavailable'}</div>}
     </div>
     <div className="rm-transport">
       <button type="button" disabled={!art||busy} aria-label={play?'Pause reel':'Play reel'} onClick={()=>playing(!play)}>{play?<Pause/>:<Play/>}</button>
       <input aria-label="Reel position" disabled={!art||busy} type="range" min="0" max="17.99" step=".01" value={time} onChange={e=>jump(+e.target.value)}/>
       <span>{clock(time)} / 0:18</span>
     </div>
   </div>
   <div className="win-details">
     <div className="rep-kicker"><Clapperboard size={16}/> Reel Maker</div>
     <h2>{model.display.join(' → ')}</h2>
     <div className="rm-sub">{model.intro} · {model.wins} {model.result}</div>
     {controls}
     {settings}
     <div className="rm-scenes" aria-label="Jump to scene">
       {titles.map((label,i)=><button type="button" aria-pressed={i===stage} disabled={busy||!art} key={label} onClick={()=>jump(scenes[i]+(i===2||i===3?1.9:.65))}><small>{clock(scenes[i])}</small>{label}</button>)}
     </div>
     {paths&&<label className="rm-check"><input type="checkbox" checked={clipMode} disabled={busy} onChange={e=>{reset();useClips(e.target.checked)}}/>Use phone clips</label>}
     {media&&<details className="rm-adjust" onToggle={e=>{if(e.currentTarget.open)jump(media[0]?6.9:9.9)}}>
       <summary>Review or adjust phone clips</summary>
       {media.map((clip,i)=>clip&&<label key={i}>{i?'After':'Before'}
         <input type="range" step=".1" min="0" max={clip.duration-.1} defaultValue={clip.at} disabled={busy} aria-label={(i?'After':'Before')+' clip time'}
           onChange={e=>{e.target.nextSibling.textContent=Number(e.target.value).toFixed(1)+'s'}}
           onBlur={e=>{if(Math.abs(+e.target.value-clip.at)>.06){const next=[...range];next[i]=+e.target.value;jump(i?9.9:6.9);reset();adjust(next)}}}
           onPointerUp={e=>e.currentTarget.blur()} onKeyUp={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
         <span>{clip.at.toFixed(1)}s</span></label>)}
     </details>}
     <div className="rm-note" role="status">{model.masked?<><ShieldCheck size={15}/>Clean grid and rank cards hide labels and phone footage. The source report stays unchanged.</>:notice||(media?'Check the selected phone clips before sharing.':loading?'Preparing your reel…':'Animated grid with before and after results.')}</div>
     <div className="rm-output">
       {shareData&&<button type="button" style={{gridColumn:'1 / -1'}} className="rep-open" onClick={shareVideo}><Share2 size={16}/>Share video</button>}
       <button className="rep-open" disabled={!art} onClick={busy?cancel:download}><Download size={16}/>{busy?'Cancel · '+progress+'%':cached?'Download '+(cached.type==='video/mp4'?'MP4':'WebM'):'Save reel'}</button>
       <button className="rep-ghost" disabled={busy||!art} onClick={cover}><Picture size={16}/>Save cover</button>
     </div>
     <div className="rm-foot"><small>18s · 1080 × 1920 · Silent</small>
       <button className="rm-copy" disabled={busy} onClick={caption}>{copied?<Check size={15}/>:<Copy size={15}/>}{copied?'Copied':'Copy caption'}</button>
     </div>
     {manual&&<textarea aria-label="Reel caption" value={model.caption} readOnly autoFocus onFocus={e=>e.target.select()}/>}
     {problem&&<p role="alert">{problem}</p>}
   </div>
 </>
}

export default function MapReel({brand,viewHistory}){
 const {list,best}=useMemo(()=>planReels(s,[...historyScans,...importedHistory()],profile.zone),[]);
 const [selected,select]=useState(best),[mode,change]=useState('auto'),[point,pick]=useState('');
 const [privacy,set]=useState(defaultPrivacy),[busy,lock]=useState(false);
 const options=selected?.choices||[],choice=options.find(x=>x.mode===mode)||options[0];
 const hero=choice?.wins.find(x=>x.p.key===point)||choice?.wins[0];
 const model=useMemo(()=>hero&&project(selected.c,choice,hero,privacy,brand),[selected,choice,hero,privacy,brand]);
 const paths=useMemo(()=>hero&&footageFor(hero,input.shared,privacy),[hero,privacy]);
 function toggle(field){
   const next={...privacy,[field]:!privacy[field]};
   set(next);try{sessionStorage.setItem('stakeout.reel.privacy.v1',JSON.stringify(next))}catch{}
 }
 const choose=list.length>1?<label>Compare with<select disabled={busy} value={list.indexOf(selected)} onChange={e=>{
   select(list[Number(e.target.value)]);change('auto');pick('');
 }}>{list.map(({c,choices},i)=><option key={i} value={i}>{c.from}{choices.length?'':' · No wins'}</option>)}</select></label>:null;
 if(!hero)return <div className="win-empty">
   <div className="rep-kicker"><History size={16}/> Reel Maker</div>
   <h2>{selected?'No verified wins for these dates':input.history===null?'History unavailable':'One more scan to compare'}</h2>
   {choose}
   <p>{selected?'Choose another comparison or check back after the next scan.':
    input.history===null?'Reload this report to try loading historical results again.':
    'A highlight reel needs two completed scans of the same keyword at the same locations. Repeat this grid or open History for comparisons.'}</p>
   <button className="rep-open" onClick={viewHistory}><History size={16}/>View history</button>
 </div>;
 const describe=x=>x.opponent&&model.masked?'Competitor takeover':x.label;
 const controls=<div className="rm-config">
   <label>Story<select aria-label="Reel type" disabled={busy} value={mode==='auto'?'auto':String(options.indexOf(choice))} onChange={e=>{change(e.target.value==='auto'?'auto':options[+e.target.value].mode);pick('')}}>
     <option value="auto">Auto · {describe(options[0])}</option>
     {options.map((x,i)=><option key={i} value={i}>{describe(x)}{x.opponent&&model.masked?' '+(i+1):''}</option>)}
   </select></label>
   {choose||<div className="rm-dates">{selected.c.from} → {selected.c.to}</div>}
   {choice.wins.length>1&&<label>Spotlight<select disabled={busy} value={hero.p.key} onChange={e=>pick(e.target.value)}>
     {choice.wins.map(w=><option key={w.p.key} value={w.p.key}>{w.p.key}{!['box','ai'].includes(model.mode)?' · '+(w.was.local?'#'+w.was.local:'20+')+' → #'+w.p.local:''}</option>)}
   </select></label>}
 </div>;
 const settings=<div className="rm-toggles">{[['hideName','Hide business name'],['hideKeyword','Hide keyword']].map(([key,label])=>
   <label className="rm-check" key={key}><input type="checkbox" checked={privacy[key]} disabled={busy} onChange={()=>toggle(key)}/>{label}</label>)}</div>;
 // Remount on every output-affecting change. A cached video, stale canvas or
 // in-flight download may never cross a privacy or comparison boundary.
 return <Preview key={[list.indexOf(selected),options.indexOf(choice),hero.p.key,privacy.hideName,privacy.hideKeyword].join('/')}
   {...{model,paths,controls,settings,lock}}/>;
}
