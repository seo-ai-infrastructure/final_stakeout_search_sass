import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Mail, ShieldCheck, Copy, Check, ArrowRight } from 'lucide-react';
import { price, sprintGuarantee } from '@/lib/gbpSprintOffer';
import {
  compare, completed, edits, emptyReading, mismatch, servicesOf, setSilo, tasks, type Evidence,
  type Order, type Reading, type Slot, type Task, type Work,
} from '@/lib/sprintWorkflow';
import { request, when, inputTime, fromInput, message, offset } from './tools';

type Props={w:Work;patch:(p:Partial<Work>)=>void;slot:Slot;order:Order;demo:boolean};
function Field({label,value,change,max=180,hint='',multiline=false}:{label:string;value:string;change:(s:string)=>void;max?:number;hint?:string;multiline?:boolean}) {
  const props={value,maxLength:max,placeholder:hint,onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>change(e.target.value)};
  return <label>{label}{multiline?<textarea {...props} rows={4}/>:<input {...props}/>}</label>;
}
function CheckRow({label,checked,change,disabled=false}:{label:string;checked:boolean;change:(flag:boolean)=>void;disabled?:boolean}) {
  return <label className="sd-check"><input type="checkbox" disabled={disabled} checked={checked} onChange={e=>change(e.target.checked)}/>{label}</label>;
}
function TaskBox({task,w,patch}:{task:Task;w:Work;patch:Props['patch']}) {
  return <CheckRow label={tasks[task]} checked={completed(w,task)} disabled={task==='products'&&w.productNA}
    change={checked=>patch({steps:checked?[...w.steps,task]:w.steps.filter(t=>t!==task)})}/>;
}
const noIntake=<div className="sd-hint">Waiting for the buyer’s intake. Once it arrives, refresh the dashboard to begin.</div>;

export function Intake({w,slot,order,patch,demo}:Props) {
  const [copied,setCopied]=useState('');
  const b=slot.intake;
  const fields=b?[
    ['Business or Maps link',b.business],['Target search',b.query],['Primary city',b.city],['Website',b.website],
    ['Core services',b.services],['Proof and equipment',b.proof],['Service area and customers',b.areas],['HTML page notes',b.pageNotes],
    ['Manager access',b.access?'Buyer can grant access. Confirm the invitation email first.':'Unconfirmed'],
  ]:[];
  async function copy() {
    try {
      await navigator.clipboard.writeText(fields.map(([k,v])=>k+'\n'+(v||'—')).join('\n\n'));
      setCopied('Copied');
    } catch {setCopied('Select the intake text to copy it.');}
  }
  return <>
    <div className="sd-titlerow">
      <h3>{b?'Customer intake':'Intake pending'}</h3>
      <div className="sd-inline">{b&&<button className="sd-btn" onClick={copy}><Copy size={14}/>{copied||'Copy intake'}</button>}
        {!demo&&<a className="sd-btn" href={'mailto:'+encodeURIComponent(order.email).replace('%40','@')+'?subject='+encodeURIComponent('GBP sprint '+order.reference+' · Location '+slot.slot)}><Mail size={15}/> Email buyer</a>}</div>
    </div>
    {b?<><p className="sd-hint">Received {when(slot.received)}</p>
      <dl className="sd-brief">{fields.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v||'Not supplied'}</dd></div>)}</dl></>:noIntake}
    <h3>Assignment</h3>
    <div className="sd-pair">
      <Field label="Listing name" value={w.name} change={name=>patch({name})} hint="Optional short name"/>
      <Field label="Assigned to" value={w.owner} change={owner=>patch({owner})} max={120} hint="Team member"/>
    </div>
    {b&&<><h3>Review before editing</h3>
      <p className="sd-hint">Confirm the listing is verified, has at least 10 reviews and has no active suspension. Refund an ineligible listing before starting work.</p>
      <div className="sd-pair">
        <label>Review count<input type="number" min="0" max={10000000} value={w.reviews??''} onChange={e=>patch({reviews:e.target.value===''?null:Number(e.target.value)})}/></label>
        <label>Eligibility<select value={w.eligibility} onChange={e=>patch({eligibility:e.target.value as Work['eligibility']})}><option value="pending">Review pending</option><option value="eligible">Verified and eligible</option><option value="ineligible">Ineligible · review refund</option></select></label>
      </div>
      <TaskBox task="invite" w={w} patch={patch}/><TaskBox task="access" w={w} patch={patch}/>
    </>}
  </>;
}

