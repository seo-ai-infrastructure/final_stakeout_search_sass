import { pinAi } from '@stakeout/core/aiFlags';
import { isLocalPackSurface, packRankReading, type PackRankReading } from '@stakeout/core/localRank';
import { ONE_BOX_COLOR } from './gridColumns';

/** The map palette in the client visibility report, shared by the new report workspace. */
export const REPORT_MAP_COLORS = {
  first: '#1f7a5c', top3: '#3a8f6f', lower: '#c98a1e', absent: '#b6402f',
  neutral: '#3c4853', named: '#4a3d73', listing: '#244e78', website: '#1f5f4a',
} as const;

export const REPORT_RANK_LEGEND = [
  { key: 'first', label: '#1', color: REPORT_MAP_COLORS.first },
  { key: 'top3', label: '#2–3', color: REPORT_MAP_COLORS.top3 },
  { key: 'top10', label: '#4–10', color: REPORT_MAP_COLORS.lower },
  { key: 'beyond', label: '#11+', color: REPORT_MAP_COLORS.absent },
  { key: 'absent', label: 'Not found', color: REPORT_MAP_COLORS.absent },
] as const;

export function reportLocalStyle(status: string, rank: number | null | undefined) {
  if (status !== 'COMPLETED') return { fill: REPORT_MAP_COLORS.neutral, border: '#5d6b77', text: status === 'FAILED' ? '×' : '…' };
  if (rank == null) return { fill: REPORT_MAP_COLORS.absent, border: '#e07a68', text: 'NF' };
  if (rank === 1) return { fill: REPORT_MAP_COLORS.first, border: '#59c79c', text: '1' };
  if (rank <= 3) return { fill: REPORT_MAP_COLORS.top3, border: '#7fd3b1', text: String(rank) };
  if (rank <= 10) return { fill: REPORT_MAP_COLORS.lower, border: '#ecc06e', text: String(rank) };
  return { fill: REPORT_MAP_COLORS.absent, border: '#e07a68', text: String(rank) };
}

type ReportPackPin = Parameters<typeof packRankReading>[0] & {
  packRank?: PackRankReading;
  finderTruncated?: boolean;
  topCompetitors?: string[] | null;
  proxyMeta?: { rankFrom?: string | null; [key: string]: unknown } | null;
};

/** A competitor's projected rank comes from the saved list at this point. */
export function reportPackReading(pin: ReportPackPin, projectedRank?: number | null, targetBusiness?: string): PackRankReading {
  const reading = pin.packRank ?? packRankReading(pin, targetBusiness);
  if (projectedRank === undefined) return reading;
  switch (reading.kind) {
    case 'own_onebox':
      return { kind: 'other_onebox' };
    case 'other_onebox':
      if (!pin.topCompetitors?.[0]) return { kind: 'unknown' };
      return { kind: projectedRank === 1 ? 'own_onebox' : 'other_onebox' };
    case 'unknown':
    case 'ranked':
    case 'outside':
      // A partial list can establish a competitor's position even when the target was absent.
      if (reading.kind === 'unknown' && (!pin.finderTruncated || (pin.status && pin.status !== 'COMPLETED'))) return reading;
      // The Finder supplied the target's pack reading, but the saved names can come from another surface.
      if (pin.proxyMeta?.rankFrom === 'single_business' || pin.proxyMeta?.rankFrom === 'ai_overview_list' || pin.proxyMeta?.rankFrom === 'none') return { kind: 'unknown' };
      if (projectedRank !== null) return projectedRank <= 20 ? { kind: 'ranked', rank: projectedRank } : { kind: 'outside' };
      return { kind: !pin.finderTruncated && pin.topCompetitors?.length ? 'outside' : 'unknown' };
    default:
      return reading;
  }
}

export function reportPackStyle(status: string, reading: PackRankReading) {
  if (status !== 'COMPLETED') return { ...reportLocalStyle(status, null), detail: status };
  switch (reading.kind) {
    case 'ranked':
      return { ...reportLocalStyle(status, reading.rank), detail: `Rank #${reading.rank} in the local results` };
    case 'outside':
      return { fill: REPORT_MAP_COLORS.absent, border: '#e07a68', text: '20+', detail: 'No top-20 rank recorded in the captured local results' };
    case 'own_onebox':
      return { fill: REPORT_MAP_COLORS.first, border: '#fde047', text: '1-Box', detail: 'This business held the OneBox (single-business panel). No local pack appeared.' };
    case 'other_onebox':
      return { fill: ONE_BOX_COLOR, border: '#fde047', text: '1-Box', detail: 'Another business held the OneBox (single-business panel). No local pack appeared.' };
    case 'none':
      return { fill: REPORT_MAP_COLORS.neutral, border: '#5d6b77', text: '–', detail: 'No local pack or single-business panel appeared' };
    case 'unknown':
      return { fill: REPORT_MAP_COLORS.neutral, border: '#5d6b77', text: '?', detail: 'Local rank could not be determined from the capture' };
  }
}

