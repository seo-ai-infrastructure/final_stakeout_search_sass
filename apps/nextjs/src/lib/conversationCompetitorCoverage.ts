import type { ObservedCompetitor } from '@stakeout/core/conversationObservations';
import { businessKey, sameBusinessName } from '@stakeout/core/locations';

type PointEvidence = {
  id: string;
  number: number;
  location?: string;
  competitors?: ObservedCompetitor[];
};

type LocationEvidence = Pick<PointEvidence, 'id' | 'number' | 'location'> & { evidence: ObservedCompetitor };

export type CompetitorCoverageRow = {
  key: string;
  name: string;
  locations: LocationEvidence[];
  best: number | null;
  worst: number | null;
  mentionOnly: number;
};

/** Summarize one turn. An empty list is a readable result, an omitted list is unknown. */
export function competitorCoverage(points: PointEvidence[], targetName: string) {
  const readablePoints = new Set<string>();
  const rows = new Map<string, CompetitorCoverageRow>();
  for (const point of points) {
    if (!point.competitors || readablePoints.has(point.id)) continue;
    readablePoints.add(point.id);
    const atPoint = new Map<CompetitorCoverageRow, ObservedCompetitor>();
    for (const competitor of point.competitors) {
      const key = businessKey(competitor.name);
      if (!key || sameBusinessName(competitor.name, targetName)) continue;
      let row = rows.get(key) ?? [...rows.values()].find(row => sameBusinessName(row.name, competitor.name));
      if (!row) {
        row = { key, name: competitor.name, locations: [], best: null, worst: null, mentionOnly: 0 };
        rows.set(key, row);
      }
      const previous = atPoint.get(row);
      if (!previous || (previous.rank === null && competitor.rank !== null)) {
        atPoint.set(row, competitor);
      }
    }
    for (const [row, evidence] of atPoint) {
      row.locations.push({ id: point.id, number: point.number, location: point.location, evidence });
      if (evidence.rank === null) row.mentionOnly++;
      else {
        row.best = Math.min(row.best ?? evidence.rank, evidence.rank);
        row.worst = Math.max(row.worst ?? evidence.rank, evidence.rank);
      }
    }
  }
  const sorted = [...rows.values()].sort((a, b) =>
    b.locations.length - a.locations.length || (a.best ?? Infinity) - (b.best ?? Infinity) || a.name.localeCompare(b.name));
  return { rows: sorted, readable: readablePoints.size };
}
