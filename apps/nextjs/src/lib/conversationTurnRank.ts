import type { CandidateObservation } from '@stakeout/core/conversationObservations';

type Recommendation = { kind: 'recommendation'; rank: number | null };
export type TurnRankValue = number | Recommendation | 'M' | 'absent' | null;

export function isTurnRecommendation(value: TurnRankValue | undefined): value is Recommendation {
  return value != null && typeof value === 'object' && value.kind === 'recommendation';
}

export function conversationListRank(value: TurnRankValue | undefined): number | null {
  return isTurnRecommendation(value) ? value.rank : typeof value === 'number' ? value : null;
}

/** Call with the observation matched to the current point, turn and receipt. */
export function turnRankValue(observation: CandidateObservation | undefined): TurnRankValue {
  if (observation?.state !== 'XML_REPLY' || !observation.finalXml?.excerpt) return null;
  const rank = observation.rank;
  if (observation.mentions?.[0] === true) {
    const listRank = typeof rank === 'number' && Number.isSafeInteger(rank) && rank > 0 ? rank : null;
    if (observation.recommendation?.excerpt.trim() && /^[a-f0-9]{64}$/.test(observation.sha256 ?? '') &&
        observation.sha256 === observation.finalXml.sha256) return { kind: 'recommendation', rank: listRank };
    return listRank ?? 'M';
  }
  // A missing name in retained text alone cannot establish that it was absent from the whole turn.
  if (rank == null && observation.targetAbsenceVerified === true &&
      /^[a-f0-9]{64}$/.test(observation.absenceReviewKey ?? '') &&
      /^[a-f0-9]{64}$/.test(observation.sha256 ?? '') && observation.sha256 === observation.finalXml.sha256) return 'absent';
  return null;
}
