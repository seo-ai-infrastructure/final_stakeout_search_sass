import { db } from '@stakeout/db';
import { signedRead } from '@stakeout/core/r2';
import { CONVERSATION_SURFACE, ARTIFACT_NAME, SAFE_ID, type ConversationReceipt } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const dynamic='force-dynamic';
export async function GET(req:Request,c:{params:Promise<{scanId:string}>}){
  try{
    const u=await getAuthenticatedUser();
    if(u.role!=='ADMIN')throw new InputError('Admins only.',403);
    const {scanId}=await c.params;
    const name=new URL(req.url).searchParams.get('name')??'';
    if(!ARTIFACT_NAME.test(name))throw new InputError('Invalid artifact.',400);
    const scan=await db.gridScan.findFirst({where:{id:scanId,userId:u.id,targetType:CONVERSATION_SURFACE},select:{pins:{select:{id:true,insights:true}}}});
    const pin=scan?.pins[0];
    const progress=(pin?.insights as {conversation?:{progress?:{attemptId?:string;artifacts?:ConversationReceipt[]}}}|null)?.conversation?.progress;
    if(!pin||!progress?.attemptId||!SAFE_ID.test(progress.attemptId))throw new InputError('Artifact unavailable.',404);
    const key='scans/'+scanId+'/conversation/'+pin.id+'/'+progress.attemptId+'/artifacts/'+name;
    if(!progress.artifacts?.some(a=>a.name===name&&a.key===key))throw new InputError('Artifact unavailable.',404);
    return new Response(null,{status:302,headers:{Location:await signedRead(key),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }catch(e){return errorResponse(e);}
}
