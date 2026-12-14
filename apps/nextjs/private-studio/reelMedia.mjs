// Time selection affects only the picture. Ranks always come from the scan.
const limitOffset=y=>Math.min(.30,Math.max(.03,y-.09));
const clamp=(n,hi)=>Math.min(hi,Math.max(0,n));
function waitFor(video,event,signal,action){
 return new Promise((resolve,reject)=>{
   signal.throwIfAborted();
   function done(e){
     clearTimeout(timer);
     video.removeEventListener(event,done);
     video.removeEventListener('error',done);
     signal.removeEventListener('abort',done);
     if(e?.type===event)resolve();else reject(new Error('Recording unavailable'));
   }
   const timer=setTimeout(done,8000);
   signal.addEventListener('abort',done,{once:true});
   video.addEventListener('error',done,{once:true});
   video.addEventListener(event,done,{once:true});
   action();
 });
}
function surface(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}

// Older scans predate the chapter index. Look for the repeated gold review
// stars on the left of a mobile results list. Never infer identity from pixels.
function listRows({width:w,height:h,data}){
 const rows=[];
 for(let y=Math.floor(h*.1);y<h*.94;y++){
   let gold=0,ink=0;
   for(let x=6;x<w*.43;x++){
     const i=(y*w+x)*4;
     if(data[i]>190&&data[i+1]>115&&data[i+1]<224&&data[i]-data[i+2]>104&&data[i+1]-data[i+2]>42)gold++;
     if(data[i]<135&&data[i+1]<135&&data[i+2]<135)ink++;
   }
   if(gold>=2&&gold<=12&&ink>=3&&(!rows.length||y-rows.at(-1)>h*.11))rows.push(y);
 }
 return rows;
}
export function listScore(img){
 const rows=listRows(img),h=img.height;
 if(rows.length!==3)return 0;
 const [a,b,c]=rows,step=(c-a)/2;
 // Eliminate isolated yellow icons in ads, maps and AI answer cards.
 if(step<h*.15||step>h*.29||Math.abs(b-a-step)>h*.032)return 0;
 return 30-Math.abs(a/h-.19)-Math.abs(c/h-.66);
}

async function extract(path,mode,signal,override){
 const video=document.createElement('video');
 video.muted=true;video.playsInline=true;video.preload='auto';
 const marks=fetch(path+(path.includes('?')?'&':'?')+'marks=1',{signal}).then(r=>r.ok?r.json():[]).catch(()=>[]);
 try{
   await waitFor(video,'loadeddata',signal,()=>{video.src=path});
   const duration=video.duration;
   if(!Number.isFinite(duration)||duration<.25||duration>240||!video.videoWidth)throw Error('No playable recording');
   const seek=async t=>{
     signal.throwIfAborted();
     const at=clamp(t,duration-.07);
     if(Math.abs(video.currentTime-at)>.01)await waitFor(video,'seeked',signal,()=>{video.currentTime=at});
   };
   const chapters=await marks;
   const preferred=chapters.find(m=>mode==='ai'?m.type==='ai':m.listing)||
     (mode!=='ai'&&chapters.find(m=>m.type==='local'));
   let at=override??preferred?.time;
   if(override==null&&mode!=='ai'&&mode!=='box'){
     const ctx=surface(270,480).getContext('2d',{willReadFrequently:true});
     const times=[...chapters.filter(m=>m.listing||m.type==='local').map(m=>m.time)];
     // Prefer the complete local list, often shown after the map has scrolled.
     for(let t=duration*.34;t<duration*.84;t+=Math.max(.85,duration/40))times.push(t);
     let best=0;
     for(const t of times){
       await seek(t);ctx.drawImage(video,0,0,270,480);
       const score=listScore(ctx.getImageData(0,0,270,480));
       if(score>best){best=score;at=t}
       if(score>29.89)break;
     }
     if(best>0&&best<29.89){
       const center=at;
       for(const offset of [-.4,-.2,.2,.4]){
         await seek(center+offset);ctx.drawImage(video,0,0,270,480);
         const score=listScore(ctx.getImageData(0,0,270,480));
         if(score>best){best=score;at=center+offset}
       }
     }
   }
   if(!Number.isFinite(at))throw Error('No matching scene');
   const w=Math.min(540,video.videoWidth),h=Math.min(1100,Math.round(w*video.videoHeight/video.videoWidth));
   const frames=[];
   // Decode once, then preview, scrub and export from the exact same frames.
   for(let i=0;i<=12;i++){
     await seek(at-1.2+i*.1);
     const c=surface(w,h);c.getContext('2d').drawImage(video,0,0,w,h);frames.push(c);
   }
   const last=surface(270,480).getContext('2d');
   last.drawImage(video,0,0,270,480);
   const pixels=last.getImageData(0,0,270,480);
   const offset=listScore(pixels)>0?limitOffset(listRows(pixels)[0]/480):null;
   return {frames,at,duration,offset};
 }finally{video.removeAttribute('src');video.load()}
}

export async function loadPair(paths,mode,overrides,signal){
 const controller=new AbortController(),abort=()=>controller.abort();
 signal.throwIfAborted();signal.addEventListener('abort',abort,{once:true});
 const deadline=setTimeout(abort,24000);
 try{
   // If only one date has usable phone evidence, draw a rank card for the other.
   const pair=await Promise.all(paths.map((path,i)=>path?
     extract(path,mode,controller.signal,overrides[i]).catch(()=>null):null));
   signal.throwIfAborted();
   if(!pair.some(Boolean))throw Error('No usable scenes');
   return pair;
 }
 finally{clearTimeout(deadline);signal.removeEventListener('abort',abort);abort()}
}
