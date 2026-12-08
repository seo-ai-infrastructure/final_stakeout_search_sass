'use client';
import { useEffect, useState } from 'react';
import type { ConversationTurn, ConversationReceipt } from '@stakeout/core/conversationCapture';

type Scan = {id:string;keyword:string;status:string;createdAt:string};
type Progress = {session:string;turns:ConversationTurn[];artifacts:ConversationReceipt[];errors:{file:string;reason:string}[];recordingTerminal?:{reason:string;completed:number;failed:number}};
type Report=Scan&{targetBusiness:string;pins:{status:string;city:string;stateCode:string;lastError:string|null;insights?:{conversation?:{prompts?:string[];progress?:Progress}}}[]};
const api='/api/admin/conversations';
const states:Record<string,string>={NOT_OBSERVED:'Not observed',SUBMITTED:'Submitted',CANDIDATE_UNVERIFIED:'Captured · unverified',CAPTURE_NOT_CONFIRMED:'Incomplete',UNKNOWN:'Unknown'};
export default function ConversationCanary({initialId=''}:{initialId?:string}){
 const [prompts,setPrompts]=useState(['','','','']),[business,setBusiness]=useState(''),[lat,setLat]=useState(''),[lng,setLng]=useState('');
 const [ready,setReady]=useState(false),[scans,setScans]=useState<Scan[]>([]),[id,setId]=useState(initialId),[report,setReport]=useState<Report|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let alive=true;const tick=async()=>{try{const r=await fetch(api,{cache:'no-store'});const x=await r.json();if(r.ok&&alive){setReady(x.ready);setScans(x.scans);}}catch{if(alive)setReady(false)}};void tick();const timer=setInterval(tick,8000);return()=>{alive=false;clearInterval(timer)}},[]);
 useEffect(()=>{setReport(null);if(!id)return;let alive=true;const tick=async()=>{try{const r=await fetch(api+'/'+encodeURIComponent(id),{cache:'no-store'});const x=await r.json();if(alive&&r.ok)setReport(x);}catch{}};void tick();const timer=setInterval(tick,3000);return()=>{alive=false;clearInterval(timer)}},[id]);
 async function launch(){
  if(!ready||busy)return;setBusy(true);setError('');
  try{const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({prompts:prompts.map(x=>x.trim()),targetBusiness:business,centerLat:Number(lat),centerLng:Number(lng)})});const x=await r.json();if(!r.ok)throw Error(x.error||'Canary not started');setId(x.scanId);}catch(e){setError(e instanceof Error?e.message:'Launch failed')}finally{setBusy(false)}
 }
 const p=report?.pins[0],progress=p?.insights?.conversation?.progress;
 const field='w-full rounded-lg border border-[#384352] bg-[#141b25] p-3 text-sm text-white';
 const receiptUrl=(a:ConversationReceipt)=>api+'/'+encodeURIComponent(id)+'/artifact?name='+encodeURIComponent(a.name);
 return <div className="min-h-screen bg-[#0b1018] p-5 text-[#e9edf3] md:p-10"><div className="mx-auto max-w-7xl space-y-8">
 <header><div className="text-xs font-semibold uppercase tracking-widest text-[#DE2529]">STAKEOUT / TELEMETRY</div><h1 className="mt-2 text-3xl font-semibold">AI Conversion Intelligence</h1><p className="mt-2 text-sm text-slate-400">Admin canary · one location, four turns · evidence begins at T1 submission.</p><div className="mt-3 text-sm">{ready?'Worker configuration ready':'Worker or mobile data not ready'} · Live capture not yet certified</div></header>
 <div className="grid gap-5 lg:grid-cols-[360px_1fr]"><section className="space-y-4 rounded-xl border border-[#263342] bg-[#101720] p-5"><h2 className="font-semibold">Launch a canary</h2><form className="space-y-3" onSubmit={e=>{e.preventDefault();void launch()}}>
 <label className="block text-xs text-slate-400">Tracked business<input className={field} required maxLength={200} value={business} onChange={e=>setBusiness(e.target.value)}/></label>
 {prompts.map((v,i)=><label key={i} className="block text-xs text-slate-400">T{i+1} prompt<input className={field} required maxLength={200} value={v} onChange={e=>setPrompts(a=>a.map((x,j)=>i===j?e.target.value:x))}/></label>)}
 <div className="grid grid-cols-2 gap-2"><label className="text-xs text-slate-400">Latitude<input className={field} required type="number" step="any" value={lat} onChange={e=>setLat(e.target.value)}/></label><label className="text-xs text-slate-400">Longitude<input className={field} required type="number" step="any" value={lng} onChange={e=>setLng(e.target.value)}/></label></div>
 <button disabled={!ready||busy} className="w-full rounded-lg bg-[#DE2529] p-3 font-semibold disabled:opacity-40">{busy?'Submitting…':'Start one free test point'}</button>
 {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}</form>
 <label className="block text-xs text-slate-400">Previous canaries<select className={field} value={id} onChange={e=>setId(e.target.value)}><option value="">Select a run</option>{id&&!scans.some(s=>s.id===id)&&<option value={id}>Current run</option>}{scans.map(s=><option key={s.id} value={s.id}>{s.keyword} · {s.status}</option>)}</select></label></section>
 <section className="space-y-4"><div className="rounded-xl border border-[#263342] bg-[#101720] p-5"><h2 className="font-semibold">Conversation lifecycle</h2><p className="mt-2 text-sm text-slate-400">{report?report.targetBusiness+' · '+report.status+(p?' · '+p.city+', '+p.stateCode:''):'Select a canary to inspect its receipts.'}</p><div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({length:4},(_,i)=>{const t=progress?.turns[i];return <div key={i} className="rounded-lg border border-[#263342] bg-[#141b25] p-3"><div className="text-xs font-semibold text-slate-400">T{i+1}</div><div className="mt-2 text-sm font-medium">{t?.prompt??p?.insights?.conversation?.prompts?.[i]??'—'}</div><div className="mt-3 text-xs text-[#e4b268]">{states[t?.state??'NOT_OBSERVED']??'Unknown'}</div><div className="mt-1 text-xs text-slate-400">{t?.submittedAt??'No submit checkpoint'}</div></div>})}</div><p className="mt-4 text-xs text-slate-400">Raw clipboard candidates do not establish recommendations, rank, AI citations or conversions. All derived metrics remain unknown until separately verified.</p>{p?.lastError&&<p className="mt-3 text-sm text-red-300">{p.lastError}</p>}</div>
 <div className="rounded-xl border border-[#263342] bg-[#101720] p-5"><h2 className="font-semibold">Evidence inspector</h2><p className="mt-2 text-sm text-slate-400">{progress?.artifacts.length??0} validated files · {progress?.session??'Awaiting evidence'}</p>
 {progress?.recordingTerminal&&<p className="mt-2 text-xs text-slate-400">Recorder: {progress.recordingTerminal.reason} · {progress.recordingTerminal.completed} segments · {progress.recordingTerminal.failed} failed</p>}
 <div className="mt-4 space-y-4">{progress?.artifacts.filter(a=>a.contentType==='video/mp4').map(a=><video key={a.name} controls preload="none" className="max-h-[480px] w-full rounded-lg bg-black" src={receiptUrl(a)}/>)}
 {progress?.artifacts.map(a=><div key={a.name} className="flex items-center justify-between gap-3 border-b border-[#263342] py-2 text-xs"><a className="break-all text-slate-200 underline" href={receiptUrl(a)} target="_blank" rel="noreferrer">{a.name}</a><span className="text-slate-400">{Math.round(a.bytes/1024)} KB</span></div>)}</div>
 {progress?.errors.map((e,i)=><p key={i} className="mt-2 text-xs text-red-300">{e.file}: {e.reason}</p>)}</div></section></div>
 </div></div>
}
