import type { ConversationReceipt, ConversationTurn } from '@stakeout/core/conversationCapture';

export type ConversationReportProgress = {
  session: string;
  turns: ConversationTurn[];
  artifacts: ConversationReceipt[];
  errors: { file: string; reason: string }[];
  attemptId?: string;
  recordingTerminal?: { reason: string; completed: number; failed: number } | null;
  sessionTerminal?: {at:string;state:string} | null;
  deviceMetaStored?: boolean;
};
export type ConversationScanSummary = { id: string; keyword: string; status: string; createdAt: string };
export type ConversationReport = ConversationScanSummary & {
  targetBusiness: string;
  centerLat?:number;centerLng?:number;totalPins?:number;
  pins: { id: string; rowIdx?:number;colIdx?:number;status: string; lat: number; lng: number; city: string; stateCode: string; lastError: string | null; assignedDeviceId?: string | null; deviceName?: string | null;
    insights?: { conversation?: { prompts?: string[]; progress?: ConversationReportProgress } } | null }[];
};
export const TURN_STATES: Record<string,string> = {
  NOT_OBSERVED: 'Not observed', SUBMITTED: 'Submitted', CANDIDATE_UNVERIFIED: 'Candidate saved',
  CAPTURE_NOT_CONFIRMED: 'Capture incomplete', UNKNOWN: 'Unknown',
};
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
export function turnArtifacts(artifacts: ConversationReceipt[], turn: number) {
  const prefix = 't0'+turn;
  return artifacts.filter(a => a.name.startsWith(prefix+'.') || a.name.startsWith(prefix+'_'));
}
export function evidenceCounts(report: ConversationReport | null, pinId?:string) {
  const pins=pinId?(report?.pins.filter(p=>p.id===pinId)??[]):(report?.pins??[]);
  const a=pins.flatMap(p=>p.insights?.conversation?.progress?.artifacts??[]);
  const turns=pins.flatMap(p=>reportTurns(report,p.id));
  return {
    submitted: turns.filter(t => t.submittedAt !== null).length,
    candidates: pins.reduce((n,p)=>n+reportTurns(report,p.id).filter(t=>t.state==='CANDIDATE_UNVERIFIED'&&p.insights?.conversation?.progress?.artifacts.some(x=>x.name==='t0'+t.turn+'.copy_candidate.txt')).length,0),
    matchedPrompts: turns.filter(t=>t.exactPromptMatch===true).length,
    screenshots: a.filter(x=>x.contentType==='image/png').length,
    xml: a.filter(x=>x.contentType==='application/xml').length,
    videos: a.filter(x=>x.contentType==='video/mp4').length,
    files: a.length,
    errors: pins.reduce((n,p)=>n+(p.insights?.conversation?.progress?.errors.length??0),0),
  };
}
/** Coverage always uses the entire requested grid, including points with no receipts. */
export function turnCoverage(report: ConversationReport | null) {
  return Array.from({length:4},(_,i)=>{
    const rows=(report?.pins??[]).map(p=>({turn:reportTurns(report,p.id)[i],files:p.insights?.conversation?.progress?.artifacts??[]}));
    return {
      turn:i+1,total:report?.totalPins??rows.length,
      submitted:rows.filter(x=>!!x.turn.submittedAt).length,
      candidates:rows.filter(x=>x.turn.state==='CANDIDATE_UNVERIFIED'&&x.files.some(a=>a.name==='t0'+(i+1)+'.copy_candidate.txt')).length,
      completionXml:rows.filter(x=>x.files.some(a=>a.name.startsWith('t0'+(i+1)+'_')&&a.name.endsWith('_turn_complete.xml'))).length,
    };
  });
}
/** Candidate analytics refresh only when a receipt or its eligibility changes. */
export function observationFingerprint(report: ConversationReport | null) {
  return JSON.stringify([report?.id,...(report?.pins??[]).map(p=>{
    const files=p.insights?.conversation?.progress?.artifacts??[];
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
