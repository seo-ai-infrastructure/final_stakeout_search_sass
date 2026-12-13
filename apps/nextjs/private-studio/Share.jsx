import MapReel from './MapReel';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React,{useRef,useEffect,useState} from 'react';
import {X,Check,Palette,Download,Copy,Video,Presentation,ArrowRight,Clapperboard,ScanSearch} from 'lucide-react';
import {s,total,all,count,pct,business,place,either,filters,date} from './data';
export const defaults={name:'Stakeout Search',logo:'',color:'#de2529'};
const storageKey='stakeout.print.v1';
export function readBrand(){try{return JSON.parse(localStorage.getItem(storageKey))||defaults}catch{return defaults}}
export function Share({type,close,brand,save,show}){
 const modal=useRef(),[working,edit]=useState(brand),[error,err]=useState(''),[busy,wait]=useState(false),[copied,copy]=useState(false),[manual,display]=useState(false);
 const caption='How much does a green grid tell you? In '+place+', '+business+' was in the local top three or the AI Overview at '+count(either)+' of '+total+' locations. Its phone number was visible before scrolling at just '+count(filters[31].fn)+'. Same keyword, same locations, two very different views of visibility.\n\n“'+s.keyword+'” · Mobile Chrome · '+date()+'\nMeasured from phone screens. Calls weren’t tracked.';
 useEffect(()=>{const el=modal.current;el.showModal();return()=>el.close()},[]);
 function commit(){const next={...working,name:working.name.trim()||defaults.name};try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{err('Browser storage is unavailable. Try a smaller logo or allow local storage.');return}save(next);close()}
 async function upload(file){
  if(!file)return;
  err('');if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>4000000){err('Choose a PNG, JPG or WebP logo up to 4 MB.');return}
  wait(true);
  try{
   const bitmap=await createImageBitmap(file),cv=document.createElement('canvas');
   const k=Math.min(1,800/bitmap.width,360/bitmap.height);
   cv.width=Math.max(1,Math.round(k*bitmap.width));cv.height=Math.max(1,Math.round(k*bitmap.height));
   cv.getContext('2d').drawImage(bitmap,0,0,cv.width,cv.height);bitmap.close();
   edit(b=>({...b,logo:cv.toDataURL()}))
  }catch{err('Please choose a readable PNG, JPG or WebP logo.')}finally{wait(false)}
 }
 return <dialog className={'rep-share '+(type==='film'?'film':'branding')} ref={modal} aria-label={type==='film'?'Highlight reel':'Presentation branding'} onClick={e=>{if(e.target===modal.current)close()}} onCancel={e=>{e.preventDefault();close()}}>
 <div className="rep-share-body"><button className="rep-x" aria-label="Close" onClick={close}><X size={18}/></button>
 {type==='film'&&!reviewed.profile?.reelDate?<MapReel brand={brand}/>:type==='film'?<>
 <video src="?asset=media/market-replay.mp4" controls playsInline muted preload="metadata" poster="?asset=media/market-replay.webp" aria-label="Market Replay highlight video"/>
 <div><div className="rep-kicker"><Clapperboard size={16}/>Highlight reel</div><h2>{pct(count(either))} reach.<br/>{pct(count(filters[31].fn))} showed the number up front.</h2><p>20 seconds · 1080 × 1350 · Silent MP4</p>
 <p>This video shows {business} and its phone number. The report stays private when you download the video.</p>
 <a href="?asset=media/market-replay.mp4" download="Stakeout-Chrome.mp4" className="rep-open"><Download size={16}/>Download reel</a>
 <button className="rep-ghost" onClick={async()=>{try{await navigator.clipboard.writeText(caption);copy(true)}catch{display(true)}}}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?'Caption copied':'Copy suggested caption'}</button>{manual&&<textarea aria-label="Suggested caption" readOnly autoFocus onFocus={e=>e.target.select()} value={caption}/>}
 </div></>:<div>
 <div className="rep-kicker"><Palette size={15}/>Branding</div><h2>Make the report yours</h2><p>Your logo, name and accent apply to the presentation and exported evidence images. Saved only in this browser.</p>
 <div className="rep-proof-logo" style={{borderBottomColor:working.color}}>{working.logo&&<img src={working.logo} alt="Agency logo"/>}{working.name}</div>
 <label>Agency name<input value={working.name} maxLength={44} onChange={e=>edit({...working,name:e.target.value})}/></label>
 <label>Accent color<input type="color" value={working.color} onChange={e=>edit({...working,color:e.target.value})}/></label>
 <label>Logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>upload(e.target.files[0])}/></label>
 {working.logo&&<button onClick={()=>edit({...working,logo:''})}>Remove logo</button>}{error&&<p role="alert">{error}</p>}
 <button className="rep-open" disabled={busy} onClick={commit}><Check size={16}/>Save branding</button><button className="rep-ghost" disabled={busy} onClick={()=>edit(defaults)}>Reset to Stakeout</button>
 </div>}</div></dialog>
}
