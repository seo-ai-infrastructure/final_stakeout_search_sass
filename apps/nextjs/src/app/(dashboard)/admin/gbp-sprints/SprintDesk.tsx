'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, ClipboardList, RefreshCw, Search, X, ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { price } from '@/lib/gbpSprintOffer';
import { changes, compare, day, deadline, issue, statusOf, titleOf, progress, milestones, type Order, type Slot, type Bucket, type Work } from '@/lib/sprintWorkflow';
import { request, shortDate, when, remaining, message, reminder } from './tools';
import { practiceOrders } from './practice';
import { Intake, Delivery, Guarantee, Notes } from './Workspace';

type Filter='all'|Bucket;
const filters:[Filter,string][]=[['all','All orders'],['attention','Needs attention'],['waiting','Awaiting intake'],['progress','In progress'],['watch','Monitoring'],['closed','Closed']];
const tabs=['Intake','Deliverables','14-day guarantee','Notes & refunds'];
function selection(rows:Order[], now:number, filter:Filter, search:string) {
  return rows.map(order=>{
    const matches=order.slots.filter(s=>{
      const stat=statusOf(s,now);
      if (filter!=='all' && stat.bucket!==filter) return false;
      const words=[order.email,order.reference,order.payment,titleOf(s),s.intake?.business,s.intake?.query,s.intake?.city,s.work.owner,stat.label].join(' ').toLowerCase();
      return words.includes(search.trim().toLowerCase());
    }).sort((a,b)=>statusOf(a,now).urgency-statusOf(b,now).urgency || (deadline(a.work)||Infinity)-(deadline(b.work)||Infinity) || a.slot-b.slot);
    return {order,matches};
  }).filter(o=>o.matches.length).sort((a,b)=>statusOf(a.matches[0],now).urgency-statusOf(b.matches[0],now).urgency ||
    (deadline(a.matches[0].work)||Infinity)-(deadline(b.matches[0].work)||Infinity) || Date.parse(b.order.at)-Date.parse(a.order.at));
}
export default function SprintDesk() {
  const [orders,setOrders]=useState<Order[]>([]);
  const [demo,setDemo]=useState<Order[]|null>(null);
  const [loading,setLoading]=useState(true);
  const [problem,setProblem]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const [search,setSearch]=useState('');
  const [focus,setFocus]=useState<{ref:string;slot:number}|null>(null);
  const [now,setNow]=useState(0);
  const [dirty,setDirty]=useState(false), [saving,setSaving]=useState(false);
  const [visible,setVisible]=useState(false);
  const [version,setVersion]=useState(0);
  const data=demo??orders;
  const list=selection(data,now,filter,search);
  const active=focus ? data.find(o=>o.reference===focus.ref) : list[0]?.order;
  const slot=focus ? active?.slots.find(s=>s.slot===focus.slot) : list[0]?.matches[0];
  async function refresh() {
    setLoading(true);setProblem('');
    try {
      const result=await request<{orders:Order[]}>();
      setOrders(result.orders);setVersion(x=>x+1);setDirty(false);setFocus(null);setVisible(false);
    } catch(e){setProblem(message(e));setOrders([]);}
    finally {setLoading(false);}
  }
  useEffect(()=>{
    setNow(Date.now());void refresh();
    const timer=setInterval(()=>setNow(Date.now()),60000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if (!dirty) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  function leave() {return !saving && (!dirty || window.confirm('Discard unsaved changes to this listing?'));}
  function reset(f:Filter='all',q='') {
    if (!leave()) return false;
    setDirty(false);setFilter(f);setSearch(q);setFocus(null);setVisible(false);setVersion(x=>x+1);
    return true;
  }
  function choose(o:Order,s:Slot) {
    if (o===active && s===slot) {setVisible(true);return;}
    if (!leave()) return;
    setDirty(false);setFocus({ref:o.reference,slot:s.slot});setVisible(true);
  }
  function saveSlot(ref:string,location:Slot) {
    const next=data.map(o=>o.reference===ref?{...o,slots:o.slots.map(s=>s.slot===location.slot?location:s)}:o);
    if (demo) setDemo(next); else setOrders(next);
    setNow(Date.now());setFocus({ref,slot:location.slot});setDirty(false);
  }
  function practice() {
    if (!reset()) return;
    setDemo(demo?null:practiceOrders(Date.now()));
  }
  const all=data.flatMap(o=>o.slots);
  return <div className="sd">
    <header className="sd-head">
      <div><p className="sd-kicker">Admin / Fulfillment</p><h1>GBP sprint orders</h1></div>
      <div className="sd-inline">
        <a className="sd-btn" href="/gbp-sprint" target="_blank" rel="noreferrer">Sales page <ArrowUpRight size={15}/></a>
        <button className="sd-btn" onClick={practice} disabled={loading||saving}>{demo?'Exit practice':'Try a sample order'}</button>
        {!demo && <button className="sd-btn" disabled={loading||saving} onClick={()=>{if(leave())void refresh();}}><RefreshCw size={15}/> Refresh</button>}
      </div>
    </header>
    {demo && <div className="sd-banner">Practice mode · These fictional orders stay in this tab. Changes disappear when you leave practice. Stripe and live scans are disconnected.</div>}
    {problem && !demo && <div role="alert" className="sd-error">{problem}</div>}
    <div className="sd-stats">{filters.map(([key,label])=>{
      const n=key==='all'?data.length:all.filter(s=>statusOf(s,now).bucket===key).length;
      return <button key={key} aria-pressed={filter===key} data-tone={key} onClick={()=>reset(key)}><span>{label}</span><b>{loading&&!demo?'–':n}</b>
        <small>{key==='all'?all.length+' listings':n===1?'listing':'listings'}</small></button>;
    })}</div>
    {loading&&!demo ? <div className="sd-empty" role="status">Loading orders…</div> : !data.length ? <div className="sd-empty">
      <ClipboardList size={35}/><h2>{problem?'Orders unavailable':'No paid sprint orders yet'}</h2>
      <p>{problem?'Refresh to try again.':'Paid Stripe orders will appear here, even before a buyer submits the first location.'}</p>
      <button className="sd-btn sd-primary" onClick={practice}>Explore a sample order <ChevronRight size={16}/></button>
    </div> : <div className={'sd-body'+(visible&&slot?' sd-viewing':'')}>
      <aside>
        <label className="sd-search"><Search size={16}/><input type="search" value={search} aria-label="Search orders" placeholder="Email, business, city or order" onChange={e=>reset(filter,e.target.value)} /></label>
        <div className="sd-list-head"><b>{list.length} orders</b><span>Priority first</span></div>
        <div className="sd-queue">
          {list.map(({order:o,matches})=>{
            const first=matches[0],status=statusOf(first,now);
            return <button key={o.reference} aria-current={o===active} onClick={()=>choose(o,first)}>
              <div><b>{o.email}</b><strong>{price(o.cents)}</strong></div>
              <small>{o.reference} · {shortDate(o.at)}</small>
              <p>{o.slots.filter(s=>s.intake).length}/{o.count} received · {o.slots.filter(s=>statusOf(s,now).bucket==='closed').length} closed</p>
              <div><span className="sd-tag" data-tone={status.bucket}>{status.label}</span><span className="sd-match">{titleOf(first)}</span></div>
            </button>;
          })}
          {!list.length&&<div className="sd-empty"><p>No matching orders.</p><button className="sd-btn" onClick={()=>reset()}>Clear filters</button></div>}
        </div>
      </aside>
      {active&&slot?<div className="sd-right">
        <button className="sd-btn sd-back" onClick={()=>setVisible(false)}><ChevronLeft size={15}/> All orders</button>
        <div className="sd-order">
          <div><h2>{active.email}</h2><p>{active.reference} · {shortDate(active.at)}</p></div>
          <div><b>{price(active.cents)} · {active.count} {active.count===1?'profile':'profiles'}</b>
          <p>{active.count>1?'Submit by '+shortDate(Date.parse(active.at)+90*day):'One-time payment'}</p></div>
        </div>
        <div className="sd-select"><label htmlFor="sd-slot">Listing</label>
          <select id="sd-slot" disabled={saving} value={slot.slot} onChange={e=>choose(active,active.slots[Number(e.target.value)-1])}>
            {active.slots.map(s=><option key={s.slot} value={s.slot}>{s.slot}/{active.count} · {titleOf(s)} · {statusOf(s,now).label}</option>)}
          </select>
          {active.count>1&&<><button className="sd-btn" aria-label="Previous listing" disabled={slot.slot<=1||saving} onClick={()=>choose(active,active.slots[slot.slot-2])}><ChevronLeft size={16}/></button>
            <button className="sd-btn" aria-label="Next listing" disabled={slot.slot>=active.count||saving} onClick={()=>choose(active,active.slots[slot.slot])}><ChevronRight size={16}/></button></>}
        </div>
        <Editor key={active.reference+'-'+slot.slot+'-'+version} order={active} slot={slot} now={now} demo={!!demo} saving={saving} setSaving={setSaving}
          onDirty={v=>{setDirty(v);if(v)setFocus({ref:active.reference,slot:slot.slot});}} onSave={s=>saveSlot(active.reference,s)}/>
      </div>:<div className="sd-empty">Select a matching order to manage it.</div>}
    </div>}
  </div>;
}

type EditorProps = {order:Order;slot:Slot;now:number;demo:boolean;saving:boolean;setSaving:(v:boolean)=>void;onDirty:(v:boolean)=>void;onSave:(s:Slot)=>void};
function Editor({order,slot,now,demo,saving,setSaving,onDirty,onSave}:EditorProps) {
  const [w,setWork]=useState(slot.work);
  const [tab,setTab]=useState(0);
  const [notice,setNotice]=useState(''),[error,setError]=useState('');
  const current={...slot,work:w},status=statusOf(current,now),end=deadline(w),dirty=changes(slot.work,w)!=='';
  const lift=compare(w,slot.intake?.query??'')?.lift;
  function patch(p:Partial<Work>) {
    const next={...w,...p};setWork(next);setNotice('');setError('');
    onDirty(!!changes(slot.work,next));
  }
  async function save() {
    if (saving || !dirty) return;
    const err=issue(w);
    if (err) {setError(err);return;}
    if (w.refund==='refunded' && slot.work.refund!=='refunded' && !confirm('Record that you already refunded this profile in Stripe? This action only updates your records.')) return;
    setError('');setNotice('');setSaving(true);
    try {
      const saved=demo?{...current,revision:slot.revision+1,history:[{at:new Date().toISOString(),actor:'Practice admin',changes:changes(slot.work,w)},...slot.history]}:
        await request<Slot>({action:'save',reference:order.reference,slot:slot.slot,revision:slot.revision,work:w});
      setWork(saved.work);onSave(saved);setNotice(demo?'Saved in practice mode':'Saved');
    } catch(e) {setError(message(e));} finally {setSaving(false);}
  }
  const props={w,patch,slot,order,demo};
  return <section className="sd-detail">
    <div className="sd-summary">
      <div><span className="sd-tag" data-tone={status.bucket}>{status.label}</span><h2>{titleOf(current)}</h2><p>{status.next}</p></div>
      <div className="sd-deadline"><span>14-day deadline</span>
        {end?<><b>{when(end)}</b>
          <small>{w.refund==='refunded'?'Refund recorded':lift?'Lift recorded':remaining(end,now)}</small>
          {end>now&&!lift&&!demo&&!dirty&&w.refund!=='refunded'&&<button onClick={()=>reminder(order,current)}><CalendarDays size={14}/> Calendar reminder</button>}
        </>:<b>Starts after GBP edits</b>}
      </div>
    </div>
    <nav className="sd-tabs" aria-label="Listing details">
      {tabs.map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>setTab(i)}>{t}{i===1?' '+progress(w)+'/'+milestones:''}</button>)}
    </nav>
    <fieldset className="sd-pad" disabled={saving}>
      {tab===0?<Intake {...props}/>:tab===1?<Delivery {...props}/>:tab===2?<Guarantee {...props}/>:<Notes {...props}/>}
    </fieldset>
    <div className="sd-save">
      <div role={error?'alert':'status'} className={error?'sd-bad':''}>{error||notice||(dirty?'Unsaved changes':slot.history[0]?'Last saved '+when(slot.history[0].at):'No changes yet')}</div>
      {dirty&&<button className="sd-btn" disabled={saving} onClick={()=>patch(slot.work)}><X size={14}/> Discard</button>}
      <button className="sd-btn sd-primary" disabled={!dirty||saving} onClick={save}>{saving?'Saving…':'Save listing'}</button>
    </div>
  </section>;
}
