'use client';
import { useEffect, useState, useRef } from 'react';
import {gaEvent,gaPurchase,once} from '@/lib/ga';
import Landing from './Landing';
import Configure,{blank,type Draft} from './Configure';
import Receipt from './Receipt';
import Audit from './Audit';
import {cache,keyOk,stripeId,request,message,type Search,type State,type Account} from './contracts';
import './landing.css';
import './flow.css';

type Props={token?:string;paid?:string;cancelled?:boolean};
type Page='home'|'loading'|'entry'|'checking'|'issue'|'result'|'plan'|'paid';
type Ticket={token:string;payment:string};
const steps=['Search','Checkout','Capture','Results','Proof Audit'];
const note='Stay at the same spot. Turn off Wi-Fi and use a fresh private tab on cellular. Search the exact phrase and compare the businesses, ads and AI answer.';
const root='/pocket-test';
const auditPath=root+'/audit';

export default function Experience({token='',paid='',cancelled=false}:Props){
  const [page,go]=useState<Page>(token||cancelled?'loading':'home');
  const [draft,edit]=useState<Draft>({setup:blank()});
  const [review,reviewing]=useState(false);
  const [ticket,open]=useState<Ticket|null>(null);
  const [order,orderId]=useState('');
  const [state,update]=useState<State|null>(null);
  const [problem,issue]=useState('');
  const [retry,repeat]=useState(0);
  const [wait,seconds]=useState(0);
  const [copied,copy]=useState(false);
  const [canceled,mark]=useState(false);
  const booted=useRef(false);
  const confirming=useRef<Promise<State>|null>(null);
  const [resume,canResume]=useState(false);

  useEffect(()=>{
    if(booted.current)return;
    booted.current=true;
    const fail=(text:string)=>{issue(text);go('issue')};
    if(token==='audit'){
      const grid=cache<Draft>('grid');
      if(grid?.setup)edit(grid);
      if(paid==='cancelled'){
        cache('activeAudit',null);mark(true);
        history.replaceState(history.state,'',auditPath);
        if(!grid?.setup){fail('Checkout canceled. No payment was taken.');return}
        reviewing(true);go('plan');return;
      }
      if(paid&&!stripeId(paid)){fail('This checkout link is incomplete. Check your receipt before paying again.');return}
      if(paid&&cache('activeAudit',paid)){
        // Restart on a clean URL so payment identifiers never reach page tags.
        window.location.replace(auditPath);return;
      }
      const sid=paid||cache<string>('activeAudit');
      if(sid&&stripeId(sid)){orderId(sid);go('paid');return}
      reviewing(!!grid?.review);go('plan');return;
    }
    if(token){
      if(token==='receipt'){
        const saved=cache<Ticket>('receipt');
        if(!saved||!keyOk(saved.token)){fail('Open your original result link from the Pocket Test email on this device.');return}
        open(saved);go('checking');return;
      }
      if(!keyOk(token)){fail('This result link is incomplete. Open the link from your email.');return}
      const next={token,payment:stripeId(paid)?paid:''};
      if(next.payment&&cache('receipt',next)){
        window.location.replace(root+'/receipt');return;
      }
      // The original emailed link also works without storage or a login.
      open(next);go('checking');return;
    }
    if(cancelled){
      const entry=cache<Search>('entry');if(entry)edit({setup:entry});
      mark(true);history.replaceState(history.state,'',root);go('entry');return;
    }
    canResume(!!cache('activeAudit'));
    if(location.hash==='#start'||location.hash==='#audit')start(location.hash==='#audit');
  },[token,paid,cancelled]);
  useEffect(()=>{
    if(page!=='checking'||!ticket)return;
    let active=true, timer=0;
    const startTime=Date.now();
    seconds(0);
    const interval=window.setInterval(()=>seconds(Math.floor((Date.now()-startTime)/1000)),1000);
    const endpoint='/api/pocket/'+ticket.token;
    const failed=(msg:string)=>{issue(msg);go('issue')};
    async function poll(){
      try{
        if(!ticket||!active)return;
        if(ticket.payment){
          confirming.current??=request<State>(endpoint,{sessionId:ticket.payment});
          try{await confirming.current}catch(e){confirming.current=null;throw e}
          if(!active)return;
          // Recheck the session cookie. The purchaser and the signed-in browser may differ.
          cache('receipt',{token:ticket.token,payment:''});cache('entry',null);
        }
        const s=await request<State>(endpoint);
        if(!active)return;
        update(s);issue('');
        if(s.stage==='refunded'){failed(s.refundWhy==='closed'?'The account was closed and we refunded your dollar.':'The phone couldn’t finish this search. We refunded your dollar to your original payment method.');return}
        if(s.paidAt)once('pocket_paid_'+s.ref,()=>gaPurchase({id:'pocket_'+s.ref,cents:100,item:'pocket',category:'tripwire',email:s.email}));
        if(s.stage==='done'&&s.result?.video){
          once('pocket_done_'+s.ref,()=>gaEvent('pocket_test_completed',{value:1,currency:'USD'}));
          const complete={...s,upgrade:{...s.upgrade,eligible:null as boolean|null}};
          update(complete);go('result');return;
        }
        if(Date.now()-startTime>600000){failed('This recording is taking longer than expected. Check again here or use the link in your email.');return}
      }catch(e){
        if(!active)return;
        if(Date.now()-startTime>600000||!state&&!confirming.current){failed(message(e));return}
        issue('Reconnecting to the same order…');
      }
      if(active)timer=window.setTimeout(poll,5000);
    }
    void poll();
    return ()=>{active=false;clearInterval(interval);clearTimeout(timer)};
  },[page,ticket,retry]);
  useEffect(()=>{
    if(page!=='result'||!state?.upgrade.signedIn)return;
    let live=true;
    void request<Account>('/api/pocket/audit').then(a=>{
      if(!live||!a.signedIn)return;
      update(prev=>prev&&a.email?.toLowerCase()===prev.email.toLowerCase()?{...prev,upgrade:{...prev.upgrade,eligible:a.eligible??null}}:prev);
    }).catch(()=>{ /* Checkout always verifies the offer again. */ });
    return ()=>{live=false};
  },[page,state?.upgrade.signedIn]);
  useEffect(()=>{if(page!=='home')window.scrollTo(0,0)},[page]);
  function start(pack:boolean){
    mark(false);edit({setup:blank()});reviewing(false);
    if(pack){cache('activeAudit',null);cache('grid',null)}
    go(pack?'plan':'entry');
  }
  function plan(clear:boolean){
    if(!state||!ticket)return;
    document.querySelector<HTMLVideoElement>('.ptrDevice video')?.pause();
    const original={keyword:state.keyword,business:state.business||'',email:state.email,placeLabel:state.place||'Selected pin',lat:state.lat,lng:state.lng,spacing:1};
    cache('activeAudit',null);mark(false);reviewing(false);
    edit({setup:clear?blank(state.email):original,original,token:ticket.token});go('plan');
  }
  function back(){
    mark(false);reviewing(false);
    if(page==='plan'&&state?.result){go('result');window.setTimeout(()=>document.querySelector('.ptrNext')?.scrollIntoView(),80);return}
    if(page==='plan'&&draft.token&&keyOk(draft.token)){window.location.assign(root+'/'+draft.token);return}
    if(token){window.location.assign(root);return}
    go('home');
  }
  function check(){issue('');repeat(n=>n+1);go('checking')}
  if(page==='home')return <div className="pocketApp">{resume&&<div className="ptResume"><a href={auditPath}>Return to your Proof Audit →</a></div>}<Landing open={start}/></div>;
  const step=page==='entry'?review?1:0:page==='plan'||page==='paid'?4:page==='result'?3:2;
  const stage=!state?.paidAt?0:state.stage==='done'?3:state.stage==='searching'?2:1;
  return <div className="pocketApp">
    <header><nav className="wrap" aria-label="Pocket Test"><a href={root}><img src="/brand/stakeout-header-3d.svg" width="156" alt="Stakeout Search"/></a>
      <div className="ptSteps">{steps.map((s,i)=><span className={i===step?'active':i<step?'past':''} key={s}>{i+1} {s}</span>)}</div>
      <small className="ptMobile">{step+1} / 5 · {steps[step]}</small></nav></header>
    <main className="wrap ptFlow">
      {page==='loading'&&<p className="ptNote" role="status">Opening your Pocket Test…</p>}
      {(page==='entry'||page==='plan')&&<Configure initial={draft} pack={page==='plan'} back={back} cancelled={canceled} onReview={reviewing}/>}
      {page==='checking'&&<><div className="ptIntro"><span className="label">Pocket Test {state?.ref}</span><h1>Checking your <span className="hl">search.</span></h1>
       <p>Keep this tab open for your recording. We’ll also send the result link by email.</p></div>
       <div className="ptSplit"><section className="ptPane">
       <div className="ptLine">Status <b>{Math.floor(wait/60)}:{String(wait%60).padStart(2,'0')}</b></div>
       <ol className="ptProgress" aria-live="polite">{['Confirming payment','Waiting for a phone','Recording Google Search','Checking video playback'].map((name,i)=><li key={name} className={i<stage?'done':i===stage?'now':''}><span>{i<stage?'✓':i+1}</span>{i===0&&stage?'Payment confirmed':name}</li>)}</ol>
       <small>{problem||'Usually ready in about five minutes. No need to order again.'}</small></section>
       <section className="ptPane"><h3>Get your phone ready</h3><p>{note}</p>
       {state&&<div className="ptPhrase"><strong>{state.keyword}</strong><button className="ptAlt" onClick={async()=>{try{await navigator.clipboard.writeText(state.keyword);copy(true)}catch{const range=document.createRange();range.selectNodeContents(document.querySelector('.ptPhrase strong')!);const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range)}}}>{copied?'Copied':'Copy'}</button></div>}
       <small>Results way off? Email an uncropped screenshot with the time and status bar visible to support@stakeoutsearch.com within 10 minutes of the scan for a refund.</small></section></div></>}
      {page==='issue'&&<section className="ptPane ptProblem"><span className="label">Pocket Test {state?.ref}</span><h1>{state?.stage==='refunded'?'Your dollar was refunded.':'Check your receipt.'}</h1>
        <p role="alert">{problem}</p>
        {ticket&&state?.stage!=='refunded'&&<button className="ptAlt" onClick={check}>Check again without paying</button>}
        <a className="ptUnder" href={'mailto:support@stakeoutsearch.com?subject='+encodeURIComponent('Pocket Test '+(state?.ref||''))}>Contact support</a><a className="ptUnder" href={root}>Back to Pocket Test</a></section>}
      {(page==='result'||page==='plan')&&state&&ticket&&<div hidden={page!=='result'}><Receipt s={state} token={ticket.token} retry={check} onAudit={plan}/></div>}
      {page==='paid'&&<Audit sessionId={order} setup={draft.setup.lat?draft.setup:null} onExit={()=>window.location.assign(root)}/>}
    </main>
  </div>;
}
