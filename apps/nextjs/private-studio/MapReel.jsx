import React,{useEffect,useRef,useState} from 'react';
import {business,s,date,place,map,all,pct,top,loc,aival} from './data';
import {input,hasAI} from './input';
import {Download} from 'lucide-react';

// Recorded locally from observed pins. The grid is a chart, never simulated phone footage.
export default function MapReel({brand}){
 const canvas=useRef(),stop=useRef(),[busy,setBusy]=useState(false),[issue,error]=useState('');
 const slides=[
   ['Local top 3',p=>p.localMeasured,top,loc,'#58e4ae'],
   ...(hasAI?[['AI inclusion',p=>p.ai!==null,p=>p.ai,p=>p.featured?'#'+p.featured:p.ai?'✓':p.shown?'×':'–','#bf9bff']]:[]),
   ['Ads above listing',p=>p.above!=null,p=>p.above>0,p=>p.above,'#ffc476'],
   ['Organic visibility',p=>p.organicKnown&&s.targetDomain,p=>!!p.organic.find(x=>x.domain===s.targetDomain),p=>p.organic.find(x=>x.domain===s.targetDomain)?.rank||'–','#75d6ff']
 ].filter(([,known])=>all.some(known));
 if(!slides.length)slides.push(['Search locations',()=>true,()=>true,p=>p.key,'#75d6ff']);
 const draw=useRef();
 useEffect(()=>{
   const ctx=canvas.current.getContext('2d'),base=performance.now(),image=new Image();
   image.src=map.image;let id;
   const paint=ms=>{
     const pos=ms*slides.length/20000;
     const [title,known,hit,label,color]=slides[Math.floor(pos)%slides.length];
     const n=all.filter(p=>known(p)&&hit(p)).length,d=all.filter(known).length;
     ctx.fillStyle='#0c111b';ctx.fillRect(0,0,1080,1350);
     const text=(str,x,y,size,tone='#f8faff',max=952)=>{
       ctx.fillStyle=tone;ctx.font='bold '+size+'px Inter, sans-serif';ctx.fillText(str,x,y,max);
     };
     ctx.textAlign='left';ctx.fillStyle=brand.color||'#de2529';ctx.fillRect(64,61,15,47);
     text(brand.name||'Stakeout Search',99,100,40,'#ffffff',884);
     text(business,64,212,68);text('“'+s.keyword+'”',64,282,42,'#b8c8da');
     ctx.save();ctx.beginPath();ctx.roundRect(64,344,952,662,26);ctx.clip();
     ctx.fillStyle='#1b293b';ctx.fillRect(64,344,952,662);
     if(image.naturalWidth){ctx.globalAlpha=.62;ctx.drawImage(image,64,344,952,662);ctx.globalAlpha=1}
     ctx.textAlign='center';
     all.forEach((p,i)=>{
       const x=64+p.x*952,y=344+p.y*662;
       const r=Math.min(48,202/Math.max(s.gridSize,1))*Math.min(1,.3+Math.max(0,(pos%1)*8-i/all.length));
       ctx.fillStyle=known(p)&&hit(p)?color:'#283444';ctx.strokeStyle='#e7f1ff';ctx.lineWidth=2;
       ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();ctx.stroke();
       text(known(p)?label(p):'–',x,y+r*.28,r*.8,known(p)&&hit(p)?'#0c1421':'#fff',1.7*r)
     });
     ctx.restore();text(map.credit,64,1039,19,'#bdc8d5');
     text(pct(n,d),64,1172,104,color,315);text(title,405,1122,50,'white',600);
     text(n+' of '+d+' measured',405,1183,35,'#b8c8da');
     text(place+'   /   '+date(),64,1284,34);
     ctx.fillStyle=color;ctx.fillRect(0,1340,1080*(ms%20000)/20000,10);
   };
   draw.current=paint;
   function loop(t){if(!busy)paint((t-base)%20000);id=requestAnimationFrame(loop)}
   id=requestAnimationFrame(loop);
   return ()=>cancelAnimationFrame(id)
 },[busy,brand]);
 useEffect(()=>()=>stop.current?.(),[]);
 function save(){
   let stream,rec,timer,cancelled=false;
   const finish=()=>{clearInterval(timer);stream?.getTracks().forEach(t=>t.stop())};
   stop.current=()=>{cancelled=true;finish()};
   try{
     setBusy(true);error('');
     const mimeType=['video/mp4','video/webm;codecs=vp9','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
     if(!mimeType)throw Error();
     stream=canvas.current.captureStream(24);rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:5000000});
     const chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
     rec.onerror=()=>{stop.current();setBusy(false);error('Recording failed. Try a desktop browser.')};
     rec.onstop=()=>{finish();if(cancelled)return;
       setBusy(false);if(!chunks.length){error('No video was produced.');return}
       const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(chunks,{type:mimeType}));
       a.download='Stakeout-'+s.createdAt.slice(0,10)+(mimeType.startsWith('video/mp4')?'.mp4':'.webm');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
     };
     draw.current(0);rec.start();const t=performance.now();
     timer=setInterval(()=>{const ms=performance.now()-t;if(ms>=20000){clearInterval(timer);rec.stop()}else draw.current(ms)},1000/24)
   }catch{finish();setBusy(false);error('Video export requires browser support for canvas recording.')}
 }
 return <><canvas ref={canvas} width="1080" height="1350" style={{width:'100%',maxWidth:375,maxHeight:'57vh',objectFit:'contain'}} aria-label="Animated map of measured results"/>
 <div><div className="rep-kicker">20 seconds · 1080 × 1350</div><h2>Market highlights</h2>
 <p>Uses the actual scan map, business name and keyword. Keep this tab visible while recording.</p>
 <button className="rep-open" disabled={busy} onClick={save}><Download size={16}/>{busy?'Recording 20 seconds…':'Save map reel'}</button>
 {issue&&<p role="alert">{issue}</p>}</div></>
}
