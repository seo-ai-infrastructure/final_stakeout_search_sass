import 'server-only';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { readSprintScan } from './sprintEvidence';
import { stripe, stripeTestMode } from './stripe';
import { changes, emptyWork, issue, servicesOf, setSilo, tasks, type Brief, type Order, type Reading, type Slot, type Work } from './sprintWorkflow';

type Row = { scope:string; key:string; value:string; updatedAt:Date };
type State = Pick<Slot, 'revision'|'history'|'work'>;
type Payload = Record<string,unknown>;
const prefix='gbp-sprint:';
const statePrefix='gbp-sprint-work:';
const select={scope:true,key:true,value:true,updatedAt:true};
const failure = () => new InputError('Invalid sprint order data.',400);
const conflict = () => new InputError('This location changed in another tab. Copy your notes, then reload to see the latest version.',409);
const record = (x:unknown):Payload => {
  if (!x || typeof x!=='object' || Array.isArray(x)) throw failure();
  return x as Payload;
};
const str = (v:unknown,n:number) => {
  if (typeof v!=='string' || v.length>n || v.includes('\0')) throw failure();
  return v.trim();
};
function choice<T extends string>(values:readonly T[], key:unknown):T {
  if (typeof key!=='string' || !values.includes(key as T)) throw failure();
  return key as T;
}
function count(value:unknown,max:number) {
  if (value===null) return null;
  if (typeof value!=='number' || !Number.isSafeInteger(value) || value<0 || value>max)
    throw new InputError('Enter a whole number from 0 to '+max+'.');
  return value;
}
function timestamp(value:unknown) {
  if (value==='') return '';
  if (typeof value!=='string' || !Number.isFinite(Date.parse(value)) || !value.endsWith('Z')) throw failure();
  return new Date(value).toISOString();
}

function orderInfo(row:Row):Omit<Order,'slots'> | null {
  if (!/^gbp-sprint:[a-f0-9]{64}$/.test(row.scope)) return null;
  const o=JSON.parse(row.value);
  if (o?.live!==true || o.reference!=='GBP-'+row.scope.slice(prefix.length,prefix.length+16).toUpperCase()) return null;
  if (![1,5,10,25].includes(o.count) || !Number.isSafeInteger(o.cents) || o.cents<=0 || typeof o.email!=='string' ||
      typeof o.payment!=='string' || !/^pi_[a-zA-Z0-9_]+$/.test(o.payment)) throw new Error('Invalid sprint receipt.');
  return {reference:o.reference, email:o.email, payment:o.payment, count:o.count, cents:o.cents, at:row.updatedAt.toISOString()};
}
function readBrief(row?:Row|null):Brief|null {
  if (!row) return null;
  const {business,query,services,proof,areas,access,city,website,pageNotes}=JSON.parse(row.value);
  return {business,query,services,proof,areas,access,city,website,pageNotes};
}
function readState(row?:Row|null):State {
  return row ? JSON.parse(row.value) : {revision:0,history:[],work:emptyWork()};
}

export async function sprintOrders():Promise<Order[]> {
  // Never send a Checkout session ID, scope, notice marker or test receipt to the browser.
  const rows=await db.kept.findMany({where:{OR:[
    {scope:{startsWith:prefix},OR:[{key:'order'},{key:{startsWith:'brief:'}}]},
    {scope:{startsWith:statePrefix},key:{startsWith:'slot:'}},
  ]},select,orderBy:{updatedAt:'desc'}});
  const byKey=new Map(rows.map(r=>[r.scope+'/'+r.key,r] as const));
  const orders:Order[]=[];
  for (const row of rows) {
    if (row.key!=='order') continue;
    const o=orderInfo(row);
    if (!o) continue;
    const slots=Array.from({length:o.count},(_,i):Slot=>{
      const slot=i+1;
      const brief=byKey.get(row.scope+'/brief:'+slot);
      const state=byKey.get(statePrefix+o.reference+'/slot:'+slot);
      return {slot,intake:readBrief(brief),received:brief?.updatedAt.toISOString() || '',...readState(state)};
    });
    orders.push({...o,slots});
  }
  return orders;
}
async function findOrder(ref:unknown) {
  if (typeof ref!=='string' || !/^GBP-[0-9A-F]{16}$/.test(ref)) throw failure();
  const found=await db.kept.findMany({where:{scope:{startsWith:prefix+ref.slice(4).toLowerCase()},key:'order'},take:2,select});
  const o=found.length===1 ? orderInfo(found[0]) : null;
  if (!o || o.reference!==ref) throw new InputError('No matching live order.',404);
  return {...o,scope:found[0].scope};
}

