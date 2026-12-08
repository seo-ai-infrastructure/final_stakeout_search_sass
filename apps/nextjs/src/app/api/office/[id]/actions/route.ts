import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';
import { executeOfficeGbpAction, prepareOfficeGbpAction } from '@/lib/officeGbpActions';
import { InputError } from '@stakeout/core/grid';
import { getOfficeWorkOrder, officeInputHash } from '@stakeout/core/officeRuntime';
import { claimOfficeAction, findOfficeAction, finishOfficeAction } from '@stakeout/core/officeActions';
import { validOfficeRequestKey } from '@stakeout/core/platformIdentity';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
export async function POST(req:Request,context:{params:Promise<{id:string}>}) {
  let submitted:{userId:string;id:string}|null=null;
  try {
    const user=await getAuthenticatedUser();
    const access=await officeAccess(user);
    if(!access.canAnalyze)throw new InputError(access.note,403);
    const body=await officeRequest(req);
    if(body.confirm!==true)throw new InputError('Review the exact text and destination, then approve this action.');
    if(!validOfficeRequestKey(body.requestKey)||typeof body.draftId!=='string'||body.draftId.length>160||typeof body.text!=='string'||body.text.length>5000)throw new InputError('Choose a valid saved draft and reviewed text.');
    const order=await getOfficeWorkOrder(user.id,(await context.params).id);
    const report=order?.specialistReport;
    if(!order||report?.specialist!=='gbp'||!['COMPLETED','COMPLETED_WITH_GAPS'].includes(order.status))throw new InputError('That saved GBP assignment is unavailable.',404);
    const draft=report.drafts.find(d=>d.id===body.draftId);
    if(!draft)throw new InputError('That saved draft is unavailable.',404);
    const inputHash=officeInputHash({workOrderId:order.id,draftId:draft.id,text:body.text.trim(),destination:draft.destination,snapshotHash:order.snapshotHash});
    const previous=await findOfficeAction(user.id,order.id,draft.id);
    if(previous) {
      if(previous.inputHash!==inputHash)throw new InputError('This draft already has a submitted action. Review its current state in Google profiles before making another change.',409);
      return officeResponse({action:previous.action},previous.action.status==='SUCCEEDED'?200:409);
    }
    const prepared=await prepareOfficeGbpAction(user,draft,body.text);
    const reserved=await claimOfficeAction({userId:user.id,workOrderId:order.id,draftId:draft.id,requestKey:body.requestKey,inputHash});
    if(!reserved.created)return officeResponse({action:reserved.action},reserved.action.status==='SUCCEEDED'?200:409);
    submitted={userId:user.id,id:reserved.action.id};
    const result=await executeOfficeGbpAction(user,prepared,req);
    if(result.status<200||result.status>=300) {
      const message='The provider outcome could not be confirmed. Check the listing, review, or post in Google profiles before submitting anything again.';
      const action=await finishOfficeAction(user.id,reserved.action.id,'UNKNOWN',message);
      return officeResponse({action,error:message},409);
    }
    const data=result.result&&typeof result.result==='object'?result.result as Record<string,unknown>:{};
    const message=data.sent===false?'The reply was saved as a draft for review in Google profiles.':draft.kind==='description'?'The profile update was submitted. Google profiles shows whether the requested text is live.':draft.kind==='review_reply'?'The reply was submitted to Google. Its moderation and publication status is available in Google profiles.':'The post was submitted to Google. Check its publication status in the posting calendar.';
    const action=await finishOfficeAction(user.id,reserved.action.id,'SUCCEEDED',message);
    return officeResponse({action});
  }catch(error){
    if(submitted) {
      // A failure can occur after Google accepted the change, including while saving its
      // receipt. Preserve uncertainty after reservation and never authorize re-delivery.
      const message=error instanceof InputError
        ? error.message+' This action will not be repeated. Check Google profiles before creating another assignment.'
        : 'The provider outcome could not be confirmed. Check Google profiles before submitting again.';
      const action=await finishOfficeAction(submitted.userId,submitted.id,'UNKNOWN',message).catch(()=>null);
      return officeResponse({error:message,...(action?{action}:{})},409);
    }
    return errorResponse(error);
  }
}
