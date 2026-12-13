import type {PremiumScan} from './premiumModel';

type Source={rowIdx:number;colIdx:number;insights:unknown};
type Observation={name:string;pos:number;miles:number;rating:number;reviews:number;above:number|null};
type Evidence=Map<string,Observation>;
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const signature=(s:string)=>normalized(s).split(' ').sort().join(' ');

// Never use a loose name similarity score or let an advertiser supply an organic rank.
// Keep this evidence on the server and only for otherwise identical historical grids.
export function listingEvidence(business:string, rows:Source[]):Evidence|null {
  const words=normalized(business).split(' ');
  if(words.length<4||new Set(words).size<4)return null;
  const target=signature(business), observations:Evidence=new Map();
  for(const p of rows){
    const finder=(p.insights as {finder?:unknown}|null)?.finder;
    if(!Array.isArray(finder))continue;
    const matching=finder.filter(r=>r?.ad===false&&typeof r.name==='string'&&signature(r.name)===target);
    if(matching.length>1)return null;
    if(!matching.length)continue;
    const r=matching[0];
    if(r.name.length>160||!Number.isInteger(r.pos)||r.pos<1||r.pos>20||
       !Number.isFinite(r.miles)||r.miles<0||!Number.isFinite(r.rating)||r.rating<=0||r.rating>5||
       !Number.isInteger(r.reviews)||r.reviews<5||finder.filter(v=>v?.ad===false&&v.pos===r.pos).length!==1)return null;
    const before=finder.slice(0,finder.indexOf(r));
    const above=before.every(v=>typeof v?.ad==='boolean')?before.filter(v=>v.ad).length:null;
    observations.set('R'+(p.rowIdx+1)+'C'+(p.colIdx+1),{name:r.name,pos:r.pos,miles:r.miles,rating:r.rating,reviews:r.reviews,above});
  }
  return observations.size>=5?observations:null;
}

// Never promote an inferred match into a baseline. Only an exact, ranked name is an anchor.
export function rankedAnchor(scan:PremiumScan, evidence:Evidence|null) {
  if(!evidence)return null;
  const anchor:Evidence=new Map();
  for(const pin of scan.pins){
    const obs=evidence.get(pin.key);
    if(!obs)continue;
    if(normalized(obs.name)!==normalized(scan.targetBusiness)||pin.kind!=='ranked'||pin.local!==obs.pos)return null;
    anchor.set(pin.key,obs);
  }
  return anchor.size>=5?anchor:null;
}

export function reconcileListing(scan:PremiumScan, evidence:Evidence|null, prior:Evidence|null){
  if(!evidence||!prior||scan.status!=='COMPLETED'||scan.pins.some(p=>p.kind!=='outside'))return null;
  const candidate=evidence.values().next().value;
  if(!candidate||normalized(candidate.name)===normalized(scan.targetBusiness))return null;
  const distances=new Set<number>();
  let matched=0;
  for(const [key,row] of evidence){
    if(row.name!==candidate.name||row.reviews!==candidate.reviews||row.rating!==candidate.rating)return null;
    const old=prior.get(key);
    if(!old)continue;
    if(row.miles!==old.miles||row.rating!==old.rating||row.reviews!==old.reviews)return null;
    matched++;
    distances.add(row.miles);
  }
  if(matched<5||distances.size<3||matched<.8*scan.totalPins)return null;
  const pins=scan.pins.map(pin=>{
    const obs=evidence.get(pin.key);
    if(!obs)return pin;
    return {...pin,kind:'ranked' as const,local:obs.pos,above:obs.above,
      competitors:pin.competitors.map(name=>name===obs.name?scan.targetBusiness:name)};
  });
  return {pins,info:{displayName:candidate.name,matched,observed:evidence.size}};
}
