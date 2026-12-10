import type { CandidateObservation } from '@stakeout/core/conversationObservations';

export type TurnRankValue = number | 'M' | null;

/** Call with the observation matched to the current point, turn and receipt. */
export function turnRankValue(observation: CandidateObservation | undefined): TurnRankValue {
  if (observation?.state !== 'XML_REPLY' || !observation.finalXml?.excerpt || observation.mentions?.[0] !== true) return null;
  const rank = observation.rank;
  return typeof rank === 'number' && Number.isSafeInteger(rank) && rank > 0 ? rank : 'M';
}