/** Use the report's full-evidence reading in preference to the abbreviated client metadata. */
export function reportOneBox(pin: ReportPackPin, targetType: string, targetBusiness: string) {
  if (pin.status !== 'COMPLETED' || !isLocalPackSurface(targetType)) return null;
  const reading = reportPackReading(pin, undefined, targetBusiness);
  if (reading.kind !== 'own_onebox' && reading.kind !== 'other_onebox') return null;
  const name = pin.topCompetitors?.length === 1 && typeof pin.topCompetitors[0] === 'string' ? pin.topCompetitors[0].trim() : null;
  const own = reading.kind === 'own_onebox';
  const holder = own ? targetBusiness : name || 'Another business';
  const description = `${own ? 'Your OneBox' : 'Competitor OneBox'} · ${holder}`;
  return { ...reportPackStyle(pin.status, reading), own, holder, description };
}

type AiPin = Parameters<typeof pinAi>[0];
/** A parser's status describes an interpretation, not whether Google displayed an AIO. */
export const reportAioTriggered = (pin: AiPin) => pin.hasAiOverview === true;

/** One compact map symbol; the point inspector shows all overlapping evidence flags separately. */
export function reportAiStyle(pin: AiPin, options: { position?: number | null; projectedVisible?: boolean } = {}) {
  const base = { triggered: reportAioTriggered(pin), quiet: false, standout: false };
  if (!base.triggered) return { ...base, fill: REPORT_MAP_COLORS.neutral, border: '#5d6b77', text: '–', detail: 'No AI Overview triggered at this location' };
  const ai = pinAi(pin);
  if (ai.state === 'unparsed' || ai.state === 'none') return {
    ...base, fill: '#2d3943', border: '#f1c56a', text: '?', detail: 'AI Overview triggered; the business’s presence and position could not be read',
  };
  const projected = options.projectedVisible !== undefined;
  const card = !projected && ai.featured?.kind === 'card' ? ai.featured : null;
  const position = card?.card_position ?? options.position;
  if (typeof position === 'number' && Number.isInteger(position) && position > 0) {
    const upfront = position <= 3 && card?.after_expansion !== true;
    return { ...base, fill: upfront ? REPORT_MAP_COLORS.first : REPORT_MAP_COLORS.lower, border: upfront ? '#7fd3b1' : '#ecc06e', text: String(position), detail: `Business is #${position} in the captured AI Overview${card?.after_expansion ? ', after “Show more”' : ''}` };
  }
  if (!projected && ai.featured?.kind === 'inline') return { ...base, fill: REPORT_MAP_COLORS.first, border: '#7fd3b1', text: '★', detail: 'Featured in an inline AI recommendation; no numbered position recorded' };
  if (!projected && ai.named) return { ...base, fill: REPORT_MAP_COLORS.named, border: '#a993e0', text: 'TXT', detail: 'Business named in the AI answer’s text; no numbered position recorded' };
  if (!projected && ai.listing) return { ...base, fill: REPORT_MAP_COLORS.listing, border: '#7fb1e3', text: 'GBP', detail: 'Google business listing cited as an AI source; no numbered position recorded' };
  if (!projected && ai.websiteCited === 'verified') return { ...base, fill: REPORT_MAP_COLORS.website, border: '#6fd0ac', text: 'WEB', detail: 'Business website cited as an AI source; no numbered position recorded' };
  if ((options.projectedVisible ?? ai.visible) === true) return { ...base, fill: REPORT_MAP_COLORS.named, border: '#a993e0', text: 'yes', detail: 'Business found in the AI answer or its sources; no numbered position recorded' };
  return { ...base, fill: REPORT_MAP_COLORS.absent, border: '#e07a68', text: '10+', detail: 'AI Overview triggered; business not found in the captured AI answer. 10+ is a not-found marker, not an observed position.' };
}
