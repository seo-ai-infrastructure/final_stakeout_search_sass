'use client';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {goPay,gaEvent} from '@/lib/ga';
import {inUnitedStates} from '@/lib/pocketInput';
import PocketMap from './PocketMap';
import {cache,request,message,type Account,type Search} from './contracts';

export type Draft = {setup: Search; token?:string; original?:Search; review?:boolean};
export const blank = (email=''):Search=>({keyword:'',business:'',lat:0,lng:0,placeLabel:'',email,spacing:1});
const point=(s:Search)=>s.lat.toFixed(5)+', '+s.lng.toFixed(5);
const login='/login?next=%2Fpocket-test%2Faudit';
const support='support@stakeoutsearch.com';

type Location = {lat:number;lng:number;label:string};
type Hit = {geometry:{coordinates:[number,number]};properties:Record<string,string>};

export default function Configure({pack,initial,back,cancelled=false,onReview}:{
  pack:boolean;initial:Draft;back:()=>void;cancelled?:boolean;onReview:(yes:boolean)=>void;
}){
  const [s,set]=useState(initial.setup);
  const [review,reviewing]=useState(!!initial.review);
  const [q,query]=useState('');
  const [notice,note]=useState('');
  const [options,matches]=useState<Location[]>([]);
  const [busy,pending]=useState(false);
  const [err,error]=useState('');
  const [acct,account]=useState<Account|null>(null);
  const [reload,refresh]=useState(0);
  const [cancel,cancelledNotice]=useState(cancelled);
  const [saved,savedOk]=useState(true);
  const lock=useRef(false),revision=useRef(0);
  const located=inUnitedStates(s.lat,s.lng);
  useEffect(()=>()=>{revision.current++},[]);
  useEffect(()=>{
    let active=true;
    if(pack&&review){
      account(null);
      request<Account>('/api/pocket/audit').then(a=>{if(active)account(a)}).catch(()=>{if(active)error('Couldn’t check this account. Try again before paying.')});
    }
    return ()=>{active=false};
  },[pack,review,reload]);
  useEffect(()=>{
    const restore=(e:PageTransitionEvent)=>{if(e.persisted){lock.current=false;pending(false);refresh(x=>x+1)}};
    window.addEventListener('pageshow',restore);
    return ()=>window.removeEventListener('pageshow',restore);
  },[]);
  function position(lat:number,lng:number,label:string){
    revision.current++;matches([]);
    if(!inUnitedStates(lat,lng)){note('Choose a U.S. location. The previous pin is unchanged.');return}
    set(prev=>({...prev,lat:+lat.toFixed(6),lng:+lng.toFixed(6),placeLabel:label}));
    query('');note('');
  }
  async function find(){
    const term=q.trim(),rev=++revision.current;
    matches([]);
    if(!term)return note('Enter a U.S. address, ZIP or coordinates.');
    const coords=term.match(/^(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if(coords)return position(+coords[1],+coords[2],'Selected coordinates');
    note('Finding locations…');
    try{
      const raw=await fetch('https://photon.komoot.io/api/?q='+encodeURIComponent(term)+'&lang=en&limit=9',{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
      const results=(await raw.json()).features as Hit[];
      if(rev!==revision.current)return;
      const found=results.filter(f=>f.properties.countrycode?.toUpperCase()==='US').slice(0,5).map(f=>{
        const p=f.properties,[lng,lat]=f.geometry.coordinates;
        return {lat,lng,label:[[p.housenumber,p.street].filter(Boolean).join(' ')||p.name,p.city||p.county,p.state,p.postcode].filter(Boolean).join(', ')||term};
      });
      if(found.length===1){position(found[0].lat,found[0].lng,found[0].label);return}
      matches(found);note(found.length?'Choose the matching location.':'No U.S. match. Try a city and state, or coordinates.');
    }catch{if(rev===revision.current)note('Address search unavailable. Use your location or enter latitude, longitude.')}
  }
  function gps(){
    const rev=++revision.current;
    if(!navigator.geolocation)return note('Enter your address or coordinates instead.');
    note('Locating your phone…');
    navigator.geolocation.getCurrentPosition(p=>{
      if(rev===revision.current)position(p.coords.latitude,p.coords.longitude,'Current location');
    },()=>{if(rev===revision.current)note('Location unavailable. Try an address or coordinates.')},{timeout:12000,enableHighAccuracy:true,maximumAge:0});
  }
  function swap(value:Search){revision.current++;set(value);query('');note('');matches([])}
  function show(value:boolean){
    revision.current++;error('');note('');reviewing(value);onReview(value);cancelledNotice(false);
    window.scrollTo(0,0);
  }
  function next(e:FormEvent){
    e.preventDefault();
    const data={...s,keyword:s.keyword.trim(),business:s.business.trim(),email:s.email.trim().toLowerCase()};
    if(data.keyword.length<2)return note('Enter at least two characters for the search.');
    if((pack&&!data.business)||data.business.length===1)return note('Enter the business name as it appears on Google.');
    if(!pack&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))return note('Enter a valid receipt email.');
    if(q.trim())return note('Select Find to place your pin, or clear the address field.');
    if(!located)return note('Choose a U.S. location first.');
    set(data);
    if(pack)savedOk(!!cache<Draft>('grid',{...initial,setup:data,review:true}));
    show(true);gaEvent('pocket_review',{offer:pack?'proof_audit':'pocket'});
  }
  const mismatch=!!(initial.token&&acct?.email&&s.email.toLowerCase()!==acct.email.toLowerCase());
  const valid=!pack||!!(acct?.signedIn&&acct.email&&acct.eligible&&acct.ready&&!mismatch&&!acct.team);
  async function pay(){
    if(lock.current||!valid)return;
    lock.current=true;pending(true);error('');
    try{
      if(pack){
        cache('activeAudit',null);
        cache<Draft>('grid',{...initial,setup:{...s,email:acct!.email!},review:true});
      }else cache('entry',s);
      const r=pack?await request<{url:string}>('/api/billing/checkout',{item:'closer',pocketEmail:acct!.email,returnTo:'/pocket-test/audit'})
        :await request<{url:string}>('/api/pocket',s);
      if(new URL(r.url).origin!=='https://checkout.stripe.com')throw Error('Could not open the secure checkout. Please try again.');
      goPay(r.url,pack?'one_time':'tripwire');
    }catch(e){pending(false);lock.current=false;error(message(e))}
  }
  const setPin=(lat:number,lng:number)=>position(lat,lng,'Adjusted pin');
  const price=pack?'$19':'$1';
  const banner=cancel&&<p className="ptNote" role="status">Checkout canceled. No payment was taken. Review the details before continuing.</p>;
  const intro=<div className="ptIntro"><button disabled={busy} className="ptUnder" onClick={()=>review?show(false):back()}>← {review?'Edit search':initial.original?'Back to result':'Back to Pocket Test'}</button>
    <h1>{review?(pack?<>Live 5G <span className="hl">Proof Audit.</span></>:<>One search. <span className="hl">One dollar.</span></>):(pack?<>Plan your <span className="hl">two searches.</span></>:<>What should our <span className="hl">phone search?</span></>)}</h1>
    <p>{review?'Review your details. You’ll confirm the payment on Stripe.':pack?'One keyword. The same 25 locations, checked at two different times.':'Start with the words a customer would use. Place the pin where you’ll compare the two phones.'}</p>{banner}
  </div>;
  if(!review)return <>{intro}<form className="ptSplit ptForm" onSubmit={next}>
    <section className="ptPane">
      {pack&&initial.original&&<div className="ptActions"><button type="button" className="ptAlt" onClick={()=>swap(initial.original!)}>Use this search</button><button type="button" className="ptUnder" onClick={()=>swap(blank(s.email))}>Choose a client’s market</button></div>}
      <label>Search phrase<input name="keyword" value={s.keyword} placeholder="emergency plumber near me" minLength={2} maxLength={80} required onChange={e=>set({...s,keyword:e.target.value})}/></label>
      <label>Business name {!pack&&<small>Optional</small>}<input name="business" value={s.business} placeholder="As it appears on Google" maxLength={100} required={pack} onChange={e=>set({...s,business:e.target.value})}/></label>
      {pack?<label>Distance between points<select value={s.spacing} onChange={e=>set({...s,spacing:+e.target.value})}>{[0.5,1,2].map(g=><option key={g} value={g}>{g} mile{g===1?'':'s'} · {g*4} miles across</option>)}</select></label>:<label>Receipt email<input required type="email" name="email" autoComplete="email" placeholder="you@company.com" maxLength={254} value={s.email} onChange={e=>set({...s,email:e.target.value})}/></label>}
      <label htmlFor="ptLocation">U.S. address, ZIP or coordinates</label>
      <div className="ptLocate"><input id="ptLocation" value={q} autoComplete="off" onChange={e=>{revision.current++;matches([]);query(e.target.value);note('')}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void find()}}} placeholder="Lakeland, FL"/><button type="button" className="ptAlt" onClick={find}>Find</button></div>
      {options.map((hit,i)=><button type="button" className="ptHit" key={i} onClick={()=>position(hit.lat,hit.lng,hit.label)}>{hit.label}</button>)}
      <button type="button" className="ptUnder" onClick={gps}>◎ Use my current location</button>
      <p className="ptNotice" role="status">{notice}</p>
    </section>
    <section className="ptPane ptPoint">
      <div className="ptLine">{pack?'5 × 5 coverage':'One search location'} <b>{pack?'25 points':'GPS pin'}</b></div>
      {located?<><PocketMap lat={s.lat} lng={s.lng} spacing={pack?s.spacing:undefined} mark="●" onMove={setPin}/><p>{s.placeLabel}<small>{point(s)}</small></p></>:<div className="ptEmpty"><span>◎</span>Find an address or use your location to place a pin.</div>}
      <small>{pack?'Each run uses 25 sessions. You choose when to start each run.':'Tap or drag the map to adjust your pin. Use a private tab on cellular for the comparison.'}</small>
      <button className="mainButton" type="submit">{pack?'Review my $19 audit':'Review my $1 test'} →</button>
      <small>{pack?'One per account. No subscription.':'One recorded Android search. No subscription.'}</small>
    </section></form></>;
  return <>{intro}<div className="ptSplit">
    <section className="ptPane"><div className="ptLine">{pack?'Audit setup':'Search details'}<button className="ptUnder" disabled={busy} onClick={()=>show(false)}>Edit</button></div>
    <dl className="ptFacts">{[['Keyword',s.keyword],['Business',s.business||'All results'],['Center',s.placeLabel],['Coordinates',point(s)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {pack?<PocketMap lat={s.lat} lng={s.lng} spacing={s.spacing} mark="●"/>:<><p>Result link · {s.email}</p><small>Results way off? Email an uncropped screenshot with the time and status bar to {support} within 10 minutes of the scan for a $1 refund.</small></>}</section>
    <section className="ptPane ptOffer"><span className="label">Secure checkout</span><h2>{price} <small>/ one time</small></h2>
      <p>{pack?'50 phone sessions and one Revenue Report. No expiration. One pack per account.':'One Google search on a real Android phone, with the recording. Usually ready in about five minutes.'}</p>
      <ul>{(pack?['25 points × 2 runs for one keyword','You decide when each run starts','No subscription or automatic repeats']:['One U.S. location','No monthly subscription','Two paid tests per person every 30 days']).map(t=><li key={t}>{t}</li>)}</ul>
      <div className="ptLine">Due today <b>{price}</b></div>
      {pack&&(!acct&&!err?<p role="status">Checking your account…</p>:acct?.team?<p>The account owner needs to purchase this audit.</p>:mismatch?<p>Sign out of the current account and return with the email on your Pocket Test. <a href="/scans" target="_blank" rel="noreferrer">Open account ↗</a></p>:acct&&!acct.signedIn?<div className="ptActions">
        <p>{initial.token?'Sign in with your Pocket Test email to put the audit in the right account.':'Create an account or sign in to receive your sessions.'}</p>
        {saved?<a className="mainButton" href={initial.token?login:login+'&mode=register'}>{initial.token?'Sign in to continue':'Create account'}</a>:<a className="ptAlt" href="/login" target="_blank" rel="noreferrer">Sign in in another tab</a>}
        {!initial.token&&<a className="ptUnder" href={login}>Already a customer? Sign in</a>}
      </div>:acct&&!acct.eligible?<p>This one-time offer isn’t available on your account. <a href="/new-scan">Use existing sessions</a></p>:acct&&!acct.ready?<p>Checkout is temporarily unavailable.</p>:acct?<p>Account · {acct.email}</p>:null)}
      {err&&<p className="ptNotice" role="alert">{err}</p>}
      {valid&&<button className="mainButton" disabled={busy} onClick={pay}>{busy?'Opening Stripe…':'Continue to Stripe · '+price}</button>}
      {pack&&(!valid||err)&&<button className="ptUnder" disabled={busy} onClick={()=>{error('');refresh(n=>n+1)}}>Check account again</button>}
      <button disabled={busy} className="ptUnder" onClick={back}>Cancel checkout</button>
      <small>{pack?'The $1 plan credit does not apply to this audit.':'Stripe saves your card for optional plan checkout. Your $1 applies to the first month of an eligible first plan.'}</small>
    </section></div></>;
}
