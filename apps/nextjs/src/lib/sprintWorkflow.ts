/** Shared by the admin view, its API and the in-browser practice order. No payment actions. */
export const day = 86400000;
export const edits = {
  categories: 'Choose primary and supporting categories',
  services: 'Clean up services and rewrite their descriptions',
  description: 'Update the business description',
  products: 'Optimize product pages inside the profile',
  areas: 'Correct the GBP service area',
};
export const tasks = {
  invite: 'Confirm the Manager invitation email',
  access: 'Verify Manager access',
  ...edits,
  city: 'Build the city hub in HTML',
  silo: 'Build and link all service pages in HTML',
  files: 'Deliver the HTML files',
  report: 'Deliver the before-and-after report',
};
export type Task = keyof typeof tasks;
export type Brief = { business:string; query:string; services:string; proof:string; areas:string; access:boolean; city?:string; website?:string; pageNotes?:string };
export type Evidence = {
  id:string; business:string; keyword:string; surface:string; at:string; grid:string; identity:string;
  top:number|null; ai:number|null; warnings:string[];
};
export type Reading = { source:Evidence|null; top:number|null; ai:number|null; at:string };
export type Work = {
  name:string; owner:string; notes:string; delivery:string; pageList:string; pages:number[];
  eligibility:'pending'|'eligible'|'ineligible'; reviews:number|null; productNA:boolean;
  steps:Task[]; editedAt:string; before:Reading; after:Reading; comparable:boolean;
  outside:'unchecked'|'none'|'changed'; refund:'none'|'review'|'refunded'; refundNote:string;
};
export type Slot = {
  slot:number; intake:Brief|null; received:string; work:Work; revision:number;
  history:{at:string; actor:string; changes:string}[];
};
export type Order = { reference:string; count:number; cents:number; email:string; payment:string; at:string; slots:Slot[] };
export const emptyReading = ():Reading => ({source:null,top:null,ai:null,at:''});
export function emptyWork():Work {
  return {name:'',owner:'',notes:'',delivery:'',pageList:'',pages:[],eligibility:'pending',reviews:null,productNA:false,
    steps:[],editedAt:'',before:emptyReading(),after:emptyReading(),comparable:false,
    outside:'unchecked',refund:'none',refundNote:''};
}

export const normalize = (s:string) => s.trim().toLowerCase().replace(/\s+/g,' ');
const millis = (s:string) => Date.parse(s);
export const deadline = (w:Work) => w.editedAt ? millis(w.editedAt) + 14 * day : 0;
export const filled = (r:Reading) => !!r.at && r.top !== null && r.ai !== null;
export const completed = (w:Work, key:Task) => w.steps.includes(key) || (key === 'products' && w.productNA);
export const progress = (w:Work) => (Object.keys(tasks) as Task[]).filter(k=>completed(w,k)).length;
export const titleOf = (s:Slot) => s.work.name || s.intake?.business || 'Location ' + s.slot;
export const milestones = Object.keys(tasks).length;
export function servicesOf(brief:Brief|null) {
  const rows=(brief?.services||'').split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  return rows.length>=3 && rows.length<=5 ? rows : [];
}
export function setSilo(w:Work, count:number):Work {
  if (!count) return w;
  const keys = new Set(w.steps);
  if (Array.from({length:count},(_,i)=>i).every(i=>w.pages.includes(i))) keys.add('silo');
  else keys.delete('silo');
  return {...w, steps:[...keys]};
}

export function mismatch(w:Work, query:string) {
  const a=w.before.source, b=w.after.source;
  const wrong = [a,b].some(s=>s && normalize(query) && normalize(s.keyword)!==normalize(query));
  if (wrong) return 'The scan keyword differs from the intake search.';
  if (a && b) {
    if (a.id===b.id) return 'The baseline and follow-up must be different scans.';
    if (a.grid!==b.grid) return 'The 27 locations differ between scans.';
    if (a.surface!==b.surface) return 'The two mobile search surfaces differ.';
    if (normalize(a.keyword)!==normalize(b.keyword)) return 'The scan keywords differ.';
    if (a.identity && b.identity && a.identity!==b.identity) return 'The business identifiers differ.';
  }
  if (w.editedAt && w.before.at && millis(w.before.at)>=millis(w.editedAt)) return 'The baseline must precede the completed edits.';
  if (w.after.at && !w.editedAt) return 'Record when the GBP edits finished.';
  if (w.editedAt && w.after.at && millis(w.after.at)<=millis(w.editedAt)) return 'The follow-up must be after the edits.';
  if (w.after.at && millis(w.after.at)>deadline(w)) return 'This follow-up falls outside the 14-day window.';
  return '';
}

