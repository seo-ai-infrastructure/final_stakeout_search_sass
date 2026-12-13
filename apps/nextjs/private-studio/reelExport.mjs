import {seconds} from './reelStory.mjs';

const fps=30,width=1080,height=1920,frames=fps*seconds;
const bytes=(...values)=>new Uint8Array(values);
function join(...parts){
 const result=new Uint8Array(parts.reduce((n,p)=>n+p.byteLength,0));
 let offset=0;for(const p of parts){result.set(p,offset);offset+=p.byteLength}
 return result;
}
const text=s=>new TextEncoder().encode(s);
const short=n=>bytes(n>>>8,n);
const word=n=>bytes(n>>>24,n>>>16,n>>>8,n);
const words=(...ns)=>join(...ns.map(word));
const box=(name,...parts)=>join(word(8+parts.reduce((n,p)=>n+p.byteLength,0)),text(name),...parts);
const header=(name,...parts)=>box(name,word(0),...parts);

// Single silent AVC track, one contiguous chunk. The encoder is configured
// for decode order = presentation order. No source metadata enters the MP4.
export function mp4(config,samples){
 if(!config||samples.length!==frames||!samples[0].key)throw Error('Incomplete AVC stream');
 const ftyp=box('ftyp',text('isom'),word(512),text('isomiso2avc1mp41'));
 const matrix=words(65536,0,0,0,65536,0,0,0,1073741824);
 const clock=words(0,0,90000,seconds*90000);
 const mvhd=header('mvhd',clock,words(65536,0x01000000,0,0),matrix,new Uint8Array(24),word(2));
 const tkhd=box('tkhd',words(7,0,0,1,0,seconds*90000,0,0,0,0),matrix,words(width*65536,height*65536));
 const mdhd=header('mdhd',clock,short(0x55c4),short(0));
 const hdlr=header('hdlr',word(0),text('vide'),new Uint8Array(12),text('Video\0'));
 const avc=box('avc1',new Uint8Array(6),short(1),new Uint8Array(16),short(width),short(height),
   words(0x00480000,0x00480000,0),short(1),new Uint8Array(32),short(24),short(0xffff),box('avcC',config));
 const dref=header('dref',word(1),box('url ',word(1)));
 const keys=samples.flatMap((s,i)=>s.key?[i+1]:[]);
 const sizes=samples.map(s=>s.data.byteLength);
 function movie(offset){
   const tables=box('stbl',header('stsd',word(1),avc),header('stts',words(1,frames,90000/fps)),
     header('stss',words(keys.length,...keys)),header('stsc',words(1,1,frames,1)),
     header('stsz',words(0,frames,...sizes)),header('stco',words(1,offset)));
   const minf=box('minf',box('vmhd',words(1,0,0)),box('dinf',dref),tables);
   return box('moov',mvhd,box('trak',tkhd,box('mdia',mdhd,hdlr,minf)));
 }
 const moov=movie(ftyp.length+movie(0).length+8);
 return new Blob([ftyp,moov,word(8+sizes.reduce((a,b)=>a+b,0)),text('mdat'),...samples.map(s=>s.data)],{type:'video/mp4'});
}
async function encode(canvas,paint,signal,progress){
 const opts={codec:'avc1.420028',width,height,framerate:fps,bitrate:6800000,latencyMode:'realtime',avc:{format:'avc'}};
 if(!(await VideoEncoder.isConfigSupported(opts)).supported)throw Error('AVC unavailable');
 const samples=[];let config,failure;
 const encoder=new VideoEncoder({error:e=>{failure=e},output:(chunk,meta)=>{
   const description=meta?.decoderConfig?.description;
   if(description)config=new Uint8Array(description);
   const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);
   if(chunk.timestamp!==Math.round(samples.length*1e6/fps))failure=Error('Unexpected frame order');
   samples.push({key:chunk.type==='key',data});
 }});
 try{
   encoder.configure(opts);
   for(let i=0;i<frames;i++){
     signal.throwIfAborted();
     if(failure)throw failure;
     paint(canvas,i/fps);
     const frame=new VideoFrame(canvas,{timestamp:Math.round(i*1e6/fps),duration:Math.round(1e6/fps)});
     try{encoder.encode(frame,{keyFrame:i%60===0})}finally{frame.close()}
     if(i%9===0||encoder.encodeQueueSize>6){
       progress((i+1)/frames);
       do{await new Promise(r=>setTimeout(r,5));signal.throwIfAborted()}while(!failure&&encoder.encodeQueueSize>6);
     }
   }
   await encoder.flush();
   if(failure)throw failure;
   return mp4(config,samples);
 }finally{if(encoder.state!=='closed')encoder.close()}
}

// Safari and browsers without WebCodecs can still save a native recording.
function record(canvas,paint,signal,progress){
 return new Promise((resolve,reject)=>{
   const type=['video/mp4;codecs=avc1.42E028','video/mp4','video/webm;codecs=vp9','video/webm']
     .find(t=>globalThis.MediaRecorder?.isTypeSupported(t));
   if(!type||!canvas.captureStream)return reject(Error('Video export requires a browser with video recording support.'));
   paint(canvas,0);
   const stream=canvas.captureStream(fps),chunks=[];
   let rec,request,started;
   function release(){
     cancelAnimationFrame(request);
     document.removeEventListener('visibilitychange',visibility);signal.removeEventListener('abort',abort);
     stream.getTracks().forEach(t=>t.stop());
   }
   function abort(){
     if(rec){rec.onstop=null;rec.onerror=null;if(rec.state==='recording')rec.stop()}
     release();reject(Error('Recording stopped. Keep the tab visible and try again.'));
   }
   function visibility(){if(document.hidden)abort()}
   function tick(){
     try{
       const t=(performance.now()-started)/1000;
       if(t>=seconds){rec.stop();return}
       paint(canvas,t);progress(t/seconds);request=requestAnimationFrame(tick);
     }catch{abort()}
   }
   try{
     rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:6800000});
     rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
     rec.onerror=abort;
     rec.onstop=()=>{release();if(chunks.length)resolve(new Blob(chunks,{type:type.split(';')[0]}));else reject(Error('No video produced.'))};
     signal.addEventListener('abort',abort,{once:true});
     document.addEventListener('visibilitychange',visibility);
     started=performance.now();rec.start();tick();
   }catch{abort()}
 });
}
export async function renderVideo(paint,signal,progress){
 const canvas=Object.assign(document.createElement('canvas'),{width,height});
 if(globalThis.VideoEncoder&&globalThis.VideoFrame){
   try{return await encode(canvas,paint,signal,progress)}catch{signal.throwIfAborted()}
 }
 signal.throwIfAborted();
 return record(canvas,paint,signal,progress);
}
