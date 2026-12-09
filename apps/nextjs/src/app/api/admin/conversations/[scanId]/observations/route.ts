import { db } from '@stakeout/db';
import { readConversationReceipt } from '@/lib/conversationReceipt';
import { CONVERSATION_SURFACE, FINAL_XML_NAME, FINAL_XML_VERSION, TURN_IDS, type ConversationReceipt, type ConversationTurn } from '@stakeout/core/conversationCapture';
import { analyzeCandidate, observeFinalXmlReply, phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { FINAL_XML_BYTE_LIMIT, readFinalConversationXml } from '@stakeout/core/conversationFinalXml';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const dynamic = 'force-dynamic';
export const maxDuration = 90;
type Progress = { templateVersion?:string; attemptId?:string; turns?:ConversationTurn[]; artifacts?:ConversationReceipt[] };

function missing(pinId:string, turn:number, reason:string, sha256:string|null=null): CandidateObservation {
  return {pinId,turn,state:'UNAVAILABLE',reason,sha256,mentions:null,openingMentions:null,links:null};
}
async function finalObservations(scanId:string,pinId:string,p:Progress,names:string[]):Promise<CandidateObservation[]> {
  const file = p.artifacts?.find(f=>f.name===FINAL_XML_NAME && f.contentType==='application/xml');
  const turns = TURN_IDS.map(id=>p.turns?.find(t=>t.turn===id));
  if (!file) return turns.map((_,i)=>missing(pinId,i+1,'Final XML has not been received'));
  try {
    const xml = await readConversationReceipt(scanId,pinId,p.attemptId,file,FINAL_XML_BYTE_LIMIT);
    const rows = readFinalConversationXml(xml,turns.map(t=>t?.prompt??''));
    return rows.map((row,i) => observeFinalXmlReply(pinId,i+1,turns[i],row,file.sha256,names));
  } catch { return turns.map((_,i)=>missing(pinId,i+1,'Could not verify or read final XML',file.sha256)); }
}

export async function POST(req:Request,c:{params:Promise<{scanId:string}>}){
  try{
    const u=await getAuthenticatedUser();
    if(u.role!=='ADMIN')throw new InputError('Admins only.',403);
    const {scanId}=await c.params;
    const b=await req.json();
    if(!Array.isArray(b?.watchlist)||b.watchlist.length>7||b.watchlist.some((n:unknown)=>typeof n!=='string'||n.length>100||!phraseKey(n)))throw new InputError('Enter up to seven competitor names.');
    const scan=await db.gridScan.findFirst({where:{id:scanId,userId:u.id,targetType:CONVERSATION_SURFACE},select:{targetBusiness:true,pins:{orderBy:[{rowIdx:'asc'},{colIdx:'asc'}],select:{id:true,insights:true}}}});
    if(!scan||scan.pins.length>16)throw new InputError('Conversation unavailable.',404);
    const names:string[]=[scan.targetBusiness,...b.watchlist.map((s:string)=>s.trim())].filter((name,i,all)=>all.findIndex(x=>phraseKey(x)===phraseKey(name))===i);
    const jobs: (()=>Promise<CandidateObservation[]>)[]=[];
    for (const pin of scan.pins) {
      const p=(pin.insights as {conversation?:{progress?:Progress}}|null)?.conversation?.progress;
      if(p?.templateVersion===FINAL_XML_VERSION) {
        // One bounded object read serves all four turns on this point.
        jobs.push(()=>finalObservations(scanId,pin.id,p,names));
        continue;
      }
      for(const [index,id] of TURN_IDS.entries()) jobs.push(async()=>{
        const turn=index+1,files=p?.artifacts??[],record=p?.turns?.find(t=>t.turn===id),receipt=files.find(f=>f.name===id+'.copy_candidate.txt');
        const unavailable=(reason:string)=>[missing(pin.id,turn,reason,receipt?.sha256??null)];
        if(!receipt||!record?.submittedAt||record.exactPromptMatch!==true||record.state!=='CANDIDATE_UNVERIFIED')return unavailable('No matched submitted candidate');
        if(record.candidateReview!=='UNVERIFIED_CLIPBOARD_CANDIDATE')return unavailable('Candidate needs review');
        if(!files.some(x=>x.name.startsWith(id+'_')&&x.name.endsWith('_turn_complete.xml')))return unavailable('No turn-completion UI XML');
        try {
          const text=await readConversationReceipt(scanId,pin.id,p?.attemptId,receipt,262144);
          if(!text.trim())return unavailable('Empty candidate');
          return [{pinId:pin.id,turn,state:'READABLE_CANDIDATE',reason:null,sha256:receipt.sha256,...analyzeCandidate(text,names)}];
        }catch{return unavailable('Receipt read failed');}
      });
    }
    const observations:CandidateObservation[]=[];
    for(let i=0;i<jobs.length;i+=8){
      const batch=await Promise.all(jobs.slice(i,i+8).map(job=>job()));
      observations.push(...batch.flat());
    }
    return Response.json({names,observations,generatedAt:new Date().toISOString()},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
  }catch(e){return errorResponse(e);}
}
