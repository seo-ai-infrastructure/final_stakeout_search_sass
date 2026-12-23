import { presenceOf } from './aiFlags';
import { metrics } from './grid';
import { excludeLocalRank } from './localRank';

/** An AI Overview was on the page, and could not be read: whether it names the business is not known. */
export const aiUnread = (p: { hasAiOverview: boolean; insights?: unknown }): boolean => p.hasAiOverview && presenceOf(p)?.status === 'unparsed';

/**
 * A scan's own numbers from its finished points, as they are saved with it. A point whose local rank
 * is not known stays out of the rank numbers, and one whose AI Overview could not be read stays out of
 * the citation rate (it used to count as "not cited", so a scan of unread answers said 0%).
 */
export const scanNumbers = (pins: { rankFound: number | null; hasAiOverview: boolean; targetCitedInAi: boolean; proxyMeta: unknown; insights?: unknown }[]) =>
  metrics(pins.map((p) => ({ rankFound: p.rankFound, hasAiOverview: p.hasAiOverview, targetCitedInAi: p.targetCitedInAi, noLocal: excludeLocalRank(p.proxyMeta, p.rankFound), aiUnknown: aiUnread(p) })));
