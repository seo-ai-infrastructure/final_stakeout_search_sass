import { pinAi } from '@stakeout/core/aiFlags';
import { isGoogleSource } from '@stakeout/core/googleSource';
import type { GridPinData } from '../components/GeoGridDashboard';
import { aiPosition } from './marketInsights';

export type ReportAioPoint = {
  id: string;
  label: string;
  area: string;
  triggered: boolean;
  reading: 'none' | 'unread' | 'detailed' | 'summary';
  appeared: boolean | null;
  position: number | null;
  positionLabel: string;
  positionDetail: string;
  featured: 'card' | 'inline' | null;
  named: boolean;
  listing: boolean;
  website: boolean;
  possibleWebsite: boolean;
  sources: string[];
};

const positivePosition = (n: unknown): number | null => typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
const sourceDomain = (value: string): string | null => {
  const domain = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
  return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(domain) && !isGoogleSource(domain) ? domain : null;
};

/** Report-only projection. A parser status never overrides the stored AIO trigger reading. */
function pointReading(pin: GridPinData, target: string): ReportAioPoint {
  const base: ReportAioPoint = {
    id: pin.id,
    label: `R${pin.rowIdx + 1} C${pin.colIdx + 1}`,
    area: [pin.city, pin.stateCode].filter(Boolean).join(', ') || pin.zip || 'Grid point',
    triggered: pin.hasAiOverview === true,
    reading: 'none',
    appeared: false,
    position: null,
    positionLabel: '–',
    positionDetail: 'No AI Overview was recorded at this point.',
    featured: null,
    named: false,
    listing: false,
    website: false,
    possibleWebsite: false,
    sources: [],
  };
  if (!base.triggered) return base;

  const ai = pinAi(pin);
  if (ai.state === 'unparsed' || ai.state === 'none') {
    return { ...base, reading: 'unread', appeared: null, positionLabel: '?', positionDetail: 'AIO triggered; the business’s presence and position could not be read.' };
  }

  const detailed = ai.state === 'parsed';
  const position = detailed
    ? ai.featured?.kind === 'card' ? positivePosition(ai.featured.card_position) : null
    : positivePosition(pin.proxyMeta?.aiPosition) ?? positivePosition(aiPosition(pin.insights?.ai.named ?? [], target)?.pos);
  const appeared = ai.visible === true || position !== null;
  const sources = detailed
    ? pin.insights?.ai.presence?.citedSites ?? []
    : [...(pin.aiCitations ?? []), ...(pin.insights?.ai.sources ?? [])];
  return {
    ...base,
    reading: detailed ? 'detailed' : 'summary',
    appeared,
    position,
    positionLabel: position !== null ? `#${position}` : appeared ? 'Present' : '10+',
    positionDetail: position !== null
      ? `Observed ${detailed ? 'business card' : 'business list'} position ${position} in the AI Overview.`
      : appeared
        ? 'Business found in the answer or its sources; no numbered position was recorded.'
        : 'Business not found in the captured AI answer. 10+ is a not-found marker, not an observed position.',
    featured: detailed ? ai.featured?.kind ?? null : null,
    named: detailed && ai.named,
    listing: detailed && Boolean(ai.listing),
    website: detailed && ai.websiteCited === 'verified',
    possibleWebsite: detailed && ai.websiteCited === 'unverified',
    sources: [...new Set(sources.map(sourceDomain).filter((s): s is string => s !== null))],
  };
}

/** Independent evidence flags overlap; positions average only observed numeric placements. */
export function reportAioTracker(pins: GridPinData[], target: string) {
  const points = pins.filter((p) => p.status === 'COMPLETED').sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx).map((p) => pointReading(p, target));
  const triggered = points.filter((p) => p.triggered);
  const noOverview = points.filter((p) => !p.triggered);
  const detailed = triggered.filter((p) => p.reading === 'detailed');
  const summary = triggered.filter((p) => p.reading === 'summary');
  const unread = triggered.filter((p) => p.reading === 'unread');
  const readable = triggered.filter((p) => p.appeared !== null);
  const appeared = readable.filter((p) => p.appeared);
  const positioned = triggered.filter((p) => p.position !== null);
  const flag = (predicate: (p: ReportAioPoint) => boolean) => detailed.filter(predicate);
  return {
    points, triggered, noOverview, detailed, summary, unread, readable, appeared, positioned,
    averagePosition: positioned.length ? positioned.reduce((total, p) => total + p.position!, 0) / positioned.length : null,
    citedDomains: [...new Set(triggered.flatMap((p) => p.sources))],
    flags: {
      featured: flag((p) => p.featured !== null),
      featuredCard: flag((p) => p.featured === 'card'),
      featuredInline: flag((p) => p.featured === 'inline'),
      named: flag((p) => p.named),
      listing: flag((p) => p.listing),
      website: flag((p) => p.website),
      possibleWebsite: flag((p) => p.possibleWebsite),
    },
  };
}
