import { getAuthenticatedUser, getSignedInUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';
import { collectOfficeGbpSnapshot, listOfficeGbpSources } from '@/lib/officeGbp';
import { collectOfficeReportingSnapshot, listOfficeGoogleSources } from '@/lib/officeReportingSources';
import { collectOfficeAdvancedSnapshot, type OfficeAdvancedScanSelection } from '@/lib/officeAdvancedSources';
import { bindOfficeGbpSource, projectOfficeGbpBindings } from '@/lib/officeSpecialistBindings';
import { InputError } from '@stakeout/core/grid';
import { bindPlatformScan, type PlatformBinding } from '@stakeout/core/platformClients';
import { validOfficeRequestKey } from '@stakeout/core/platformIdentity';
import { createOfficeSpecialistWorkOrder, existingOfficeSpecialistRequest, getOfficeWorkerHealth, officeInputHash } from '@stakeout/core/officeRuntime';
import { defaultOfficeReportingPeriod, officeReportingPeriod } from '@stakeout/core/officeReporting';
import type { OfficeSpecialistInput } from '@stakeout/core/officeSpecialists';
import type { OfficeAdvancedSpecialist, OfficeReportingSelection, OfficeSpecialist } from '@stakeout/core/officeSpecialistTypes';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
const field=(value:unknown,max=2000):string|undefined=>{
  if(value===undefined||value===null||value==='')return undefined;
  if(typeof value!=='string'||value.length>max||/[\u0000-\u001f]/.test(value))throw new InputError('Choose valid source settings.');
  return value.trim()||undefined;
};

export async function GET() {
  try {
    const user=await getAuthenticatedUser();
    const [capabilities,worker]=await Promise.all([officeAccess(user),getOfficeWorkerHealth()]);
    const period=defaultOfficeReportingPeriod();
    if(!capabilities.canAnalyze)return officeResponse({listings:[],google:{connected:false,sites:[],properties:[],note:capabilities.note},worker,capabilities,defaultPeriod:{from:period.from,to:period.to}});
    const [gbp,google]=await Promise.allSettled([listOfficeGbpSources(user),listOfficeGoogleSources(user)]);
    const listings=gbp.status==='fulfilled'?await projectOfficeGbpBindings(user.id,gbp.value.listings):[];
    return officeResponse({listings,google:google.status==='fulfilled'?google.value:{connected:false,sites:[],properties:[],note:'Google reporting sources could not be loaded. Refresh to retry.'},worker,capabilities,defaultPeriod:{from:period.from,to:period.to},notes:[...(gbp.status==='fulfilled'&&gbp.value.note?[gbp.value.note]:gbp.status==='rejected'?['Google listings could not be loaded. Refresh to retry.']:[])]});
  }catch(error){return errorResponse(error);}
}

export async function POST(req:Request) {
  try {
    const user=await getAuthenticatedUser(),actor=await getSignedInUser();
    const access=await officeAccess(user);
    if(!access.canAnalyze)throw new InputError(access.note,403);
    const body=await officeRequest(req);
    if(typeof body.specialist!=='string'||!['gbp','reporting','data-science','conversion','ai-visibility','maps-onebox'].includes(body.specialist))throw new InputError('Choose a supported specialist.');
    if(!validOfficeRequestKey(body.requestKey))throw new InputError('Refresh the page and try assigning the work again.');
    const specialist=body.specialist as OfficeSpecialist;
    const profileId=field(body.profileId,80),locationId=field(body.locationId,200),scanId=field(body.scanId,100);
    let selection:OfficeReportingSelection|OfficeAdvancedScanSelection|{profileId:string;locationId:string};
    if(specialist==='gbp') {
      if(!profileId||!locationId)throw new InputError('Choose a connected Google listing.');
      selection={profileId,locationId};
    } else if(specialist==='ai-visibility'||specialist==='maps-onebox') {
      if(!scanId)throw new InputError('Choose a completed Google scan for this specialist.');
      const baselineScanId=field(body.baselineScanId,100);
      if(baselineScanId===scanId)throw new InputError('Choose a different, earlier scan as the baseline.');
      selection={scanId,...(baselineScanId?{baselineScanId}:{})};
    } else {
      if(!scanId&&!(profileId&&locationId))throw new InputError('Choose a saved scan or connected Google listing for this report.');
      if(Boolean(profileId)!==Boolean(locationId))throw new InputError('Choose a complete Google listing connection.');
      const dates=officeReportingPeriod({from:body.from,to:body.to});
      selection={scanId,profileId,locationId,from:dates.from,to:dates.to,gscSiteUrl:field(body.gscSiteUrl),gaPropertyId:field(body.gaPropertyId,120),pageUrl:field(body.pageUrl),confirmSources:body.confirmSources===true};
    }
    const selectionHash=officeInputHash({specialist,...selection});
    const existing=await existingOfficeSpecialistRequest(user.id,body.requestKey,selectionHash);
    if(existing)return officeResponse({order:existing},202);
    const worker=await getOfficeWorkerHealth();
    if(!(specialist==='gbp'?worker.supportsGbpSpecialist:specialist==='reporting'?worker.supportsReportingSpecialist:worker.supportsAdvancedSpecialists))throw new InputError('This specialist is connecting. Your saved work is available; try again when the worker is ready.',409);
    const snapshot=specialist==='gbp'?await collectOfficeGbpSnapshot(user,selection as {profileId:string;locationId:string})
      :specialist==='reporting'?await collectOfficeReportingSnapshot(user,selection as OfficeReportingSelection)
      :await collectOfficeAdvancedSnapshot(user,specialist as OfficeAdvancedSpecialist,selection as OfficeReportingSelection|OfficeAdvancedScanSelection);
    let binding:PlatformBinding|null=null;
    if('scanId'in snapshot&&snapshot.scanId)binding=await bindPlatformScan(user.id,snapshot.scanId);
    if(snapshot.profileId&&snapshot.locationId) {
      const listingBinding=await bindOfficeGbpSource(user.id,{profileId:snapshot.profileId,locationId:snapshot.locationId,placeId:snapshot.placeId,subject:snapshot.subject});
      if(binding&&binding.clientId!==listingBinding.clientId)throw new InputError('The scan and Google listing have different verified client mappings. Choose one source or review the mapping.',409);
      binding=binding??listingBinding;
    }
    if(!binding)throw new InputError('The selected client source could not be verified.',409);
    if('baseline'in snapshot&&snapshot.baseline) {
      const baselineBinding=await bindPlatformScan(user.id,snapshot.baseline.scanId);
      if(baselineBinding.clientId!==binding.clientId)throw new InputError('The baseline and current scan have different verified client mappings. Review the mapping before comparing them.',409);
    }
    const frozen:OfficeSpecialistInput={kind:'specialist',specialist,userId:user.id,...binding,selectionHash,snapshot};
    const order=await createOfficeSpecialistWorkOrder({userId:user.id,actorId:actor.id,requestKey:body.requestKey,frozen});
    return officeResponse({order},202);
  }catch(error){return errorResponse(error);}
}
