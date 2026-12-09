import { db } from '@stakeout/db';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { r2,bucket } from '@stakeout/core/r2';
import { CONVERSATION_SURFACE, SAFE_ID, type ConversationReceipt, type ConversationTurn } from '@stakeout/core/conversationCapture';
import { analyzeCandidate, phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const dynamic='force-dynamic';
export const maxDuration=90;
type Progress={attemptId?:string;turns?:ConversationTurn[];artifacts?:ConversationReceipt[]};
export async function POST(req:Request,c:{params:Promise<{scanId:string}>}){
  try{
    const u=await getAuthenticatedUser();
    if(u.role!=='ADMIN')throw new InputError('Admins only.',403);
    const {scanId}=await c.params;
    const b=await req.json();
    if(!Array.isArray(b.watchlist)||b.watchlist.length>7||b.watchlist.some((n:unknown)=>typeof n!=='string'||n.length>100||!phraseKey(n)))throw new InputError('Enter up to seven competitor names.');
    const scan=await db.gridScan.findFirst({where:{id:scanId,userId:u.id,targetType:CONVERSATION_SURFACE},select:{targetBusiness:true,pins:{orderBy:[{rowIdx:'asc'},{colIdx:'asc'}],select:{id:true,insights:true}}}});
    if(!scan||scan.pins.length>16)throw new InputError('Conversation unavailable.',404);
    const names=[scan.targetBusiness,...b.watchlist.map((s:string)=>s.trim())].filter((name,i,all)=>all.findIndex(x=>phraseKey(x)===phraseKey(name))===i);
    const jobs=scan.pins.flatMap(pin=>{
      const progress=(pin.insights as {conversation?:{progress?:Progress}}|null)?.conversation?.progress;
      return Array.from({length:4},(_,i)=>({pinId:pin.id,turn:i+1,progress}));
    });
    async function read(j:typeof jobs[number]):Promise<CandidateObservation>{
      const t='t0'+j.turn,p=j.progress,files=p?.artifacts??[],turn=p?.turns?.find(x=>x.turn===t),receipt=files.find(x=>x.name===t+'.copy_candidate.txt');
      const missing=(reason:string):CandidateObservation=>({pinId:j.pinId,turn:j.turn,state:'UNAVAILABLE',reason,sha256:receipt?.sha256??null,mentions:null,openingMentions:null,links:null});
      if(!receipt||!turn?.submittedAt||turn.exactPromptMatch!==true||turn.state!=='CANDIDATE_UNVERIFIED')return missing('No matched submitted candidate');
      if(turn.candidateReview!=='UNVERIFIED_CLIPBOARD_CANDIDATE')return missing('Candidate needs review');
      if(!files.some(x=>x.name.startsWith(t+'_')&&x.name.endsWith('_turn_complete.xml')))return missing('No turn-completion UI XML');
      if(!p?.attemptId||!SAFE_ID.test(p.attemptId)||!SAFE_ID.test(j.pinId)||!SAFE_ID.test(scanId))return missing('Invalid receipt scope');
      const key='scans/'+scanId+'/conversation/'+j.pinId+'/'+p.attemptId+'/artifacts/'+receipt.name;
      if(receipt.key!==key||!Number.isSafeInteger(receipt.bytes)||receipt.bytes<=0||receipt.bytes>262144)return missing('Receipt scope or size is invalid for analytics');
      try{
        const obj=await r2().send(new GetObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(6000)});
        if(!obj.Body||obj.ContentLength!==receipt.bytes)return missing('Receipt length mismatch');
        const bytes=Buffer.from(await obj.Body.transformToByteArray());
        if(bytes.length!==receipt.bytes||createHash('sha256').update(bytes).digest('hex')!==receipt.sha256)return missing('Receipt checksum mismatch');
        const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
        if(!text.trim())return missing('Empty candidate');
        return {pinId:j.pinId,turn:j.turn,state:'READABLE_CANDIDATE',reason:null,sha256:receipt.sha256,...analyzeCandidate(text,names)};
      }catch{return missing('Receipt read failed');}
    }
    const observations:CandidateObservation[]=[];
    // At most 64 candidates: eight bounded reads at once keeps even a failing
    // object store within the request deadline without opening 64 connections.
    for(let i=0;i<jobs.length;i+=8)observations.push(...await Promise.all(jobs.slice(i,i+8).map(read)));
    return Response.json({names,observations,generatedAt:new Date().toISOString()},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
  }catch(e){return errorResponse(e);}
}