function Completion({w,patch}:Pick<Props,'w'|'patch'>) {
  return <div className="sd-time">
    <label>GBP edits completed<input type="datetime-local" max={inputTime(new Date().toISOString())} value={inputTime(w.editedAt)} onChange={e=>patch({editedAt:fromInput(e.target.value),comparable:false,outside:'unchecked'})}/></label>
    {!w.editedAt && <button className="sd-btn" onClick={()=>patch({editedAt:new Date().toISOString(),comparable:false,outside:'unchecked'})}><Check size={15}/> Completed now</button>}
  </div>;
}

export function Delivery({slot,w,patch}:Props) {
  if (!slot.intake) return noIntake;
  const services=servicesOf(slot.intake);
  return <>
    <h3>Google Business Profile</h3>
    <p className="sd-hint">Capture the baseline under 14-day guarantee before editing. Record the actual finish time below, independently of HTML delivery.</p>
    {(Object.keys(edits) as Task[]).map(t=><TaskBox key={t} task={t} w={w} patch={patch}/>)}
    <CheckRow label="Products unavailable on this profile" checked={w.productNA} change={productNA=>patch({productNA,steps:w.steps.filter(t=>t!=='products')})}/>
    <Completion w={w} patch={patch}/>
    <p className="sd-hint">Times use {Intl.DateTimeFormat().resolvedOptions().timeZone}. Changing the completion time recalculates the deadline and resets scan and editor confirmations.</p>
    <h3>HTML files {services.length>0&&<small>{(w.steps.includes('city')?1:0)+w.pages.length} / {1+services.length} ready</small>}</h3>
    <p className="sd-hint">Mirror the optimized profile. Link the city hub to each core service and deliver full files for the client or developer to publish.</p>
    <CheckRow label={'City hub'+(slot.intake.city?' · '+slot.intake.city:'')} checked={w.steps.includes('city')}
      change={v=>patch({steps:v?[...w.steps,'city']:w.steps.filter(t=>t!=='city')})} />
    {services.length ? services.map((s,i)=><CheckRow key={i} label={s} checked={w.pages.includes(i)}
      change={v=>patch(setSilo({...w,pages:v?[...w.pages,i]:w.pages.filter(x=>x!==i)},services.length))}/>) :
      <><p className="sd-hint">{slot.intake.services}</p><TaskBox task="silo" w={w} patch={patch}/></>}
    <Field label="Page filenames or notes" multiline value={w.pageList} change={pageList=>patch({pageList})} max={3000} hint="One filename per line"/>
    <Field label="Delivery folder or ZIP link" value={w.delivery} change={delivery=>patch({delivery})} max={1500} hint="https://…"/>
    {/^https:\/\//i.test(w.delivery)&&<a href={w.delivery} className="sd-link" target="_blank" rel="noreferrer">Open delivery link <ExternalLink size={13}/></a>}
    <TaskBox task="files" w={w} patch={patch}/><TaskBox task="report" w={w} patch={patch}/>
  </>;
}

function ReadingBox({label,reading,change,demo}:{label:string;reading:Reading;change:(r:Reading)=>void;demo:boolean}) {
  const [id,setId]=useState('');
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const latest=useRef(change);
  latest.current=change;
  const active=useRef(true);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  async function load() {
    let value=id.trim();
    if (value.includes('/')) {
      try {
        const u=new URL(value,'https://www.stakeoutsearch.com');
        if (!['www.stakeoutsearch.com','stakeoutsearch.com','app.stakeoutsearch.com'].includes(u.hostname)) throw Error();
        value=u.pathname.match(/^\/scans\/([\w-]+)(?:\/|$)/)?.[1]??'';
      } catch {value='';}
    }
    if(!/^[\w-]{1,100}$/.test(value)) {setError('Use a private Stakeout scan link or scan ID.');return;}
    setLoading(true);setError('');
    try {
      const s=await request<Evidence>({action:'scan',id:value});
      if (active.current) latest.current({source:s,at:s.at,top:s.top,ai:s.ai});
    } catch(e){if(active.current)setError(message(e));}
    finally{if(active.current)setLoading(false);}
  }
  const src=reading.source;
  return <div className="sd-reading">
    <h4>{label}</h4>
    {src?<div className="sd-source">
      <a className="sd-link" target="_blank" rel="noreferrer" href={'/scans/'+src.id}>{src.business} <ExternalLink size={14}/></a>
      <p>{src.keyword} · {src.surface==='mobile_google'?'Google app':'Chrome'}</p>
      {src.warnings.map(t=><p className="sd-bad" key={t}>{t}</p>)}
      <button className="sd-link" onClick={()=>{setId('');change(emptyReading());}}>Remove scan</button>
    </div>:!demo&&<div className="sd-entry">
      <input aria-label={label+' scan URL or ID'} placeholder="Scan URL or ID" value={id} onChange={e=>setId(e.target.value)}/>
      <button className="sd-btn" disabled={!id.trim()||loading} onClick={load}>{loading?'Loading…':'Import'}</button>
    </div>}
    {error&&<div role="alert" className="sd-bad">{error}</div>}
    <label>Scan finished<input type="datetime-local" disabled={!!src||loading} max={inputTime(new Date().toISOString())} value={inputTime(reading.at)} onChange={e=>change({...reading,at:fromInput(e.target.value)})}/></label>
    <div className="sd-counts">{(['top','ai'] as const).map(k=><label key={k}>{k==='top'?'Local Top 3':'AI named'}
      <input type="number" min="0" max="27" placeholder="0–27" disabled={src?.[k]!=null||loading} value={reading[k]??''}
        onChange={e=>change({...reading,[k]:e.target.value===''?null:Number(e.target.value)})}/></label>)}</div>
  </div>;
}

export function Guarantee({w,slot,patch,demo}:Props) {
  if(!slot.intake) return noIntake;
  const query=slot.intake.query;
  const problem=mismatch(w,query);
  const result=compare(w,query);
  return <>
    <h3><ShieldCheck size={19}/> 14-day measurable lift</h3>
    <p className="sd-hint">{sprintGuarantee.split(': ')[1]}</p>
    <Completion w={w} patch={patch}/>
    <h3>Compare the same 27 locations</h3>
    <p className="sd-hint">Search for “{query}”. Import completed mobile scans or enter verified counts from the reports. Leave unknowns blank. Use {Intl.DateTimeFormat().resolvedOptions().timeZone} for all dates.</p>
    <div className="sd-scans">{(['before','after'] as const).map(k=><ReadingBox key={k} label={k==='before'?'Baseline':'Follow-up'} reading={w[k]} demo={demo} change={r=>patch({[k]:r,comparable:false})}/>)}</div>
    {problem&&<div className="sd-error">{problem} Review the evidence before deciding on a refund.</div>}
    <CheckRow label="I checked the business, search term, search surface, all 27 locations and both counts." checked={w.comparable} disabled={!!problem} change={comparable=>patch({comparable})}/>
    <label>Other editors during the 14 days<select value={w.outside} onChange={e=>patch({outside:e.target.value as Work['outside']})}>
      <option value="unchecked">Still checking</option><option value="none">No other edits confirmed</option><option value="changed">Outside edits reported</option>
    </select></label>
    <div className="sd-compare">
      {result?<><b>{result.lift?'Lift observed':'No measured lift'}</b><span>Local Top 3 {offset(result.top)}</span><span>AI named {offset(result.ai)}</span></>:
      <p>Record both scans and confirm the comparison. An increase at one or more locations in either measure qualifies.</p>}
    </div>
    <TaskBox task="report" w={w} patch={patch}/>
  </>;
}

export function Notes({w,slot,order,patch,demo}:Props) {
  const [paid,setPaid]=useState(''),[loading,setLoading]=useState(false);
  async function check() {
    setLoading(true);
    try {
      const r=await request<{refunded:number;status:string;disputed:boolean}>({action:'check',reference:order.reference});
      setPaid('Order payment '+r.status+' · '+price(r.refunded)+' refunded across the entire order'+(r.disputed?' · Disputed':''));
    } catch (e) {setPaid(message(e));} finally {setLoading(false);}
  }
  return <>
    <h3>Internal notes</h3>
    <Field label="Team notes" value={w.notes} max={6000} change={notes=>patch({notes})} multiline hint="Exceptions, communication, next steps…"/>
    <h3>Manual refund <small>{price(order.cents/order.count)} for this profile</small></h3>
    <p className="sd-hint">Refunds are issued in Stripe. This record only tracks your decision for listing {slot.slot} of {order.count}. Saving won’t move money.</p>
    {!demo&&<div className="sd-inline">
      <button className="sd-btn" onClick={check} disabled={loading}>{loading?'Checking…':'Check payment'}</button>
      <a className="sd-btn" target="_blank" rel="noreferrer" href={'https://dashboard.stripe.com/payments/'+order.payment}>Open in Stripe <ArrowRight size={14}/></a></div>}
    {paid&&<div className="sd-banner" role="status">{paid}</div>}
    <label>Refund status<select value={w.refund} onChange={e=>patch({refund:e.target.value as Work['refund']})}>
      <option value="none">No refund recorded</option><option value="review">Review refund</option><option value="refunded">Already refunded in Stripe</option>
    </select></label>
    <Field label="Refund reference or reason" value={w.refundNote} change={refundNote=>patch({refundNote})} max={500}/>
    <h3>Listing history</h3>
    {!slot.history.length&&<p className="sd-hint">No updates saved yet.</p>}
    {slot.history.map((h,i)=><div key={i} className="sd-event"><b>{h.actor} · {when(h.at)}</b><p>{h.changes}</p></div>)}
  </>;
}
