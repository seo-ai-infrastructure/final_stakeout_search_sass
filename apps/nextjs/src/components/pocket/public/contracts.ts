export type Search = {keyword:string;business:string;lat:number;lng:number;placeLabel:string;email:string;spacing:number};
export type State = {
  stage: 'starting'|'waiting'|'unpaid'|'searching'|'done'|'refunded';
  ref:string;keyword:string;business:string|null;place:string|null;email:string;refundWhy:string|null;
  lat:number;lng:number;paidAt:string|null;searchingSince:string|null;
  result: null | {
    video:string|null;report:string|null;finishedAt:string|null;carrier:string;googleLocation:string|null;
    top:string[];rank:number|null;aiOverview:boolean;namedInAiOverview:boolean;
    pack:{kind:string;rank?:number};featured:boolean;included:boolean|null;ads:number|null;adsAbove:number|null;
  };
  upgrade:{signedIn:boolean;eligible:boolean|null;hasPassword:boolean;onPlan:boolean;offCents:number;plans:{key:string;name:string;cents:number;sessions:number}[]};
};
export type Account = {signedIn:boolean;email?:string;eligible?:boolean;team?:boolean;ready?:boolean};
export const keyOk=(s:string)=>/^[A-Za-z0-9_-]{20,64}$/.test(s);
export const stripeId=(s:string)=>/^cs_[A-Za-z0-9_]{10,200}$/.test(s);
export function cache<T>(key:string,value?:T|null):T|null{
  try{
    const name='so-pocket-public:'+key;
    if(value===undefined)return JSON.parse(sessionStorage.getItem(name)||'null');
    if(value===null)sessionStorage.removeItem(name);
    else sessionStorage.setItem(name,JSON.stringify(value));
    return value;
  }catch{return null}
}
export async function request<T>(url:string,body?:object):Promise<T>{
  const c=new AbortController();
  const timeout=setTimeout(()=>c.abort(),65000);
  try{
    const r=await fetch(url,{method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',redirect:'error',
      referrerPolicy:'no-referrer',signal:c.signal,headers:{'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined});
    const d=await r.json().catch(()=>null);
    if(!r.ok||!d||d.error)throw new Error(d?.error||'We couldn’t verify this request. Please try again.');
    return d as T;
  }finally{clearTimeout(timeout)}
}
export const message=(e:unknown)=>e instanceof Error&&e.name!=='AbortError'?e.message:'This is taking longer than expected. Please try again.';
