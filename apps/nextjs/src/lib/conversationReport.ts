import { ARTIFACT_NAME, FINAL_XML_NAME, SAFE_ID, TURN_IDS, artifactType, type ConversationReceipt, type ConversationTurn } from '@stakeout/core/conversationCapture';
import { CONVERSATION_RERUN_PENDING } from '@stakeout/core/rerun';

export function conversationReportPinStatus(status:string) {
  return status === CONVERSATION_RERUN_PENDING ? 'PENDING' : status;
}

export type ConversationReportReceipt = Omit<ConversationReceipt, 'key'>;
export type PreviousConversationCapture = {attemptId:string; archivedAt:string; artifacts:ConversationReportReceipt[]};
export type ConversationReportProgress = {
  session: string;
  templateVersion?: string;
  turns: ConversationTurn[];
  artifacts: ConversationReportReceipt[];
  errorCount?: number;
  errors?: { file: string; reason: string }[];
  attemptId?: string;
  recordingTerminal?: { reason: string; completed: number; failed: number } | null;
  sessionTerminal?: {at:string;state:string} | null;
  deviceMetaStored?: boolean;
};
export type ConversationScanSummary = { id: string; keyword: string; status: string; createdAt: string };
export type ConversationReport = ConversationScanSummary & {
  targetBusiness: string;
  centerLat?:number;centerLng?:number;totalPins?:number;
  pins: { id: string; rowIdx?:number;colIdx?:number;status: string; lat: number; lng: number; city: string; stateCode: string;
    insights?: { conversation?: { prompts?: string[]; templateVersion?: string; progress?: ConversationReportProgress; previousCaptures?:PreviousConversationCapture[] } } | null }[];
};
export const TURN_STATES: Record<string,string> = {
  REPLY_OBSERVED: 'Reply observed', REPLY_ARCHIVED: 'Reply retained in final XML', NOT_OBSERVED: 'Not observed', SUBMITTED: 'Submitted', CANDIDATE_UNVERIFIED: 'Candidate saved',
  CAPTURE_NOT_CONFIRMED: 'Capture incomplete', UNKNOWN: 'Unknown',
};
const timestamp = (v:unknown) => typeof v==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) ? v : null;
const versionLabel = (v:unknown) => typeof v==='string' && /^conversation-google-native-[a-z0-9.-]{1,48}$/i.test(v) ? v : undefined;

function reportReceipts(files:ConversationReportReceipt[]|undefined):ConversationReportReceipt[] {
  return (Array.isArray(files)?files:[]).filter(a =>
    a && ARTIFACT_NAME.test(a.name) && /^[a-f0-9]{64}$/.test(a.sha256) && timestamp(a.at) && Number.isSafeInteger(a.bytes) && a.bytes>0
  ).map(a => ({name:a.name, sha256:a.sha256, at:a.at, bytes:a.bytes, contentType:artifactType(a.name)}));
}

type ReceiptManifest = {attemptId?:string;artifacts?:ConversationReceipt[]};
export type StoredConversationCaptures = {
  conversation?: {progress?:ReceiptManifest};
  conversationReruns?:Record<string,{archivedAt?:string;progress?:ReceiptManifest|null}>;
};

/** Pre-rerun links specified the file and its digest. Keep those receipts reachable after a retry. */
export function findConversationManifest(insights:StoredConversationCaptures|null, attempt:string|null, name?:string, digest?:string|null) {
  const current = insights?.conversation?.progress;
  const history = Object.values(insights?.conversationReruns ?? {});
  if (attempt !== null) {
    if (!SAFE_ID.test(attempt)) return undefined;
    return current?.attemptId === attempt ? current : history.find(item=>item?.progress?.attemptId === attempt)?.progress;
  }
  if (!name || !digest || !/^[a-f0-9]{64}$/.test(digest)) return current;
  const matches = (capture?:ReceiptManifest|null) => capture?.artifacts?.some(file=>file.name===name && file.sha256===digest);
  if (matches(current)) return current;
  return history.find(item=>matches(item?.progress))?.progress ?? current;
}

