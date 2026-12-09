import {db} from '@stakeout/db';
import {hostOf} from '@stakeout/core/brandHost';
import {InputError} from '@stakeout/core/grid';
import {brandForShare} from '@/lib/brandShare';
import {errorResponse} from '@/lib/api';
import {readVisibilityMomentum} from '@stakeout/core/clientKeywordForecastStore';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function GET(req:Request,c:{params:Promise<{scanId:string}>}){
 try{
  const token=(await c.params).scanId;
  if(!(await brandForShare(token,hostOf(req.headers))).allowed)throw new InputError('Report unavailable.',404);
  const scan=await db.gridScan.findFirst({where:{shareToken:token},select:{id:true,userId:true}});
  if(!scan)throw new InputError('Report unavailable.',404);
  const data=await readVisibilityMomentum(scan.id,scan.userId,token);
  if(data.status==='not_found'||!(await brandForShare(token,hostOf(req.headers))).allowed)throw new InputError('Report unavailable.',404);
  return Response.json(data,{headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
 }catch(e){return errorResponse(e);}
}
