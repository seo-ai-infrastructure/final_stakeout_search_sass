import { db } from '@stakeout/db';
import { accountNames } from '@stakeout/core/clients';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { customerStudioEnabled, privateReportConfiguration } from '@/lib/privateReportAccess';
import { approvedChange, nameChain, nameScope, samePositions } from '@/lib/private-reports/listingContinuity';

export const dynamic='force-dynamic';
type Context={params:Promise<{scanId:string}>};
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const denied=()=>reply({error:'Report unavailable.'},404);
const stale=()=>reply({error:'The saved history changed. Refresh the report and try again.'},409);
const coords={select:{rowIdx:true,colIdx:true,lat:true,lng:true,status:true}};
const select={id:true,campaignId:true,targetBusiness:true,targetKgmid:true,createdAt:true,pins:coords};
const campaign=/^[a-f0-9]{64}$/;
async function handle(req:Request,context:Context,write:boolean){
  if(isAgent())return denied();
  if(write&&(req.headers.get('origin')!==new URL(req.url).origin||
     req.headers.get('content-type')?.split(';')[0]!=='application/json'))return denied();
  const user=await getSignedInUser().catch(()=>null);
  if(!user||user.teamOf||user.role==='BLOCKED'||(!customerStudioEnabled(user,false)&&
     privateReportConfiguration()?.ownerId!==user.id))return denied();
  const {scanId}=await context.params;
  const owner={userId:user.id,targetType:'mobile_chrome',status:'COMPLETED',failedPins:0};
  const scan=await db.gridScan.findFirst({where:{...owner,id:scanId},select:{...select,keyword:true,
    targetPlaceId:true,targetDomain:true,targetKgmid:true,network:true,city:true,stateCode:true,
    gridSize:true,totalPins:true,centerLat:true,centerLng:true,spacingKm:true,trackAiOverviews:true}});
  if(!scan||!campaign.test(scan.campaignId)||!samePositions(scan.pins,scan.pins,scan.totalPins))return denied();
  const {id,campaignId:key,targetBusiness:name,createdAt,pins,...grid}=scan;
  const scope=nameScope(user.id);
  const read=async(k:string)=>(await db.kept.findUnique({where:{scope_key:{scope,key:k}}}))?.value;
  const saved=await read(key);
  const linked=approvedChange(saved,name,key);
  // A correction under review must retain its original recording restriction.
  if(saved!==undefined&&(!linked||linked.correctionScan))return reply({locked:true},write?409:200);
  let body:unknown;
  if(write){
    const raw=await req.text();
    if(raw.length>2048)return denied();
    try{body=JSON.parse(raw)}catch{return denied()}
    if(!body||typeof body!=='object'||!('previousId' in body))return denied();
    if(body.previousId===null){
      if(!linked||!('former' in body)||body.former!==linked.former)return stale();
      const removed=await db.kept.deleteMany({where:{scope,key,value:saved}});
      return removed.count===1?reply({ok:true}):stale();
    }
    if(saved!==undefined)return stale();
  }
  if(linked)return reply({former:linked.former});
  // Filter in the database before returning any options. Matching a name, domain or
  // grouped client alone cannot connect two locations. Re-read on every POST.
  const requested=write?(body as {previousId:unknown}).previousId:undefined;
  if(write&&(typeof requested!=='string'||!/^[-a-zA-Z0-9_]{1,128}$/.test(requested)))return denied();
  // Names merged into one client are compared already: nothing to link.
  const names=await accountNames(user.id);
  const merged=names.aliases(scan).filter(n=>n!==names.name(scan)&&n!==name);
  const options=[];
  const seen=new Set<string>();
  let cursor:string|undefined;
  do {
    const batch=await db.gridScan.findMany({where:{...owner,...grid,createdAt:{lt:createdAt},
      campaignId:{not:key},targetBusiness:{not:name},...(typeof requested==='string'?{id:requested}:{})},
      select,orderBy:[{createdAt:'desc'},{id:'desc'}],take:20,...(cursor?{cursor:{id:cursor},skip:1}:{})});
    cursor=batch.length===20?batch[batch.length-1].id:undefined;
    for(const old of batch){
      if(seen.has(old.campaignId)||!campaign.test(old.campaignId)||!old.targetBusiness.trim()||
         old.targetBusiness.length>256||!samePositions(pins,old.pins,grid.totalPins))continue;
      seen.add(old.campaignId);
      if(!write&&names.same(old,scan))continue;
      if(!write){options.push({id:old.id,name:old.targetBusiness,at:old.createdAt});continue}
      const ancestors=await nameChain(old,read);
      if(ancestors.length>=20||ancestors.some(x=>x.priorCampaign===key))
        return reply({error:'These histories already overlap. Separate them before linking.'},409);
      const value=JSON.stringify({name,former:old.targetBusiness,priorCampaign:old.campaignId});
      const result=await db.kept.createMany({data:[{scope,key,value}],skipDuplicates:true});
      return result.count===1?reply({ok:true}):stale();
    }
  }while(cursor);
  return write?denied():reply({options,...(merged.length?{merged}:{})});
}
export const GET=(req:Request,ctx:Context)=>handle(req,ctx,false);
export const POST=(req:Request,ctx:Context)=>handle(req,ctx,true);
