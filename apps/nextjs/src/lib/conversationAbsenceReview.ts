import { createHash } from 'node:crypto';
import { canCleanFinalXmlCapture, FINAL_XML_NAME, SAFE_ID, TURN_IDS, type ConversationReceipt } from '@stakeout/core/conversationCapture';
import type { FinalXmlReply } from '@stakeout/core/conversationFinalXml';
import { literalMention, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { businessKey, sameBusinessName } from '@stakeout/core/locations';
import { InputError } from '@stakeout/core/grid';
import { conversationFinished } from './conversationInvestigatorStatus';
import type { InvestigatorScan } from './conversationScanAccess';

const digest = /^[a-f0-9]{64}$/;
type Point = InvestigatorScan['pins'][number];
export type AbsenceReviewInput = {pinId:string; turn:number; action:'confirm'|'clear'; evidenceKey:string};

export function parseAbsenceReview(raw:unknown): AbsenceReviewInput {
  const input = raw as Partial<AbsenceReviewInput> | null;
  if (!input || typeof input.pinId !== 'string' || !SAFE_ID.test(input.pinId) ||
      !Number.isInteger(input.turn) || input.turn! < 1 || input.turn! > TURN_IDS.length ||
      (input.action !== 'confirm' && input.action !== 'clear') ||
      typeof input.evidenceKey !== 'string' || !digest.test(input.evidenceKey))
    throw new InputError('Invalid turn review.',400);
  return {pinId:input.pinId, turn:input.turn!, action:input.action, evidenceKey:input.evidenceKey};
}

/** Skip ambiguous matches too: a reviewer cannot override an identifiable target in a retained card or answer. */
function hasTargetSignal(reply:FinalXmlReply, target:string) {
  const entities = [...reply.placeCards ?? [], ...reply.unrankedPlaceCards ?? [], ...reply.linkedProviders ?? [],
    ...(reply.orderedLists ?? []).flat()].map(entry=>entry.name);
  return [...entities, ...reply.providerListNames ?? []].some(name=>sameBusinessName(name,target))
    || reply.passages.some(text=>literalMention(text,target) || literalMention(text,businessKey(target)));
}

function receiptValid(file:ConversationReceipt, prefix:string, mediaType:string, maxSize:number) {
  return file.contentType === mediaType && file.key === prefix + file.name && digest.test(file.sha256) &&
    Number.isSafeInteger(file.bytes) && file.bytes > 0 && file.bytes <= maxSize;
}

/** Bind an administrator's review to exactly the scan, question and original recordings they inspected. */
export function applyAbsenceReview(scan:InvestigatorScan, point:Point, row:CandidateObservation, reply:FinalXmlReply):CandidateObservation {
  const p = point.insights?.conversation?.progress;
  const turnId = TURN_IDS[row.turn-1];
  if (!p || !turnId || !scan.userId || !SAFE_ID.test(scan.userId) || !scan.targetBusiness?.trim() || !conversationFinished(scan.status) || point.status !== 'COMPLETED' ||
      !canCleanFinalXmlCapture(p) || !p.attemptId || ![scan.id,point.id,p.attemptId].every(id=>SAFE_ID.test(id)) ||
      row.pinId !== point.id || row.state !== 'XML_REPLY' || !row.finalXml?.excerpt || row.mentions?.[0] !== null ||
      row.rank !== undefined || !reply.bounded || hasTargetSignal(reply,scan.targetBusiness)) return row;

  const submissions = p.turns.filter(t=>t.turn===turnId);
  const turn = submissions[0];
  if (submissions.length !== 1 || !turn.prompt?.trim() || !turn.submittedAt || turn.exactPromptMatch !== true) return row;

  const prefix = 'scans/'+scan.id+'/conversation/'+point.id+'/'+p.attemptId+'/artifacts/';
  const files = p.artifacts;
  const archives = files.filter(file=>file.name===FINAL_XML_NAME);
  const prompts = files.filter(file=>file.name===turnId+'.prompt.txt');
  const videos = files.filter(file=>file.contentType==='video/mp4' || /^video_.*\.mp4$/.test(file.name))
    .sort((a,b)=>a.name.localeCompare(b.name));
  if (archives.length !== 1 || prompts.length !== 1 ||
      !receiptValid(archives[0],prefix,'application/xml',4*1024*1024) ||
      !receiptValid(prompts[0],prefix,'text/plain; charset=utf-8',4*1024*1024) ||
      row.sha256 !== archives[0].sha256 || row.finalXml.sha256 !== row.sha256 ||
      !videos.length || videos.some((file,i)=>file.name !== 'video_'+String(i+1).padStart(3,'0')+'.mp4' ||
        !receiptValid(file,prefix,'video/mp4',40*1024*1024))) return row;

  const evidenceKey = createHash('sha256').update(JSON.stringify([
    'conversation-absence-review-v1',scan.userId,scan.id,scan.targetBusiness,point.id,p.attemptId,turnId,turn.prompt,turn.submittedAt,
    [archives[0],prompts[0],...videos].map(file=>[file.name,file.sha256,file.bytes]),
  ])).digest('hex');
  const review = point.insights?.conversationAbsenceReviews?.[turnId];
  const verified = review?.evidenceKey === evidenceKey && review.reviewedBy === scan.userId &&
    typeof review.reviewedAt === 'string' && Number.isFinite(Date.parse(review.reviewedAt));
  return {...row, absenceReviewKey:evidenceKey, ...(verified ? {targetAbsenceVerified:true} : {})};
}
