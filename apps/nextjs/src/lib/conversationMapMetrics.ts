import { conversationListRank, type TurnRankValue } from './conversationTurnRank';

export function conversationMapMetrics(turnRanks: ReadonlyMap<string, readonly TurnRankValue[]>) {
  let firstKnown = 0;
  let firstVisible = 0;
  let retentionEligible = 0;
  let retained = 0;
  let knownTurns = 0;
  let mentions = 0;
  let rankSum = 0;
  let rankedTurns = 0;

  for (const turns of turnRanks.values()) {
    const first = turns[0];
    const fourth = turns[3];
    if (first != null) {
      firstKnown++;
      if (first !== 'absent') {
        firstVisible++;
        if (fourth != null) {
          retentionEligible++;
          if (fourth !== 'absent') retained++;
        }
      }
    }
    for (const turn of turns.slice(0, 4)) {
      if (turn == null) continue;
      knownTurns++;
      if (turn === 'M') mentions++;
      const rank = conversationListRank(turn);
      if (rank != null) {
        rankSum += rank;
        rankedTurns++;
      }
    }
  }
  return { firstKnown, firstVisible, retentionEligible, retained, knownTurns, mentions, rankedTurns,
    averageRank: rankedTurns ? rankSum / rankedTurns : null };
}