export function compare(w:Work,query:string) {
  if (!filled(w.before) || !filled(w.after) || !w.comparable || !w.editedAt || mismatch(w,query)) return null;
  const top=w.after.top!-w.before.top!, ai=w.after.ai!-w.before.ai!;
  return {top,ai,lift:top>0||ai>0};
}
export type Bucket = 'waiting'|'progress'|'watch'|'attention'|'closed';
export type Status = { bucket: Bucket; label:string; next:string; urgency:number };
export function statusOf(s:Slot, now:number):Status {
  const {work:w,intake}=s, until=deadline(w);
  const state=(bucket:Bucket,label:string,next:string,urgency:number):Status=>({bucket,label,next,urgency});
  if (w.refund==='refunded') return state('closed','Refund recorded','Manual refund recorded by an admin.',9);
  if (w.eligibility==='ineligible' || w.refund==='review') return state('attention','Refund review','Check Stripe before issuing a manual refund.',0);
  if (!intake) return state('waiting','Awaiting intake','Follow up with the buyer for this location.',7);
  const result=compare(w,intake.query);
  if (until && w.outside==='changed') return state('attention','Editor change','Review the timing of outside edits and the guarantee terms.',1);
  if (until && now>=until && !result?.lift) {
    if (!result) return state('attention','Window ended','Check for a valid scan inside the window and review the refund.',0);
    if (w.outside!=='none' || w.eligibility!=='eligible') return state('attention','Check eligibility','Confirm eligibility and outside edits before reviewing a refund.',0);
    return state('attention','Refund due','No lift in either measure. Review the per-profile refund in Stripe.',0);
  }
  if (until && !result?.lift && until-now<=3*day) return state('attention','Due soon',result?'No lift yet. Review or rescan before the deadline.':'Complete the comparison before the deadline.',1);
  if (w.eligibility!=='eligible') return state('progress','Review intake','Check verification, review count and suspension status.',4);
  if (!completed(w,'access')) return state('progress','Manager access','Confirm the invitation address and check access.',4);
  if (!filled(w.before)) return state('progress','Baseline needed','Record the first 27-location mobile scan.',3);
  if (!until) return state('progress','GBP edits','Finish profile edits and set their completion time.',5);
  if (result?.lift) {
    if (progress(w)===milestones) return state('closed','Delivered','Lift observed and all deliverables marked complete.',8);
    return state('progress','Lift observed','Complete the remaining work and deliver the report.',4);
  }
  if (mismatch(w,intake.query)) return state('attention','Check scans',mismatch(w,intake.query),2);
  return state('watch', result?'No lift yet':'Monitoring',result?'Check again within the 14-day window.':'Record the follow-up and confirm matching conditions.',3);
}

export function issue(w:Work, now=Date.now()):string {
  if (w.eligibility==='eligible' && (w.reviews===null || w.reviews<10)) return 'Record at least 10 reviews to mark this listing eligible.';
  if ([w.before.at,w.after.at,w.editedAt].some(t=>t && (!Number.isFinite(millis(t)) || millis(t)>now))) return 'Use actual dates and times, up to now.';
  if (w.delivery && !/^https:\/\/[^\s]+$/i.test(w.delivery)) return 'Use an HTTPS link for the deliverables.';
  if (w.refund==='refunded' && !w.refundNote.trim()) return 'Record a refund reference or note after refunding in Stripe.';
  return '';
}

const fieldLabels:Record<keyof Work,string> = {
  name:'business name',owner:'assignee',notes:'notes',delivery:'delivery link',pageList:'page notes',pages:'service pages',eligibility:'eligibility',
  reviews:'review count',productNA:'product availability',steps:'checklist',editedAt:'GBP completion',before:'baseline',after:'follow-up',
  comparable:'scan comparison',outside:'other editors',refund:'refund status',refundNote:'refund record',
};
export function changes(old:Work,next:Work) {
  return (Object.keys(fieldLabels) as (keyof Work)[]).filter(k=>JSON.stringify(old[k])!==JSON.stringify(next[k]))
    .map(k=>k==='editedAt' ? 'GBP completion '+(next.editedAt ? 'set to '+next.editedAt:'cleared') : fieldLabels[k]).join(', ');
}
