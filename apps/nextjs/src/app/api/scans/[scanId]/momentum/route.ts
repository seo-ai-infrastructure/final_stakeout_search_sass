import {db} from '@stakeout/db';
import {getAuthenticatedUser} from '@/lib/auth';
import {errorResponse} from '@/lib/api';
import {InputError} from '@stakeout/core/grid';
import {readVisibilityMomentum} from '@stakeout/core/clientKeywordForecastStore';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function GET(_req:Request,c:{params:Promise<{scanId:string}>}){
 try{
  const me=await getAuthenticatedUser(),id=(await c.params).scanId;
  const scan=await db.gridScan.findFirst({where:{id,...(me.role==='ADMIN'?{}:{userId:me.id})},select:{userId:true}});
  if(!scan)throw new InputError('Report unavailable.',404);
  const data=await readVisibilityMomentum(id,scan.userId);
  if(data.status==='not_found')throw new InputError('Report unavailable.',404);
  return Response.json(data,{headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
 }catch(e){return errorResponse(e);}
}
