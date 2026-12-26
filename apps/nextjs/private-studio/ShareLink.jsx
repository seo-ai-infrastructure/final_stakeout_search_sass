import React,{useEffect,useRef,useState} from 'react';
import {X,Link2,Copy,Check} from 'lucide-react';
import {input} from './input';

/** The owner's client link: made, copied, switched between reports and turned off from inside the report. */
export default function ShareLink({close}){
 const modal=useRef(),[link,setLink]=useState(''),[view,setView]=useState(null),[busy,wait]=useState(false),[error,err]=useState(''),[note,say]=useState('');
 useEffect(()=>{const el=modal.current;el.showModal();return()=>el.close()},[]);
 async function post(body){
  wait(true);err('');say('');
  try{
   const r=await fetch('/api/scans/'+encodeURIComponent(input.classicId),{method:'POST',body:JSON.stringify(body)});
   const v=await r.json();
   if(!r.ok)throw Error(v.error||'That did not work. Please try again.');
   return v;
  }catch(e){err(e.message||'That did not work. Please try again.');return null}
  finally{wait(false)}
 }
 async function create(){
  const v=await post({action:'share'});
  if(v){setLink(v.url||location.origin+v.path);setView(v.shareView||null)}
 }
 async function choose(next){const v=await post({action:'share_view',view:next});if(v)setView(v.shareView)}
 async function revoke(){const v=await post({action:'revoke'});if(v){setLink('');say('The link is off. Anyone who opens it will see that the report is unavailable.')}}
 async function copy(){
  try{await navigator.clipboard.writeText(link);say('Link copied.')}
  catch{err('Copying is blocked in this browser. Select the link and copy it.')}
 }
 return <dialog className="rep-share branding rep-link" ref={modal} aria-label="Share with a client" onClick={e=>{if(e.target===modal.current)close()}} onCancel={e=>{e.preventDefault();close()}}>
 <div className="rep-share-body"><button className="rep-x" aria-label="Close" onClick={close}><X size={18}/></button><div>
 <div className="rep-kicker"><Link2 size={15}/>Client link</div><h2>Share with a client</h2>
 <p>Anyone with the link can open this scan’s report without signing in. They won’t see your account or scans you haven’t shared.</p>
 {link?<>
  <label>Link<input readOnly value={link} onFocus={e=>e.target.select()}/></label>
  {view&&<fieldset disabled={busy}><legend>This link opens</legend>
   <label><input type="radio" name="view" checked={view==='v2'} onChange={()=>choose('v2')}/>Reporting 2.0</label>
   <label><input type="radio" name="view" checked={view==='classic'} onChange={()=>choose('classic')}/>Classic report</label>
  </fieldset>}
  {!view&&<p>This link opens the classic report.</p>}
  <button className="rep-open" disabled={busy} onClick={copy}><Copy size={16}/>Copy link</button>
  <button className="rep-ghost" disabled={busy} onClick={revoke}>Turn off link</button>
 </>:<button className="rep-open" disabled={busy} onClick={create}><Link2 size={16}/>{busy?'Working…':input.linked?'Show client link':'Create client link'}</button>}
 {error&&<p role="alert">{error}</p>}{note&&<p role="status"><Check size={14}/> {note}</p>}
 </div></div></dialog>
}
