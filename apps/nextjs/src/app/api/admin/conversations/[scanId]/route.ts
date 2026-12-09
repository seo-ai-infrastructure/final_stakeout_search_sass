import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const dynamic='force-dynamic';
export async function GET(_:Request,c:{params:Promise<{scanId:string}>}){
  try{
    const u=await getAuthenticatedUser();
    if(u.role!=='ADMIN')throw new InputError('Admins only.',403);
    const {scanId}=await c.params;
    const scan=await db.gridScan.findFirst({where:{id:scanId,userId:u.id,targetType:CONVERSATION_SURFACE},
      select:{id:true,keyword:true,targetBusiness:true,status:true,createdAt:true,centerLat:true,centerLng:true,totalPins:true,pins:{orderBy:[{rowIdx:'asc'},{colIdx:'asc'}],select:{id:true,rowIdx:true,colIdx:true,status:true,lat:true,lng:true,city:true,stateCode:true,assignedDeviceId:true,startedAt:true,insights:true,lastError:true}}}});
    if(!scan)throw new InputError('Conversation unavailable.',404);
    return Response.json(scan,{headers:{'Cache-Control':'no-store'}});
  }catch(e){return errorResponse(e);}
}
