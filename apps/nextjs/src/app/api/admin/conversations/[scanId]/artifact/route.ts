import { db } from '@stakeout/db';
import { signedRead } from '@stakeout/core/r2';
import { readConversationReceipt } from '@/lib/conversationReceipt';
import { FINAL_XML_BYTE_LIMIT } from '@stakeout/core/conversationFinalXml';
import { CONVERSATION_SURFACE, ARTIFACT_NAME, SAFE_ID } from '@stakeout/core/conversationCapture';
import { findConversationManifest, type StoredConversationCaptures } from '@/lib/conversationReport';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const dynamic='force-dynamic';
export async function GET(req:Request,c:{params:Promise<{scanId:string}>}){
  try{
    const u=await getAuthenticatedUser();
    if(u.role!=='ADMIN')throw new InputError('Admins only.',403);
    const {scanId}=await c.params;
    const params=new URL(req.url).searchParams;
    const name=params.get('name')??'';
    if(!ARTIFACT_NAME.test(name))throw new InputError('Invalid artifact.',400);
    const scan=await db.gridScan.findFirst({where:{id:scanId,userId:u.id,targetType:CONVERSATION_SURFACE},select:{pins:{select:{id:true,insights:true}}}});
    const pinId=params.get('pinId');
    if(pinId&&!SAFE_ID.test(pinId))throw new InputError('Invalid point.',400);
    const pin=pinId?scan?.pins.find(p=>p.id===pinId):scan?.pins.length===1?scan.pins[0]:undefined;
    const expectedHash=params.get('sha256');
    const progress=findConversationManifest(pin?.insights as StoredConversationCaptures|null,params.get('attempt'),name,expectedHash);
    if(!pin||!progress?.attemptId||!SAFE_ID.test(progress.attemptId))throw new InputError('Artifact unavailable.',404);
    const key='scans/'+scanId+'/conversation/'+pin.id+'/'+progress.attemptId+'/artifacts/'+name;
    const receipt=progress.artifacts?.find(a=>a.name===name&&a.key===key);
    if(!receipt)throw new InputError('Artifact unavailable.',404);
    if(expectedHash!==null && expectedHash!==receipt.sha256)throw new InputError('This receipt changed. Refresh the report.',409);
    if(name.endsWith('.xml')){
      const text=await readConversationReceipt(scanId,pin.id,progress.attemptId,receipt,FINAL_XML_BYTE_LIMIT);
      return new Response(text,{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'inline; filename="'+name+'"',
        'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
    }
    if(params.get('preview')==='1'){
      if(!/^t0[1-4]\.copy_candidate\.txt$/.test(name))throw new InputError('Only validated clipboard candidate text can be previewed.',400);
      const text=await readConversationReceipt(scanId,pin.id,progress.attemptId,receipt,4*1024*1024);
      return Response.json({name,text},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
    }
    return new Response(null,{status:302,headers:{Location:await signedRead(key),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }catch(e){return errorResponse(e);}
}
