import type { BranchId, BranchQuote } from '@stakeout/core/conversationBranches';
import type { CandidateObservation, CapturedCompetitorList, ObservedCompetitor } from '@stakeout/core/conversationObservations';
import { phraseKey } from '@stakeout/core/conversationObservations';
import { buildConversationBranchReport, type BranchGroup, type BranchTurnRow } from './conversationBranchReport';
import { captureMatrixStatus, receiptObservation, xmlReadState, type MatrixCaptureStatus } from './conversationCurrentObservation';
import { publicConversationInsights, reportTurns, type ConversationReport } from './conversationReport';
import { isTurnRecommendation, turnRankValue, type TurnRankValue } from './conversationTurnRank';

export type SharedConversationTurn = {
  turn: number;
  prompt: string | null;
  submitted: boolean;
  rank: TurnRankValue;
  matrixStatus: MatrixCaptureStatus;
  rankSource: 'ordered_list' | 'place_cards' | null;
  excerpt: string | null;
  recommendationExcerpt: string | null;
  competitors: ObservedCompetitor[] | null;
  competitorRoster: CapturedCompetitorList | null;
  branch: {
    promptBranches: BranchId[];
    offers: BranchQuote[];
    signals: BranchQuote[];
    nextPrompt: string | null;
    nextBranches: BranchId[];
    overlap: BranchId[];
    comparison: BranchTurnRow['comparison'];
    readable: boolean;
    analyzed: boolean;
  };
};

export type SharedConversationPoint = {
  id: string;
  number: number;
  rowIdx: number | null;
  colIdx: number | null;
  lat: number;
  lng: number;
  city: string;
  stateCode: string;
  status: string;
  turns: SharedConversationTurn[];
};

export type ConversationShareSnapshot = {
  version: 1;
  keyword: string;
  targetBusiness: string;
  createdAt: string;
  status: string;
  points: SharedConversationPoint[];
  branchGroups: BranchGroup[];
  branchTotals: ReturnType<typeof buildConversationBranchReport>['totals'];
};

function statusLabel(value: string) {
  return ['QUEUED', 'RUNNING', 'PENDING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED', 'SCHEDULED'].includes(value) ? value : 'UNKNOWN';
}

function publicBranch(row: BranchTurnRow): SharedConversationTurn['branch'] {
  return {
    promptBranches: [...row.promptBranches],
    offers: row.offers.map(({text, branches}) => ({text, branches: [...branches]})),
    signals: row.signals.map(({text, branches}) => ({text, branches: [...branches]})),
    nextPrompt: row.nextPrompt, nextBranches: [...row.nextBranches], overlap: [...row.overlap], comparison: row.comparison,
    readable: row.evidenceState === 'notAnalyzed' || row.evidenceState === 'ready',
    analyzed: row.evidenceState === 'ready',
  };
}

/** Only presentation fields cross this boundary. Serialize neither an investigator scan nor raw observations. */
export function buildConversationShareSnapshot(scan: ConversationReport, data: {names: string[]; observations: CandidateObservation[]}): ConversationShareSnapshot {
  // Use the same validated turn and receipt manifest as the signed-in report before deriving any outcomes.
  const report = {...scan, pins: scan.pins.map(pin => ({...pin, insights: publicConversationInsights(pin.insights)}))};
  const branches = buildConversationBranchReport(report, data);
  const forTarget = phraseKey(data.names[0] ?? '') === phraseKey(report.targetBusiness);
  const points = report.pins.map((point, index): SharedConversationPoint => {
    const branchesAtPoint = branches.rows.filter(row => row.pinId === point.id);
    const turns = reportTurns(report, point.id).map((step, i): SharedConversationTurn => {
      const observation = receiptObservation(data, point, step.turn);
      const reply = observation?.state === 'XML_REPLY' && !observation.readError ? observation : null;
      const rank = forTarget ? turnRankValue(reply ?? undefined) : null;
      const roster = reply?.competitorRoster;
      return {
        turn: step.turn, prompt: step.prompt, submitted: Boolean(step.submittedAt && step.exactPromptMatch),
        rank, matrixStatus: captureMatrixStatus(xmlReadState(point, observation), step)[0], rankSource: reply?.rankSource ?? null, excerpt: reply?.finalXml?.excerpt ?? null,
        recommendationExcerpt: isTurnRecommendation(rank) ? reply?.recommendation?.excerpt ?? null : null,
        competitors: reply?.competitors?.map(({name, rank, source, excerpt}) => ({name, rank, source, excerpt})) ?? null,
        competitorRoster: roster ? {source: roster.source, names: [...roster.names]} : null,
        branch: publicBranch(branchesAtPoint[i]),
      };
    });
    return {
      id: 'point-' + (index + 1), number: index + 1, rowIdx: point.rowIdx ?? null, colIdx: point.colIdx ?? null,
      lat: point.lat, lng: point.lng, city: point.city, stateCode: point.stateCode,
      status: statusLabel(point.status), turns,
    };
  });
  const {plannedPoints, plannedTurns, submittedTurns, readableXmlTurns, analyzedReplyTurns, analyzedPoints,
    offeredTurns, offeredQuestions, classifiedQuestions, unclassifiedQuestions} = branches.totals;
  return {
    version: 1, keyword: report.keyword, targetBusiness: report.targetBusiness,
    createdAt: report.createdAt, status: statusLabel(report.status), points,
    branchGroups: branches.groups.map(({id, label, gbp, website, proof, promptTurns, signalTurns, offerTurns, replyTurns, replyPoints}) =>
      ({id, label, gbp, website, proof, promptTurns, signalTurns, offerTurns, replyTurns, replyPoints})),
    branchTotals: {plannedPoints, plannedTurns, submittedTurns, readableXmlTurns, analyzedReplyTurns, analyzedPoints,
      offeredTurns, offeredQuestions, classifiedQuestions, unclassifiedQuestions},
  };
}
