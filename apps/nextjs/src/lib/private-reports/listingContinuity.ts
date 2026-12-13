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