async function reading(input:unknown,old:Reading):Promise<Reading> {
  const r=record(input);
  const sourceId=r.source==null ? '' : str(record(r.source).id,100);
  // Preserve the original imported evidence. Fetch new imports from our database, not the client payload.
  const source=sourceId ? (old.source?.id===sourceId ? old.source : await readSprintScan(sourceId)) : null;
  return {source,at:source?.at ?? timestamp(r.at),top:source?.top ?? count(r.top,27),ai:source?.ai ?? count(r.ai,27)};
}
async function validate(input:unknown, old:Work, brief:Brief|null) {
  const d=record(input);
  if (!Array.isArray(d.steps) || !Array.isArray(d.pages) || d.steps.length>Object.keys(tasks).length || d.pages.length>5) throw failure();
  const keys=Object.keys(tasks) as (keyof typeof tasks)[];
  const n=servicesOf(brief).length;
  const pages=d.pages.map(i=>{if (typeof i!=='number'|| !Number.isInteger(i)|| i<0||i>=n) throw failure();return i;});
  const w:Work=setSilo({
    name:str(d.name,180),owner:str(d.owner,120),notes:str(d.notes,6000),pageList:str(d.pageList,3000),
    delivery:str(d.delivery,1500),pages:[...new Set<number>(pages)],reviews:count(d.reviews,10000000),
    eligibility:choice(['pending','eligible','ineligible'] as const,d.eligibility),
    productNA:d.productNA===true,steps:[...new Set(d.steps.map(k=>choice(keys,k)))],editedAt:timestamp(d.editedAt),
    before:await reading(d.before,old.before),after:await reading(d.after,old.after),
    comparable:d.comparable===true,outside:choice(['unchecked','none','changed'] as const,d.outside),
    refund:choice(['none','review','refunded'] as const,d.refund),refundNote:str(d.refundNote,500),
  },n);
  const problem=issue(w);
  if (problem) throw new InputError(problem);
  if (!brief && (w.steps.length || w.editedAt || w.before.at || w.after.at || w.eligibility==='eligible'))
    throw new InputError('Wait for the intake before starting work.');
  if (w.delivery) {
    let url:URL;
    try {url=new URL(w.delivery);} catch {throw failure();}
    if (url.protocol!=='https:'||url.username||url.password) throw failure();
  }
  return w;
}

export async function updateSprint(payload:Payload, actor:string) {
  const order=await findOrder(payload.reference);
  const slot=count(payload.slot,order.count);
  if (!slot) throw failure();
  const scope=statePrefix+order.reference,key='slot:'+slot;
  const [row,b]=await Promise.all([
    db.kept.findUnique({where:{scope_key:{scope,key}},select}),
    db.kept.findUnique({where:{scope_key:{scope:order.scope,key:'brief:'+slot}},select}),
  ]);
  const old=readState(row);
  if (payload.revision!==old.revision) throw conflict();
  const brief=readBrief(b);
  const work=await validate(payload.work,old.work,brief);
  const now=new Date(), note=changes(old.work,work);
  const state:State={
    work,revision:old.revision+1,
    history:[{actor,at:now.toISOString(),changes:note||'Saved'},...old.history].slice(0,60),
  };
  const value=JSON.stringify(state);
  // Single atomic compare-and-set. Concurrent first edits use the composite primary key.
  const result=row
    ? await db.kept.updateMany({where:{scope,key,value:row.value},data:{value,updatedAt:now}})
    : await db.kept.createMany({data:[{scope,key,value,updatedAt:now}],skipDuplicates:true});
  if (result.count!==1) throw conflict();
  return {slot,received:b?.updatedAt.toISOString()||'',intake:brief,...state};
}

/** Read only. The payment's overall refund amount cannot identify a particular profile. */
export async function checkSprintPayment(ref:unknown) {
  const o=await findOrder(ref);
  if (stripeTestMode()) throw new InputError('Only live payments can be checked.',409);
  const p=await stripe<{id:string;currency:string;livemode:boolean;status:string;amount_received:number;
    latest_charge?:{amount_refunded:number;disputed:boolean};metadata?:{kind?:string}}>(
    '/payment_intents/'+o.payment+'?expand[]=latest_charge');
  if (p.id!==o.payment || p.metadata?.kind!=='gbp_sprint' || !p.livemode || p.currency!=='usd' ||
    p.amount_received!==o.cents || !p.latest_charge || !Number.isInteger(p.latest_charge.amount_refunded))
      throw new InputError('Check this payment directly in Stripe.',409);
  return {refunded:p.latest_charge.amount_refunded,disputed:!!p.latest_charge.disputed,status:p.status};
}
