import type {PremiumScan} from './premiumModel';

// Only explicit owner-scoped name changes may bridge two campaign IDs.
// Client grouping and a similar spelling alone never authorize a comparison.
type Change={name:string;former:string;priorCampaign:string;correctionScan?:string};
export function approvedChange(value:string|undefined, name:string, campaign:string|null):Change|null{
  if(!value||!campaign)return null;
  try{
    const v=JSON.parse(value);
    if(v?.name!==name||typeof v.former!=='string'||!v.former.trim()||v.former.length>256||v.former===name||
      typeof v.priorCampaign!=='string'||!/^[a-f0-9]{64}$/.test(v.priorCampaign)||v.priorCampaign===campaign)return null;
    return {name,former:v.former,priorCampaign:v.priorCampaign,correctionScan:v.correctionScan};
  }catch{return null}
}

// Use one identity for the comparison and keep the observed name for timeline labels and exports.
export function historicalName(old:PremiumScan,oldCampaign:string|null,change:Change|null){
  if(!change||oldCampaign!==change.priorCampaign||old.targetBusiness!==change.former)return {...old,recordedBusiness:old.targetBusiness};
  return {...old,recordedBusiness:old.targetBusiness,targetBusiness:change.name,pins:old.pins.map(pin=>({
    ...pin,competitors:pin.competitors.map(n=>n===change.former?change.name:n),
  }))};
}

export const nameScope=(userId:string)=>'chrome-name-history:'+userId;
export type Series={campaignId:string;targetBusiness:string};
type Position={rowIdx:number;colIdx:number;lat:number;lng:number;status:string};
export function samePositions(a:Position[],b:Position[],total:number){
  if(!total||a.length!==total||b.length!==total)return false;
  const keys=new Map(a.map(p=>[p.rowIdx+','+p.colIdx,p]));
  if(keys.size!==total)return false;
  for(const p of b){
    const key=p.rowIdx+','+p.colIdx,q=keys.get(key);
    if(!q||q.status!=='COMPLETED'||p.status!=='COMPLETED'||q.lat!==p.lat||q.lng!==p.lng)return false;
    keys.delete(key);
  }
  return !keys.size;
}

// Follow only explicit links. Each step must identify its own successor by name.
// The report still checks each historical grid against the current scan.
export async function nameChain(start:Series,read:(id:string)=>Promise<string|undefined>){
  const links:Change[]=[];
  const seen=new Set([start.campaignId]);
  let step=start;
  while(links.length<20){
    const link=approvedChange(await read(step.campaignId),step.targetBusiness,step.campaignId);
    if(!link||seen.has(link.priorCampaign))break;
    links.push(link);
    seen.add(link.priorCampaign);
    step={campaignId:link.priorCampaign,targetBusiness:link.former};
  }
  return links;
}
