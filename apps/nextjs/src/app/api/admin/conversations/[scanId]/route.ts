import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { conversationReportPinStatus, publicConversationInsights } from '@/lib/conversationReport';
import { errorResponse } from '@/lib/api';
export const dynamic='force-dynamic';
export async function GET(_:Request,c:{params:Promise<{scanId:string}>}){
  try{
    const u=await getAuthenticatedUser();
    if(u.role!=='ADMIN')throw new InputError('Admins only.',403);
    const {scanId}=await c.params;
    const scan=await db.gridScan.findFirst({where:{id:scanId,userId:u.id,targetType:CONVERSATION_SURFACE},
      select:{id:true,keyword:true,targetBusiness:true,status:true,createdAt:true,centerLat:true,centerLng:true,totalPins:true,pins:{orderBy:[{rowIdx:'asc'},{colIdx:'asc'}],select:{id:true,rowIdx:true,colIdx:true,status:true,lat:true,lng:true,city:true,stateCode:true,startedAt:true,insights:true}}}});
    if(!scan)throw new InputError('Conversation unavailable.',404);
    const pins=scan.pins.map(pin=>({...pin,status:conversationReportPinStatus(pin.status),insights:publicConversationInsights(pin.insights)}));
    return Response.json({...scan,pins},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
  }catch(e){return errorResponse(e);}
}
