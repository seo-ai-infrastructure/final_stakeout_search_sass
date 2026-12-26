import MapReel from './MapReel';
import React,{useRef,useEffect,useState} from 'react';
import {X,Check,Palette,Lock} from 'lucide-react';
import {input} from './input';
import {accountBrand,startingBrand} from './brand.mjs';
const storageKey='stakeout.print.v1';
export function readBrand(){let saved=null;try{saved=JSON.parse(localStorage.getItem(storageKey))}catch{}return startingBrand(input,saved)}
export function Share({type,close,brand,save,viewHistory}){
 const defaults=accountBrand(input),locked=type==='brand'&&!input.whiteLabel;
 const modal=useRef(),[working,edit]=useState(brand),[error,err]=useState(''),[busy,wait]=useState(false);
 useEffect(()=>{const el=modal.current;el.showModal();return()=>el.close()},[]);
 function commit(){const next={...working,name:working.name.trim()||defaults.name};// Nothing of its own is kept when it matches the account's brand, so a later change there shows here.
  const same=['name','logo','color'].every(k=>next[k]===defaults[k]);
  try{if(same)localStorage.removeItem(storageKey);else localStorage.setItem(storageKey,JSON.stringify(next))}catch{err('Browser storage is unavailable. Try a smaller logo or allow local storage.');return}save(next);close()}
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
 return <dialog className={'rep-share '+(type==='film'?'film':'branding')} ref={modal} aria-label={type==='film'?'Reel Maker':'Presentation branding'} onClick={e=>{if(e.target===modal.current)close()}} onCancel={e=>{e.preventDefault();close()}}>
 <div className="rep-share-body"><button className="rep-x" aria-label="Close" onClick={close}><X size={18}/></button>
 {type==='film'?<MapReel brand={brand} viewHistory={viewHistory}/>:locked?<div>
 <div className="rep-kicker"><Lock size={15}/>White label</div><h2>Put your brand on this report</h2>
 <p>Your logo, name and color on client links, slides, images and reels come with the Agency plan and up.</p>
 <a className="rep-open" href="/profiles?tab=plan#plans">See plans</a>
 </div>:<div>
 <div className="rep-kicker"><Palette size={15}/>Branding</div><h2>Make the report yours</h2><p>These changes apply to slides, images and reels you export in this browser. Client links use the brand saved on your <a href="/profiles?tab=plan">Plan and billing page</a>.</p>
 <div className="rep-proof-logo" style={{borderBottomColor:working.color}}>{working.logo&&<img src={working.logo} alt="Agency logo"/>}{working.name}</div>
 <label>Agency name<input value={working.name} maxLength={44} onChange={e=>edit({...working,name:e.target.value})}/></label>
 <label>Accent color<input type="color" value={working.color} onChange={e=>edit({...working,color:e.target.value})}/></label>
 <label>Logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>upload(e.target.files[0])}/></label>
 {working.logo&&<button onClick={()=>edit({...working,logo:''})}>Remove logo</button>}{error&&<p role="alert">{error}</p>}
 <button className="rep-open" disabled={busy} onClick={commit}><Check size={16}/>Save branding</button><button className="rep-ghost" disabled={busy} onClick={()=>edit(defaults)}>{input.brand?'Use account branding':'Reset to Stakeout'}</button>
 </div>}</div></dialog>
}
