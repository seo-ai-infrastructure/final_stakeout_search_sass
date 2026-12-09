import type { TemporalMetric } from '@stakeout/core/temporalForecast';
import type { InferenceMetricItem, InferenceMetricSet } from './InferenceMetricGroups';

const signals: Array<{
  field: keyof InferenceMetricSet;
  key: string;
  label: string;
  badge: string;
  accent?: InferenceMetricItem['accent'];
  rank?: boolean;
}> = [
  { field: 'localTop3Visibility', key: 'localTop3', label: 'Local Top-3 visibility', badge: 'Local', accent: 'red' },
  { field: 'rankWhenFound', key: 'localRank', label: 'Rank when found', badge: 'Conditional', rank: true },
  { field: 'oneBoxOccurrence', key: 'oneBox', label: 'OneBox occurrence', badge: 'Local' },
  { field: 'aioTrigger', key: 'ai_trigger', label: 'AIO trigger', badge: 'All pins', accent: 'purple' },
  { field: 'overallAiVisibility', key: 'ai_overall', label: 'Overall AI visibility', badge: 'Known pins', accent: 'purple' },
  { field: 'businessVisibleReadableAio', key: 'ai_visible', label: 'Business visible', badge: 'Readable AIO' },
  { field: 'featuredOrNamedParsedAio', key: 'ai_included', label: 'Featured or named', badge: 'Parsed AIO' },
  { field: 'namedParsedAio', key: 'ai_named', label: 'Named', badge: 'Parsed AIO' },
  { field: 'listingCitedParsedAio', key: 'ai_listing', label: 'Listing cited', badge: 'Parsed AIO' },
  { field: 'verifiedWebsiteCitedParsedAio', key: 'ai_website', label: 'Verified website cited', badge: 'Parsed AIO' },
  { field: 'verifiedCitationParsedAio', key: 'ai_cited', label: 'Verified citation', badge: 'Parsed AIO' },
  { field: 'featuredParsedAio', key: 'ai_featured', label: 'Featured', badge: 'Parsed AIO' },
  { field: 'cardPositionWhenFeatured', key: 'ai_cardPosition', label: 'Card position', badge: 'When featured', rank: true },
];

const format = (value: number | null, rank?: boolean) =>
  value == null || !Number.isFinite(value) ? '—' : value.toFixed(1) + (rank ? '' : '%');

export function toInferenceMetricSet(metrics: Record<string, TemporalMetric>): Partial<InferenceMetricSet> {
  const result: Partial<InferenceMetricSet> = {};
  for (const { field, key, label, badge, accent, rank } of signals) {
    // The API decides which signals a viewer may see; never recreate withheld fields.
    if (!Object.prototype.hasOwnProperty.call(metrics, key)) continue;
    const metric = metrics[key];
    result[field] = {
      key,
      label,
      badge,
      value: metric.sampleScans === 0 || metric.forecast == null ? null : format(metric.forecast, rank),
      observedText: 'Observed ' + format(metric.observed, rank),
      scanCount: metric.sampleScans,
      accent,
    };
  }
  return result;
}
