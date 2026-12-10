import type { CandidateObservation } from '@stakeout/core/conversationObservations';

export type TurnRankValue = number | 'M' | 'absent' | null;

/** Call with the observation matched to the current point, turn and receipt. */
export function turnRankValue(observation: CandidateObservation | undefined): TurnRankValue {
  if (observation?.state !== 'XML_REPLY' || !observation.finalXml?.excerpt) return null;
  const rank = observation.rank;
  if (observation.mentions?.[0] === true) {
    return typeof rank === 'number' && Number.isSafeInteger(rank) && rank > 0 ? rank : 'M';
  }
  // A missing name in retained text alone cannot establish that it was absent from the whole turn.
  if (rank == null && observation.targetAbsenceVerified === true &&
      /^[a-f0-9]{64}$/.test(observation.absenceReviewKey ?? '') &&
      /^[a-f0-9]{64}$/.test(observation.sha256 ?? '') && observation.sha256 === observation.finalXml.sha256) return 'absent';
  return null;
}
