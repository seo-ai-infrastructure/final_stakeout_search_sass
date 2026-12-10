import { FINAL_XML_NAME, FINAL_XML_VERSION, TURN_IDS, type ConversationReceipt, type ConversationTurn } from '@stakeout/core/conversationCapture';
import { analyzeCandidate, knownConversationProviders, observeFinalXmlReply, phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { FINAL_XML_BYTE_LIMIT, readFinalConversationXml } from '@stakeout/core/conversationFinalXml';
import { InputError } from '@stakeout/core/grid';
import type { InvestigatorScan } from './conversationScanAccess';
import { applyAbsenceReview } from './conversationAbsenceReview';
import { readConversationReceipt } from './conversationReceipt';

type Progress = { templateVersion?:string; attemptId?:string; turns?:ConversationTurn[]; artifacts?:ConversationReceipt[] };

function missing(pinId:string, turn:number, reason:string, sha256:string|null=null): CandidateObservation {
  return {pinId,turn,state:'UNAVAILABLE',reason,sha256,mentions:null,openingMentions:null,links:null};
}
async function finalObservations(scan:InvestigatorScan,pin:InvestigatorScan['pins'][number],p:Progress,names:string[],read:typeof readConversationReceipt):Promise<CandidateObservation[]> {
  const scanId=scan.id, pinId=pin.id;
  const file = p.artifacts?.find(f=>f.name===FINAL_XML_NAME && f.contentType==='application/xml');
  const turns = TURN_IDS.map(id=>p.turns?.find(t=>t.turn===id));
  if (!file) return turns.map((_,i)=>missing(pinId,i+1,'Final XML has not been received'));
  let xml:string;
  try {
    xml=await read(scanId,pinId,p.attemptId,file,FINAL_XML_BYTE_LIMIT);
  } catch {
    return turns.map((_,i)=>({...missing(pinId,i+1,'The final XML receipt could not be read or verified.',file.sha256),
      readError:'RECEIPT_READ_FAILED',finalXml:{name:FINAL_XML_NAME,sha256:file.sha256,excerpt:null}}));
  }
  try {
    const rows = readFinalConversationXml(xml,turns.map(t=>t?.prompt??''));
    const confirmed=rows.filter((row,i)=>row.bounded && turns[i]?.submittedAt && turns[i]?.exactPromptMatch===true);
    const providers=knownConversationProviders(confirmed,names[0] ?? '');
    return rows.map((row,i) => applyAbsenceReview(scan,pin,observeFinalXmlReply(pinId,i+1,turns[i],row,file.sha256,names,providers),row));
  } catch { return turns.map((_,i)=>missing(pinId,i+1,'The final XML could not be interpreted.',file.sha256)); }
}

export function evidenceWatchlist(body:unknown):string[] {
  const b=body as {watchlist?:unknown}|null;
    if(!Array.isArray(b?.watchlist)||b.watchlist.length>7||b.watchlist.some((n:unknown)=>typeof n!=='string'||n.length>100||!phraseKey(n)))throw new InputError('Enter up to seven competitor names.');
  return b.watchlist.map((s:string)=>s.trim());
}

export async function readConversationObservations(scan:InvestigatorScan,watchlist:string[],signal?:AbortSignal,read=readConversationReceipt){
    const scanId=scan.id;
    const names:string[]=[scan.targetBusiness,...watchlist].filter((name,i,all)=>all.findIndex(x=>phraseKey(x)===phraseKey(name))===i);
    const jobs: (()=>Promise<CandidateObservation[]>)[]=[];
    for (const pin of scan.pins) {
      const p=(pin.insights as {conversation?:{progress?:Progress}}|null)?.conversation?.progress;
      if(p?.templateVersion===FINAL_XML_VERSION) {
        // One bounded object read serves all four turns on this point.
        jobs.push(()=>finalObservations(scan,pin,p,names,read));
        continue;
      }
      for(const [index,id] of TURN_IDS.entries()) jobs.push(async()=>{
        const turn=index+1,files=p?.artifacts??[],record=p?.turns?.find(t=>t.turn===id),receipt=files.find(f=>f.name===id+'.copy_candidate.txt');
        const unavailable=(reason:string)=>[missing(pin.id,turn,reason,receipt?.sha256??null)];
        if(!receipt||!record?.submittedAt||record.exactPromptMatch!==true||record.state!=='CANDIDATE_UNVERIFIED')return unavailable('No matched submitted candidate');
        if(record.candidateReview!=='UNVERIFIED_CLIPBOARD_CANDIDATE')return unavailable('Candidate needs review');
        if(!files.some(x=>x.name.startsWith(id+'_')&&x.name.endsWith('_turn_complete.xml')))return unavailable('No turn-completion UI XML');
        try {
          const text=await read(scanId,pin.id,p?.attemptId,receipt,262144);
          if(!text.trim())return unavailable('Empty candidate');
          return [{pinId:pin.id,turn,state:'READABLE_CANDIDATE',reason:null,sha256:receipt.sha256,...analyzeCandidate(text,names)}];
        }catch{return [{...missing(pin.id,turn,'The saved text receipt could not be read or verified.',receipt.sha256),
          readError:'RECEIPT_READ_FAILED'}];}
      });
    }
    const observations:CandidateObservation[]=[];
    for(let i=0;i<jobs.length;i+=8){
      signal?.throwIfAborted();
      const batch=await Promise.all(jobs.slice(i,i+8).map(job=>job()));
      observations.push(...batch.flat());
    }
    const failedFiles=new Set(observations.filter(o=>o.readError).map(o=>
      o.pinId+':'+(o.finalXml?.name??'t0'+o.turn+'.copy_candidate.txt')));
    return {names,observations,readFailureCount:failedFiles.size,generatedAt:new Date().toISOString()};
}
