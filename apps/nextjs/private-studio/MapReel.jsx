import {reelChoices} from './signals.mjs';
import React,{useRef,useState,useEffect,useMemo} from 'react';
import {Check,Clapperboard,Copy,Download,History,Pause,Play,TrendingUp} from 'lucide-react';
import {s,map,profile} from './data';
import {input,historyScans} from './input';
import {importedHistory} from './History';
import {comparisons,preferred,rankLabel,places} from './rankingWins.mjs';
import {duration,frame,layout} from './winFrames.mjs';

const name='Ranking-wins-'+s.createdAt.slice(0,10);
function saveBlob(b,ext){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(b);a.download=name+ext;a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}

// Compositing a clean map and self-contained vector frames needs no upload or video service.
function LiveReel({comparison,brand,busy,setBusy,controls}){
 const canvas=useRef(),recorder=useRef(),playback=useRef();
 const [paused,pause]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
 const [issue,error]=useState(''),[progress,update]=useState(0),[ready,setReady]=useState(false);
 const [file,setFile]=useState(null);
 const pos=useRef(0),run=useRef(!paused);
 useEffect(()=>{
   let active=true,request,prev=null;
   const ctx=canvas.current.getContext('2d');
   const base=document.createElement('canvas');
   base.width=1080;base.height=1920;
   const bg=base.getContext('2d');
   bg.fillStyle='#090f1c';bg.fillRect(0,0,1080,1920);
   const logo=brand.logo?new Image():null;
   if(logo&&/^data:image\/(?:png|jpeg|webp);base64,/.test(brand.logo))logo.src=brand.logo;
   const image=new Image();
   const g=layout({...comparison,pairs:s.pins.map(p=>({p}))},map.widthMiles/map.heightMiles||1);
   const paint=async time=>{
     const data=frame(comparison,time,g,brand,map.credit);
     const url=URL.createObjectURL(new Blob([data],{type:'image/svg+xml;charset=utf-8'}));
     try{
       const vector=new Image();vector.src=url;await vector.decode();
       if(active){ctx.drawImage(base,0,0);ctx.drawImage(vector,0,0);
         if(logo?.naturalWidth){
           const ratio=Math.min(200/logo.naturalWidth,76/logo.naturalHeight);
           ctx.drawImage(logo,90,9,logo.naturalWidth*ratio,logo.naturalHeight*ratio);
         }}
     }finally{URL.revokeObjectURL(url)}
   };
   async function loop(){
     if(!active)return;
     const now=performance.now();
     const rec=recorder.current;
     if(rec&&rec.state==='recording'){
       const elapsed=(now-rec.started)/1000;
       if(elapsed>=duration){rec.stop();run.current=false;pause(true);prev=null}
       else pos.current=elapsed;
     }else if(run.current&&prev!=null)pos.current=(pos.current+(now-prev)/1000)%duration;
     prev=now;
     if(playback.current!==pos.current){
       playback.current=pos.current;
       try{await paint(pos.current)}catch{if(active){error('The browser could not draw this reel.');rec?.cancel();}return}
       if(active){update(Math.floor(pos.current));setReady(true)}
     }
     if(active)request=requestAnimationFrame(loop);
   }
   image.onload=()=>{if(active){bg.drawImage(image,g.x,g.y,g.width,g.height);loop()}};
   image.onerror=()=>loop();
   image.src=map.image;
   return ()=>{active=false;cancelAnimationFrame(request);recorder.current?.cancel()};
 },[comparison,brand]);
 function record(){
   error('');let stream;
   try{
     const type=['video/mp4;codecs=avc1.42E028','video/mp4','video/webm;codecs=vp9','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
     if(!type)throw Error();
     stream=canvas.current.captureStream(24);
     const rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:6500000});
     recorder.current=rec;
     const chunks=[];
     function release(){
       document.removeEventListener('visibilitychange',visibility);
       stream.getTracks().forEach(t=>t.stop());recorder.current=null;
     }
     function visibility(){
       if(document.hidden){rec.cancel();setBusy(false);error('Keep this tab visible while exporting. Please try again.')}
     }
     rec.cancel=()=>{rec.onstop=null;rec.onerror=null;if(rec.state==='recording')rec.stop();release()};
     rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
     rec.onerror=()=>{rec.cancel();setBusy(false);error('Recording failed. Try another browser.')};
     rec.onstop=()=>{
       release();setBusy(false);
       if(!chunks.length){error('No video was produced.');return}
       const result=[new Blob(chunks,{type}),type.startsWith('video/mp4')?'.mp4':'.webm'];
       setFile(result);saveBlob(...result);
     };
     pos.current=0;run.current=true;pause(false);
     rec.started=performance.now();rec.start();document.addEventListener('visibilitychange',visibility);setBusy(true);
   }catch{
     stream?.getTracks().forEach(t=>t.stop());recorder.current=null;setBusy(false);
     error('This browser cannot record video. Try desktop Chrome or Safari.');
   }
 }
 return <>
  <div className="win-screen">
   <canvas ref={canvas} width="1080" height="1920" aria-label={comparison.caption}/>
   <button disabled={busy} aria-label={paused?'Play reel':'Pause reel'} onClick={()=>{run.current=paused;pause(!paused)}}>{paused?<Play size={16}/>:<Pause size={16}/>}</button>
  </div>
  {controls(<>
    <button className="rep-open" disabled={busy||!ready} onClick={()=>file?saveBlob(...file):record()}><Download size={16}/>{busy?'Exporting · '+(duration-progress)+'s':file?'Download '+file[1].slice(1).toUpperCase():'Save reel'}</button>
    {busy&&<p>Keep this tab open and visible.</p>}{issue&&<p role="alert">{issue}</p>}
  </>)}
 </>
}

