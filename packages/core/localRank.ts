import { appleHomepageSearch } from './appleMaps';
import { sameBusinessName } from './locations';

/**
 * A page with no map pack has no local rank. When Google answers a local search with an AI
 * Overview and shows no map pack (and no single-business panel), the business's local rank at
 * that point is "not applicable": it is neither a rank nor "not found". Where the AI Overview
 * lists the business, that is its AI position, kept apart and counted only as AI visibility.
 */
type Meta = { finderShown?: unknown; rankFrom?: unknown; aiPosition?: unknown } | null | undefined;

/** The captured page ends before rank 20 and Google offers another page. */
export function finderTruncated(meta: unknown): boolean {
  const page = (meta as { localPack?: { page?: { hasNextPage?: boolean; organicCount?: number } } } | null)?.localPack?.page;
  return page?.hasNextPage === true && (page.organicCount ?? 0) < 20;
}

/** Exclude unmeasured local ranks from averages and visibility while retaining AI observations. */
export function excludeLocalRank(meta: unknown, rank: number | null): boolean {
  return noLocalResults(meta) || (rank == null && finderTruncated(meta));
}

/** True when the point's results page had no local results to rank in (no map pack, no full list). */
export function noLocalResults(meta: unknown): boolean {
  if (appleHomepageSearch(meta)) return true;
  const m = meta as Meta;
  if (!m || m.finderShown !== false) return false;
  return m.rankFrom === 'ai_overview_list' || m.rankFrom === 'none' || m.rankFrom == null;
}

/**
 * The business's place in the AI Overview's list at a point with no local results (null: not in
 * the list, or no list). Points saved before this rule kept that place in the rank field.
 */
export function aiPositionOf(meta: unknown, storedRank: number | null | undefined): number | null {
  const m = meta as Meta;
  if (!m || m.finderShown !== false || !(m.rankFrom === 'ai_overview_list' || m.rankFrom == null)) return null;
  return typeof m.aiPosition === 'number' ? m.aiPosition : (storedRank ?? null);
}

/**
 * A single-business panel instead of a map pack: Google showed one business and no pack. "won"
 * when the panel is the business's own; "other" when another business held it (not a "20+": there
 * was no list to rank in, though the point still counts as a loss where a pack's share is taken).
 */
export function oneBoxOf(meta: unknown, storedRank: number | null | undefined): 'won' | 'other' | null {
  const m = meta as { finderShown?: unknown; rankFrom?: unknown } | null | undefined;
  if (!m || m.finderShown !== false || m.rankFrom !== 'single_business') return null;
  return storedRank === 1 ? 'won' : 'other';
}

/** The local rank to show and count: null on a page with no local results, whatever was stored. */
export const localRankOf = (meta: unknown, storedRank: number | null | undefined): number | null => (noLocalResults(meta) ? null : (storedRank ?? null));

export type PackRankReading = { kind: 'ranked'; rank: number }
  | { kind: 'outside' | 'own_onebox' | 'other_onebox' | 'none' | 'unknown' };

export const isLocalPackSurface = (targetType?: string) => targetType === 'mobile_chrome' || targetType === 'mobile_google';

/** A counted loss is null; a point without a measured local result is excluded. */
export function packMetricRank(reading: PackRankReading): number | null | undefined {
  switch (reading.kind) {
    case 'ranked': return reading.rank;
    case 'own_onebox': return 1;
    case 'outside':
    case 'other_onebox': return null;
    default: return undefined;
  }
}

const validRank = (rank: unknown): rank is number => typeof rank === 'number' && Number.isInteger(rank) && rank > 0;
const packPosition = (rank: number): PackRankReading => rank <= 20 ? { kind: 'ranked', rank } : { kind: 'outside' };

/** Local Pack map only. The AI and combined maps have their own readings of the same point. */
export function packRankReading(pin: {
  status?: string; rankFound?: number | null; topCompetitors?: unknown; proxyMeta?: unknown; insights?: unknown;
}, targetBusiness?: string): PackRankReading {
  if (pin.status && pin.status !== 'COMPLETED') return { kind: 'unknown' };
  const meta = pin.proxyMeta as {
    finderShown?: boolean; rankFrom?: string; rankSource?: string; noLocal?: boolean;
    localPack?: { opened?: boolean; onPage?: boolean; moreButton?: boolean };
  } | null;
  const insights = pin.insights as { finder?: unknown; you?: { pos?: unknown } } | null;
  const rank = pin.rankFound;
  const finderRank = insights?.you?.pos;
  const finderRead = Array.isArray(insights?.finder) && insights.finder.some(row => typeof row?.name === 'string' && row.name.trim() && !row.ad);
  const local = meta?.localPack;
  const pack = finderRead || validRank(finderRank) || meta?.finderShown === true || meta?.rankFrom === 'map_pack'
    || meta?.rankSource === 'local_pack_full' || meta?.rankSource === 'local_pack_top3'
    || local?.opened === true || local?.onPage === true || local?.moreButton === true;
  const solo = meta?.rankFrom === 'single_business';
  const ai = meta?.rankFrom === 'ai_overview_list' || meta?.rankFrom === 'none' || meta?.rankSource === 'ai_answer_list';

  if (pack) {
    // A panel's #1 or an AI position is never a rank in a pack seen on the same page.
    if (!solo && !ai && validRank(rank)) return packPosition(rank);
    if (validRank(finderRank)) return packPosition(finderRank);
    // A paginated list can stop at ten. Absence from page one does not establish 20+.
    if (finderTruncated(meta)) return { kind: 'unknown' };
    if ((solo || ai) && !finderRead) return { kind: 'unknown' };
    if (rank !== null && !(finderRead && insights?.you?.pos === null)) return { kind: 'unknown' };
    return { kind: 'outside' };
  }
  if (solo && meta?.finderShown === false) {
    if (rank === 1) return { kind: 'own_onebox' };
    const names = pin.topCompetitors;
    if (rank !== null || !Array.isArray(names) || names.length !== 1 || typeof names[0] !== 'string' || !names[0].trim()) return { kind: 'unknown' };
    return { kind: targetBusiness && sameBusinessName(names[0], targetBusiness) ? 'own_onebox' : 'other_onebox' };
  }
  if (solo) return { kind: 'unknown' };
  if (ai || meta?.noLocal === true || noLocalResults(meta)) return { kind: 'none' };
  return validRank(rank) ? packPosition(rank) : { kind: 'unknown' };
}
