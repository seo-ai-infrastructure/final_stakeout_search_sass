import { db } from '@stakeout/db';
import { signedRead, r2, bucket } from '@stakeout/core/r2';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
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
    const pinId=new URL(req.url).searchParams.get('pinId');
    if(pinId&&!SAFE_ID.test(pinId))throw new InputError('Invalid point.',400);
    const pin=pinId?scan?.pins.find(p=>p.id===pinId):scan?.pins.length===1?scan.pins[0]:undefined;
    const progress=(pin?.insights as {conversation?:{progress?:{attemptId?:string;artifacts?:ConversationReceipt[]}}}|null)?.conversation?.progress;
    if(!pin||!progress?.attemptId||!SAFE_ID.test(progress.attemptId))throw new InputError('Artifact unavailable.',404);
    const key='scans/'+scanId+'/conversation/'+pin.id+'/'+progress.attemptId+'/artifacts/'+name;
    const receipt=progress.artifacts?.find(a=>a.name===name&&a.key===key);
    if(!receipt)throw new InputError('Artifact unavailable.',404);
    if(new URL(req.url).searchParams.get('preview')==='1'){
      if(!/^t0[1-4]\.copy_candidate\.txt$/.test(name)||receipt.bytes<=0||receipt.bytes>4*1024*1024)
        throw new InputError('Only validated clipboard candidate text can be previewed.',400);
      const object=await r2().send(new GetObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(10000)});
      if(object.ContentLength!==receipt.bytes||!object.Body)throw new InputError('Artifact length mismatch.',409);
      const bytes=Buffer.from(await object.Body.transformToByteArray());
      if(bytes.length!==receipt.bytes||createHash('sha256').update(bytes).digest('hex')!==receipt.sha256)
        throw new InputError('Artifact fingerprint mismatch.',409);
      return Response.json({name,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
    }
    return new Response(null,{status:302,headers:{Location:await signedRead(key),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }catch(e){return errorResponse(e);}
}
