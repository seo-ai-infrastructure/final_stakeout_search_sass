import { day, type Slot, type Order, titleOf, deadline } from '@/lib/sprintWorkflow';

export async function request<T>(body?:Record<string,unknown>):Promise<T> {
  const r=await fetch('/api/admin/gbp-sprints', {
    method:body?'POST':'GET', cache:'no-store', credentials:'same-origin', signal:AbortSignal.timeout(30000),
    ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),
  });
  const data=await r.json().catch(()=>null);
  if (!r.ok || !data) throw new Error(data?.error||'Could not reach the order dashboard. Please sign in again.');
  return data as T;
}
export const message=(e:unknown)=>e instanceof Error?e.message:'Could not complete that action.';
export const shortDate=(v:number|string)=>new Date(v).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
export const when=(v:number|string)=>new Date(v).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
export const remaining=(t:number,now:number)=>{
  const h=Math.ceil(Math.abs(t-now)/3600000);
  const part=h>=48?Math.floor(h/24)+'d '+h%24+'h':h+'h';
  return t>now?part+' left':part+' past due';
};
export const inputTime=(v:string)=>v?new Date(Date.parse(v)-new Date(v).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
export const fromInput=(v:string)=>v?new Date(v).toISOString():'';
export const offset=(n:number)=>n>0?'+'+n:String(n);
export function reminder(o:Order,s:Slot) {
  const t=deadline(s.work);
  const stamp=(ms:number)=>new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const title=titleOf(s).replace(/[\r\n,;\\]/g,' ').slice(0,90);
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Stakeout Search//GBP Sprint//EN','BEGIN:VEVENT',
    'UID:'+o.reference+'-'+s.slot+'@stakeoutsearch.com','DTSTAMP:'+stamp(Date.now()),'DTSTART:'+stamp(t-1800000),'DTEND:'+stamp(t),
    'SUMMARY:GBP follow-up deadline - '+title,'DESCRIPTION:Verify Local Top 3 and AI counts for '+o.reference+' location '+s.slot+'.',
    'URL:https://www.stakeoutsearch.com/admin/gbp-sprints',
    ...[2*day,day].flatMap(ms=>['BEGIN:VALARM','ACTION:DISPLAY','TRIGGER;RELATED=END:-P'+(ms/day)+'D','DESCRIPTION:Run the follow-up mobile scan','END:VALARM']),
    'END:VEVENT','END:VCALENDAR',''];
  const blob=new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=o.reference+'-location-'+s.slot+'.ics';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
