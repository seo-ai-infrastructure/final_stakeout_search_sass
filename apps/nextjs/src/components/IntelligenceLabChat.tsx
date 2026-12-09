'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Hash,MessageSquare,ShieldCheck,Send,Flag,RefreshCw,FlaskConical,EyeOff,Eye,Trash2,Archive} from 'lucide-react';
import {LAB_ROOMS,type LabRoom,type LabChatView} from '@/lib/intelligenceLabRules';
const time=(d:string)=>new Date(d).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York',timeZoneName:'short'});
const initial=(s:string)=>s.trim().slice(0,1).toUpperCase()||'L';
export function IntelligenceLabChat(){
 const [room,setRoom]=useState<LabRoom>('general'),[view,setView]=useState<LabChatView|null>(null),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[last,setLast]=useState<number|null>(null);
 const seq=useRef(0),active=useRef(room),sending=useRef(false),feed=useRef<HTMLDivElement>(null),stick=useRef(true);
 const current=LAB_ROOMS.find(r=>r.id===room)!;
 async function load(target:LabRoom,signal?:AbortSignal){
  if(sending.current)return;
  const request=++seq.current;
  try{const r=await fetch('/api/intelligence-lab/chat?room='+target,{cache:'no-store',signal});
   if(request!==seq.current||active.current!==target)return;
   if(!r.ok){if(r.status===401||r.status===403)setView(null);throw Error(r.status===403?'Lab membership is required.':'Chat could not refresh.');}
   const data=await r.json() as LabChatView;
   if(request!==seq.current||active.current!==target||data.room!==target)return;
   setView(data);setLast(Date.now());setError('');
  }catch(e){if(!signal?.aborted&&request===seq.current&&active.current===target)setError(e instanceof Error?e.message:'Chat connection interrupted.');}
 }
 useEffect(()=>{
  active.current=room;stick.current=true;setView(null);setLast(null);setNotice('');setError('');const controller=new AbortController();
  void load(room,controller.signal);
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void load(room,controller.signal);},8000);
  return()=>{controller.abort();window.clearInterval(timer);seq.current++;};
 },[room]);
 useEffect(()=>{if(stick.current&&feed.current)feed.current.scrollTop=feed.current.scrollHeight;},[view]);
 async function act(action:string,id?:string){
  if(sending.current)return;const body=draft.trim();
  if(action==='send'&&!body)return;
  sending.current=true;setBusy(true);setError('');setNotice('');seq.current++;
  const target=room;
  try{const r=await fetch('/api/intelligence-lab/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({room:target,action,id,body:action==='send'?body:undefined,confirm:action==='delete'?true:undefined})});
   const result=await r.json();
   if(!r.ok){if(r.status===401||r.status===403)setView(null);throw Error(result.error||'Could not save message.');}
   if(active.current!==target)return;
   if(action==='send'){setDraft('');stick.current=true;}else if(action==='report')setNotice('Reported to the Lab moderators.');
   setView(result);setLast(Date.now());
  }catch(e){if(active.current===target)setError(e instanceof Error?e.message:'Could not save message.');}
  finally{sending.current=false;setBusy(false);}
 }
 function changeRoom(r:LabRoom){if(busy||r===room)return;active.current=r;seq.current++;setView(null);setDraft('');setRoom(r);}
 function submit(e:FormEvent){e.preventDefault();void act('send');}
 return <section className="il-chat-shell" aria-label="Intelligence Lab chat">
  <div className="il-chat-hero"><div><div className="il-eyebrow"><MessageSquare size={15}/> PRIVATE COMMUNITY</div><h2>Lab chat rooms</h2><p>Research together in moderated, member-only group conversations.</p></div><svg viewBox="0 0 180 80" aria-hidden="true"><g stroke="#34445c" fill="none"><path d="M10 40H55L85 15H145L170 40 145 65H85L55 40"/><path d="M85 15V65M145 15V65M55 40H170"/></g><g fill="#101622" stroke="#a855f7" strokeWidth="2"><circle cx="55" cy="40" r="5"/><circle cx="85" cy="15" r="5"/><circle cx="85" cy="65" r="5"/><circle cx="145" cy="15" r="5"/><circle cx="145" cy="65" r="5"/></g><circle cx="170" cy="40" r="6" fill="#DE2529"/></svg></div>
  <div className="il-chat-layout"><aside className="il-chat-rooms" aria-label="Rooms"><span className="il-eyebrow">CHANNELS</span>{LAB_ROOMS.map(r=><button key={r.id} type="button" disabled={busy} aria-pressed={r.id===room} onClick={()=>changeRoom(r.id)}><Hash size={16}/><span>{r.name}</span></button>)}<div className="il-chat-guidelines"><ShieldCheck size={17}/><strong>Community guidelines</strong><p>Keep discussions professional. Do not post personal contact information, client secrets or private meeting links. Report inappropriate messages to the Lab team.</p></div></aside>
  <div className="il-chat-main"><header className="il-chat-head"><div><h3><Hash size={18}/>{current.name}</h3><p>{current.description}</p></div><button type="button" className="il-button" disabled={busy} onClick={()=>void load(room)}><RefreshCw size={13}/> Refresh</button></header>
  <div className="il-chat-sync" role="status">{last?'Automatically refreshes every 8 seconds while open':'Loading member messages…'}{view?.more?' · Showing latest 100 messages':''}</div>
  <div ref={feed} className="il-chat-feed" role="log" aria-label={current.name+' messages'} aria-live="polite" onScroll={e=>{const el=e.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
   {!view?.messages.length?<div className="il-chat-empty"><MessageSquare size={32}/><strong>{view?'No messages yet':'Loading conversation'}</strong><p>{view?'Start with a research question or a useful observation.':'Checking membership and room history.'}</p></div>:view.messages.map(m=><article key={m.id} className={'il-chat-message'+(m.mine?' il-chat-mine':'')+(m.hidden?' il-chat-hidden':'')}><span className="il-chat-avatar" aria-hidden="true">{initial(m.author)}</span><div><div className="il-chat-meta"><strong>{m.mine?'You':m.author}</strong><time dateTime={m.createdAt}>{time(m.createdAt)}</time>{m.hidden&&<span>Hidden</span>}</div><p>{m.body}</p><div className="il-chat-actions">{!m.hidden&&<button type="button" disabled={busy} onClick={()=>void act('report',m.id)} aria-label="Report message"><Flag size={12}/> Report</button>}{view.admin&&<button type="button" disabled={busy} onClick={()=>void act(m.hidden?'restore':'hide',m.id)}>{m.hidden?<Eye size={12}/>:<EyeOff size={12}/>} {m.hidden?'Restore':'Hide'}</button>}{view.admin&&<button type="button" disabled={busy} onClick={()=>void act('archive',m.id)}><Archive size={12}/> Archive</button>}{view.admin&&<button type="button" className="il-chat-delete" disabled={busy} onClick={()=>{if(window.confirm('Permanently delete this message? This cannot be undone.'))void act('delete',m.id);}}><Trash2 size={12}/> Delete</button>}</div></div></article>)}
  </div>
  {error&&<p className="il-alert" role="alert">{error}</p>}{notice&&<p className="il-note" role="status">{notice}</p>}
  <form className="il-chat-compose" onSubmit={submit}><label htmlFor="il-chat-draft">Message #{current.id}</label><textarea id="il-chat-draft" value={draft} onChange={e=>setDraft(e.target.value)} maxLength={1800} rows={3} placeholder="Share an observation or ask a question…" required/><div><small>{draft.length}/1800 · Group conversation</small><button className="il-primary" type="submit" disabled={busy||!view||!draft.trim()}><Send size={14}/> {busy?'Sending…':'Send message'}</button></div></form>
  </div></div>
 </section>;
}