export default function MapReel({brand,viewHistory}){
 const list=useMemo(()=>comparisons(s,[...historyScans,...importedHistory()],profile.zone),[]);
 const [baseline,select]=useState(()=>list.find(c=>c.recent&&reelChoices(c).length)||preferred(list));
 const [mode,changeMode]=useState('auto');
 const choices=useMemo(()=>reelChoices(baseline),[baseline]);
 const current=choices.find(c=>c.mode===mode)||choices.find(c=>c.mode==='market'&&c.full&&c.pairs.length>1)||choices[0]||baseline;
 const [busy,setBusy]=useState(false);
 const [copied,copy]=useState(false),[manual,display]=useState(false),[fallback,setFallback]=useState(false);
 const hero=current?.hero;
 const clip=input.winClip;
 const rendered=current?.mode==="rank"&&!brand.logo&&clip&&hero&&!fallback&&clip.before===current.old.createdAt&&clip.after===s.createdAt&&
   brand.name==='Stakeout Search'&&brand.color==='#de2529';
 const choose=list.length>1?<label>Compare with<select disabled={busy} value={list.indexOf(baseline)} onChange={e=>{
   select(list[Number(e.target.value)]);changeMode('auto');copy(false);display(false);
 }}>{list.map((c,i)=><option key={c.old.createdAt} value={i}>{c.from} · {reelChoices(c).length?'Wins':'No wins'}</option>)}</select></label>:null;
 if(!hero)return <div className="win-empty">
   <div className="rep-kicker"><History size={16}/>Ranking wins</div>
   <h2>{current?'No ranking gains for these dates':input.history===null?'History unavailable':'One more scan to compare'}</h2>
   <p>“{s.keyword}” · {s.targetBusiness}</p>
   {choose}
   <p>{current?current.from+' → '+current.to+'. No confirmed upward moves between these scans. Choose another comparison or check back after the next scan.':
    input.history===null?'Reload this report to try loading historical results again.':
    'A wins reel needs two completed scans of the same keyword at the same locations. Repeat this grid or load a matching earlier scan in History.'}</p>
   <button className="rep-open" onClick={viewHistory}><History size={16}/>View history</button>
 </div>;
 const controls=save=><div className="win-details">
   <div className="rep-kicker"><Clapperboard size={16}/>{current.headline&&current.stat?current.headline:"Ranking wins"}</div>
   <h2>{current.stat||<>{rankLabel(hero.was)} → <span>{rankLabel(hero.p)}</span> at {hero.p.key}</>}</h2>
   {choices.length>1?<label>Reel type<select aria-label="Reel type" value={current.mode} disabled={busy} onChange={e=>{changeMode(e.target.value);copy(false);display(false)}}>{choices.map(c=><option key={c.mode} value={c.mode}>{c.label}</option>)}</select></label>:<small>{current.label}</small>}
   <p className="win-query">“{s.keyword}”</p>
   <p>{current.from} → {current.to}</p>
   {choose}
   <strong><TrendingUp size={17}/>{current.summary||places(current.wins.length)+' moved up'}</strong>
   <p>{current.detail||current.coverage}</p>
   <small>{duration}s · 1080 × 1920 · {rendered?'MP4':'Vertical video'}</small>
   {save}
   <button className="rep-ghost" onClick={async()=>{try{await navigator.clipboard.writeText(current.caption);copy(true)}catch{display(true)}}}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?'Caption copied':'Copy caption'}</button>
   {manual&&<textarea aria-label="Reel caption" value={current.caption} readOnly autoFocus onFocus={e=>e.target.select()}/>}
 </div>;
 return rendered?<>
   <div className="win-screen"><video aria-label="Local ranking wins" poster={clip.poster} muted playsInline autoPlay={!matchMedia('(prefers-reduced-motion: reduce)').matches} loop controls src={clip.video} onError={()=>setFallback(true)}/></div>
   {controls(<a href={clip.video} download={name+'.mp4'} className="rep-open"><Download size={16}/>Download MP4</a>)}
 </>:<LiveReel key={current.old.createdAt+current.mode} {...{comparison:current,brand,busy,setBusy,controls}}/>;
}