/** Public report metadata excludes infrastructure details, object paths and raw worker errors. */
export function publicConversationInsights(raw:unknown):ConversationReport['pins'][number]['insights'] {
  const c = (raw as ConversationReport['pins'][number]['insights'])?.conversation;
  if (!c) return null;
  const prompts = Array.isArray(c.prompts) ? c.prompts.slice(0,4).map(p => typeof p==='string'?p:'') : undefined;
  const previousCaptures:PreviousConversationCapture[] = [];
  for(const entry of Object.values((raw as StoredConversationCaptures).conversationReruns ?? {})) {
    const attemptId=entry?.progress?.attemptId, archivedAt=timestamp(entry?.archivedAt);
    if (!attemptId || !SAFE_ID.test(attemptId) || !archivedAt) continue;
    const artifacts=reportReceipts(entry.progress?.artifacts);
    if (artifacts.length) previousCaptures.push({attemptId,archivedAt,artifacts});
  }
  previousCaptures.sort((a,b)=>b.archivedAt.localeCompare(a.archivedAt));
  const conversation = {prompts, templateVersion:versionLabel(c.templateVersion),...(previousCaptures.length?{previousCaptures}:{})};
  const p = c.progress;
  if (!p) return {conversation};
  const turns = (Array.isArray(p.turns)?p.turns:[]).filter(t => t && TURN_IDS.includes(t.turn)).map(t => ({
    turn:t.turn, prompt:typeof t.prompt==='string'?t.prompt:'', state:Object.hasOwn(TURN_STATES,t.state)?t.state:'UNKNOWN' as const,
    submittedAt:timestamp(t.submittedAt), terminalAt:timestamp(t.terminalAt),
    candidateReview:t.candidateReview==='UNVERIFIED_CLIPBOARD_CANDIDATE'?t.candidateReview:null,
    exactPromptMatch:typeof t.exactPromptMatch==='boolean'?t.exactPromptMatch:null,
    recommendations:null, citations:null, contactReadiness:null,
  }));
  const artifacts = reportReceipts(p.artifacts);
  const rt = p.recordingTerminal, st = p.sessionTerminal, endAt = timestamp(st?.at);
  const terminalStates = ['FINAL_XML_SAVED','ALL_CANDIDATES_SAVED_UNVERIFIED','PARTIAL'];
  const recordStates = ['STOPPED','LIMIT','HEARTBEAT_TIMEOUT','RECORDER_ERROR'];
  return {conversation:{...conversation,progress:{
    session:['RUNNING','AWAITING_SUBMISSION','TERMINAL'].includes(p.session)?p.session:'UNKNOWN',
    templateVersion:versionLabel(p.templateVersion), attemptId:p.attemptId && SAFE_ID.test(p.attemptId)?p.attemptId:undefined,
    turns,artifacts,errorCount:Array.isArray(p.errors)?p.errors.length:0,
    sessionTerminal:st && endAt ? {at:endAt,state:terminalStates.includes(st.state)?st.state:'UNKNOWN'} : null,
    recordingTerminal:rt && recordStates.includes(rt.reason) ? {reason:rt.reason,completed:rt.completed,failed:rt.failed} : null,
  }}};
}
export const reportOpen = (status?: string) => ['QUEUED','RUNNING','SCHEDULED','PENDING'].includes(status ?? '');
export function reportTurns(report: ConversationReport | null, pinId?:string) {
  const c = (pinId?report?.pins.find(p=>p.id===pinId):report?.pins[0])?.insights?.conversation;
  return Array.from({ length: 4 }, (_, i) => {
    const t = c?.progress?.turns.find(t => t.turn === 't0'+(i+1));
    return {
      turn: i+1, prompt: t?.prompt ?? c?.prompts?.[i] ?? null,
      state: t?.state ?? 'NOT_OBSERVED', submittedAt: t?.submittedAt ?? null,
      terminalAt: t?.terminalAt ?? null, candidateReview: t?.candidateReview ?? null,
      exactPromptMatch: t?.exactPromptMatch ?? null,
    };
  });
}
export function turnArtifacts(artifacts: ConversationReportReceipt[], turn: number) {
  const prefix = 't0'+turn;
  return artifacts.filter(a => a.name.startsWith(prefix+'.') || a.name.startsWith(prefix+'_'));
}
export function evidenceCounts(report: ConversationReport | null, pinId?:string) {
  const pins=pinId?(report?.pins.filter(p=>p.id===pinId)??[]):(report?.pins??[]);
  const a=pins.flatMap(p=>p.insights?.conversation?.progress?.artifacts??[]);
  const turns=pins.flatMap(p=>reportTurns(report,p.id));
  return {
    submitted: turns.filter(t => t.submittedAt !== null).length,
    repliesArchived: turns.filter(t => t.state === 'REPLY_ARCHIVED').length,
    repliesObserved: turns.filter(t => t.state === 'REPLY_OBSERVED').length,
    finalXml: pins.filter(p=>p.insights?.conversation?.progress?.artifacts?.some(x=>x.name===FINAL_XML_NAME)).length,
    candidates: pins.reduce((n,p)=>n+reportTurns(report,p.id).filter(t=>t.state==='CANDIDATE_UNVERIFIED'&&p.insights?.conversation?.progress?.artifacts.some(x=>x.name==='t0'+t.turn+'.copy_candidate.txt')).length,0),
    matchedPrompts: turns.filter(t=>t.exactPromptMatch===true).length,
    screenshots: a.filter(x=>x.contentType==='image/png').length,
    xml: a.filter(x=>x.contentType==='application/xml').length,
    videos: a.filter(x=>x.contentType==='video/mp4').length,
    files: a.length,
    errors: pins.reduce((n,p)=>n+(p.insights?.conversation?.progress?.errorCount??p.insights?.conversation?.progress?.errors?.length??0),0),
  };
}
/** Coverage always uses the entire requested grid, including points with no receipts. */
export function turnCoverage(report: ConversationReport | null) {
  return Array.from({length:4},(_,i)=>{
    const rows=(report?.pins??[]).map(p=>({turn:reportTurns(report,p.id)[i],files:p.insights?.conversation?.progress?.artifacts??[]}));
    return {
      turn:i+1,total:report?.totalPins??rows.length,
      submitted:rows.filter(x=>!!x.turn.submittedAt).length,
      repliesArchived: rows.filter(x => x.turn.state === 'REPLY_ARCHIVED').length,
      repliesObserved: rows.filter(x=>x.turn.state==='REPLY_OBSERVED').length,
      candidates:rows.filter(x=>x.turn.state==='CANDIDATE_UNVERIFIED'&&x.files.some(a=>a.name==='t0'+(i+1)+'.copy_candidate.txt')).length,
      completionXml:rows.filter(x=>x.files.some(a=>a.name.startsWith('t0'+(i+1)+'_')&&a.name.endsWith('_turn_complete.xml'))).length,
    };
  });
}
/** Candidate analytics refresh only when a receipt or its eligibility changes. */
export function observationFingerprint(report: ConversationReport | null) {
  return JSON.stringify([report?.id,report?.targetBusiness,report?.status,...(report?.pins??[]).map(p=>{
    const progress=p.insights?.conversation?.progress;
    const files=progress?.artifacts??[];
    const archive=files.find(a=>a.name===FINAL_XML_NAME);
    if(archive) return [p.id, p.status, progress?.attemptId, archive.sha256, archive.bytes, archive.at,
      progress?.session, progress?.sessionTerminal, progress?.recordingTerminal,
      files.filter(a=>a.contentType==='video/mp4'||/^t0[1-4]\.prompt\.txt$/.test(a.name)).map(a=>[a.name,a.sha256,a.bytes,a.at]),
      reportTurns(report,p.id).map(t=>[t.prompt,t.state,t.submittedAt,t.terminalAt,t.exactPromptMatch])];
    return [p.id,reportTurns(report,p.id).map(t=>{
      const prefix='t0'+t.turn,candidate=files.find(a=>a.name===prefix+'.copy_candidate.txt');
      if(!candidate)return [null];
      const completionXml=files.find(a=>a.name.startsWith(prefix+'_')&&a.name.endsWith('_turn_complete.xml'));
      return [t.state,t.exactPromptMatch,t.candidateReview,t.submittedAt,candidate.sha256,completionXml?.sha256??null];
    })];
  })]);
}
/** Never compare an unrelated target, location or question chain as a matched retest. */
export function compareConversationReports(current: ConversationReport, previous: ConversationReport) {
  const a=current.pins[0],b=previous.pins[0],turns=reportTurns(current),prior=reportTurns(previous);
  const reasons:string[]=[];
  if(current.id===previous.id)reasons.push('Choose a different run.');
  if(current.targetBusiness.trim().toLowerCase()!==previous.targetBusiness.trim().toLowerCase())reasons.push('Tracked business differs.');
  const coordinateKey=(r:ConversationReport)=>r.pins.map(p=>String(p.lat)+','+String(p.lng)).sort().join('|');
  if(!a||!b||current.pins.length!==previous.pins.length||coordinateKey(current)!==coordinateKey(previous))reasons.push('Coordinates differ.');
  if(current.pins.some(p=>reportTurns(current,p.id).some((t,i)=>!t.prompt||t.prompt!==turns[i].prompt))||previous.pins.some(p=>reportTurns(previous,p.id).some((t,i)=>!t.prompt||t.prompt!==prior[i].prompt)))reasons.push('Point question chains differ.');
  if(turns.some((t,i)=>!t.prompt || t.prompt!==prior[i].prompt))reasons.push('Question chain differs or is unavailable.');
  if(reportOpen(current.status)||reportOpen(previous.status))reasons.push('Both runs must be terminal.');
  return { comparable:reasons.length===0, reasons, current:evidenceCounts(current), previous:evidenceCounts(previous), semanticComparison:null };
}
