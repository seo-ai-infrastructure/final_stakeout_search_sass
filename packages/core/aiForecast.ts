import { pinAi } from './aiFlags';

export const AI_FORECAST_SURFACES = ['mobile_chrome', 'mobile_google'];
export const AI_FORECAST_HORIZONS = [7, 14, 30] as const;
export const AI_FORECAST_MODEL = 'aio-persistence-v1';
export const AI_METRIC_KEYS = ['trigger', 'visible', 'included', 'cited', 'featured', 'named', 'listing', 'website'] as const;
export type AiMetricKey = typeof AI_METRIC_KEYS[number];
export type AiForecastObservation = {
  values: Record<AiMetricKey, boolean | null>;
  cardPosition: number | null;
  reading: 'none' | 'parsed' | 'legacy' | 'unparsed';
};
export type AiMetric = { observed: number | null; forecast: number | null; lower: number | null; upper: number | null; samples: number; effectiveScans: number };
export type AiForecastMetrics = Record<AiMetricKey, AiMetric> & {
  overallVisibility: { forecast: number | null; observed: number | null };
  expectedCardPosition: { forecast: number | null; observed: number | null; samples: number };
};
type Pin = { hasAiOverview?: boolean | null; targetCitedInAi?: boolean | null; insights?: unknown };
export function aiForecastObservation(p: Pin): AiForecastObservation {
  const trigger = p.hasAiOverview === true;
  const a = pinAi(p);
  const values: AiForecastObservation['values'] = { trigger, visible: null, included: null, cited: null, featured: null, named: null, listing: null, website: null };
  if (!trigger) return { values, cardPosition: null, reading: 'none' };
  if (a.state === 'unparsed' || a.state === 'none') return { values, cardPosition: null, reading: 'unparsed' };
  values.visible = a.visible;
  if (a.state === 'legacy') return { values, cardPosition: null, reading: 'legacy' };
  values.included = Boolean(a.featured) || a.named;
  values.featured = Boolean(a.featured);
  values.named = a.named;
  values.listing = Boolean(a.listing);
  values.website = a.websiteCited === 'verified';
  values.cited = values.listing || values.website;
  const cardPosition = a.featured?.kind === 'card' && Number.isInteger(a.featured.card_position) && a.featured.card_position > 0 ? a.featured.card_position : null;
  return { values, cardPosition, reading: 'parsed' };
}

export type AiObservationScan = { timestamp: Date; observations: AiForecastObservation[] };
const DAY = 86400000;
function mean(values: number[]) { return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null; }
function fraction(observations: AiForecastObservation[], key: AiMetricKey) {
  const known = observations.map(p => p.values[key]).filter((v): v is boolean => v !== null);
  return { n: known.length, rate: mean(known.map(Number)) };
}
const pct = (v: number) => Math.round(v * 10000) / 100;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Persistence baseline: each scan contributes one fractional Bernoulli observation, not
 * one independent observation per spatially correlated pin. Evidence is discounted by age
 * and target horizon; the resulting approximate Q10–Q90 band is not calibrated coverage.
 * No known observations => no estimate, never a fabricated zero or a prior-only number.
 */
export function estimateAiForecast(history: AiObservationScan[], current: AiForecastObservation[], asOf: Date, horizon: number): AiForecastMetrics {
  const eligible = history.filter(s => s.timestamp.getTime() <= asOf.getTime());
  const weight = (s: AiObservationScan) => Math.exp(-Math.max(0, asOf.getTime() - s.timestamp.getTime()) / (30 * DAY)) * Math.exp(-horizon / 60);
  const metrics = {} as Record<AiMetricKey, AiMetric>;
  for (const key of AI_METRIC_KEYS) {
    let hits = 0, total = 0, samples = 0;
    for (const s of eligible) {
      const f = fraction(s.observations, key);
      if (f.rate === null) continue;
      const w = weight(s);
      hits += w * f.rate; total += w; samples += f.n;
    }
    const actual = fraction(current, key).rate;
    const observed = actual === null ? null : pct(actual);
    if (total === 0) { metrics[key] = { observed, forecast: null, lower: null, upper: null, samples, effectiveScans: 0 }; continue; }
    const alpha = 1 + hits, beta = 1 + total - hits;
    const p = alpha / (alpha + beta);
    const sd = Math.sqrt(alpha * beta / ((alpha + beta) ** 2 * (alpha + beta + 1)));
    metrics[key] = { observed, forecast: pct(p), lower: pct(clamp(p - 1.28155 * sd)), upper: pct(clamp(p + 1.28155 * sd)), samples, effectiveScans: Math.round(total * 100) / 100 };
  }
  // Visibility includes role-aware or legacy summary evidence. Conditional on a readable AIO.
  // Multiply the separately estimated trigger and conditional visibility rates.
  const product = (a: number | null, b: number | null) => a === null || b === null ? null : Math.round(a * b) / 100;
  const observedVisible = current.filter(p => p.values.trigger === false || p.values.visible !== null);
  const visible = mean(observedVisible.map(p => Number(p.values.visible === true)));
  let positionSum = 0, positionWeight = 0, positionSamples = 0;
  for (const s of eligible) {
    const positions = s.observations.flatMap(p => p.cardPosition === null ? [] : [p.cardPosition]);
    const avg = mean(positions);
    if (avg === null) continue;
    const w = weight(s); positionSum += w * avg; positionWeight += w; positionSamples += positions.length;
  }
  const actualPosition = mean(current.flatMap(p => p.cardPosition === null ? [] : [p.cardPosition]));
  return { ...metrics, overallVisibility: { observed: visible === null ? null : pct(visible), forecast: product(metrics.trigger.forecast, metrics.visible.forecast) },
    expectedCardPosition: { observed: actualPosition === null ? null : Math.round(actualPosition * 10) / 10, forecast: positionWeight ? Math.round(positionSum / positionWeight * 10) / 10 : null, samples: positionSamples } };
}
