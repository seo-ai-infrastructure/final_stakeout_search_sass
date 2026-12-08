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
  pins: { id: string; status: string; lat: number; lng: number; city: string; stateCode: string; lastError: string | null;
    insights?: { conversation?: { prompts?: string[]; progress?: ConversationReportProgress } } | null }[];
};
export const TURN_STATES: Record<string,string> = {
  NOT_OBSERVED: 'Not observed', SUBMITTED: 'Submitted', CANDIDATE_UNVERIFIED: 'Candidate saved',
  CAPTURE_NOT_CONFIRMED: 'Capture incomplete', UNKNOWN: 'Unknown',
};
export const reportOpen = (status?: string) => ['QUEUED','RUNNING','SCHEDULED','PENDING'].includes(status ?? '');
export function reportTurns(report: ConversationReport | null) {
  const c = report?.pins[0]?.insights?.conversation;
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
export function evidenceCounts(report: ConversationReport | null) {
  const p = report?.pins[0]?.insights?.conversation?.progress;
  const a = p?.artifacts ?? [];
  const turns = reportTurns(report);
  return {
    submitted: turns.filter(t => t.submittedAt !== null).length,
    candidates: turns.filter(t => t.state === 'CANDIDATE_UNVERIFIED' && a.some(x => x.name === 't0'+t.turn+'.copy_candidate.txt')).length,
    matchedPrompts: turns.filter(t=>t.exactPromptMatch===true).length,
    screenshots: a.filter(x=>x.contentType==='image/png').length,
    xml: a.filter(x=>x.contentType==='application/xml').length,
    videos: a.filter(x=>x.contentType==='video/mp4').length,
    files: a.length,
    errors: p?.errors.length ?? 0,
  };
}
/** Never compare an unrelated target, location or question chain as a matched retest. */
export function compareConversationReports(current: ConversationReport, previous: ConversationReport) {
  const a=current.pins[0],b=previous.pins[0],turns=reportTurns(current),prior=reportTurns(previous);
  const reasons:string[]=[];
  if(current.id===previous.id)reasons.push('Choose a different run.');
  if(current.targetBusiness.trim().toLowerCase()!==previous.targetBusiness.trim().toLowerCase())reasons.push('Tracked business differs.');
  if(!a||!b||a.lat!==b.lat||a.lng!==b.lng)reasons.push('Coordinates differ.');
  if(turns.some((t,i)=>!t.prompt || t.prompt!==prior[i].prompt))reasons.push('Question chain differs or is unavailable.');
  if(reportOpen(current.status)||reportOpen(previous.status))reasons.push('Both runs must be terminal.');
  return { comparable:reasons.length===0, reasons, current:evidenceCounts(current), previous:evidenceCounts(previous), semanticComparison:null };
}
