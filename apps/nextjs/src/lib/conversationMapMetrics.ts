import { conversationListRank, type TurnRankValue } from './conversationTurnRank';

export function conversationMapMetrics(turnRanks: ReadonlyMap<string, readonly TurnRankValue[]>) {
  const byTurn = Array.from({ length: 4 }, () => ({ known: 0, visible: 0, eligible: 0, retained: 0 }));
  let knownTurns = 0;
  let mentions = 0;
  let rankSum = 0;
  let rankedTurns = 0;

  for (const values of turnRanks.values()) {
    const visibleAtStart = values[0] != null && values[0] !== 'absent';
    for (const [index, counts] of byTurn.entries()) {
      const value = values[index];
      if (value == null) continue;
      const visible = value !== 'absent';
      counts.known++;
      if (visible) counts.visible++;
      if (visibleAtStart) {
        counts.eligible++;
        if (visible) counts.retained++;
      }
      knownTurns++;
      if (value === 'M') mentions++;
      const rank = conversationListRank(value);
      if (rank != null) {
        rankSum += rank;
        rankedTurns++;
      }
    }
  }
  return {
    byTurn,
    firstKnown: byTurn[0].known, firstVisible: byTurn[0].visible,
    retentionEligible: byTurn[3].eligible, retained: byTurn[3].retained,
    knownTurns, mentions, rankedTurns, averageRank: rankedTurns ? rankSum / rankedTurns : null,
  };
}
