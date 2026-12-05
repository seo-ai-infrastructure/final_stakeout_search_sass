import { pinAi, presenceOf } from '@stakeout/core/aiFlags';

type AiMapPin = {
  hasAiOverview?: boolean | null;
  targetCitedInAi?: boolean | null;
  insights?: unknown;
};

export const AI_PLACE_COLORS = {
  found: '#a855f7',
  notFound: '#b91c1c',
  unread: '#475569',
  absent: '#0f172a',
} as const;
export const AI_TRIGGER_RING = '#e879f9';

/** Appearance is independent of whether the tracked business was in the answer. */
export function hasAiOverviewEvidence(pin: AiMapPin): boolean {
  const presence = presenceOf(pin);
  const shown = (pin.insights as { ai?: { shown?: unknown } } | null | undefined)?.ai?.shown;
  return pin.hasAiOverview === true || shown === true || presence?.status === 'parsed' || presence?.status === 'unparsed';
}

/** A negative answer, an unread answer and no answer are three different map states. */
export function aiPlaceMarker(pin: AiMapPin, options: { position?: number | null; projectedVisible?: boolean } = {}) {
  const triggered = hasAiOverviewEvidence(pin);
  // A parsed presence or the structured shown flag can establish an overview even when an
  // older raw detector missed it. The four flags still decide target presence when available.
  const ai = pinAi({ ...pin, hasAiOverview: triggered });
  const base = { triggered, quiet: false, standout: false };
  if (!triggered) return {
    ...base, kind: 'absent' as const, fill: AI_PLACE_COLORS.absent, text: '–', quiet: true,
    detail: 'No AI Overview was recorded at this location',
  };
  // Contradictory no-overview and positive appearance evidence is not a known negative.
  if (ai.state === 'unparsed' || ai.state === 'none') return {
    ...base, kind: 'unread' as const, fill: AI_PLACE_COLORS.unread, text: '?',
    detail: 'AI Overview triggered here, but whether the business appears is unknown because the captured answer could not be read',
  };
  const position = options.position;
  if (typeof position === 'number' && Number.isInteger(position) && position > 0) return {
    ...base, kind: 'ranked' as const, fill: AI_PLACE_COLORS.found, text: '#' + position, standout: true,
    detail: 'Business is #' + position + ' in the captured AI Overview list',
  };
  if ((options.projectedVisible ?? ai.visible) === true) return {
    ...base, kind: 'found' as const, fill: AI_PLACE_COLORS.found, text: 'yes', standout: true,
    detail: 'Business was found in the captured AI answer or its sources; no numbered placement was recorded',
  };
  return {
    ...base, kind: 'not-found' as const, fill: AI_PLACE_COLORS.notFound, text: '10+',
    detail: 'Business not found in captured AI answer. 10+ is the not-found marker, not an observed position.',
  };
}
