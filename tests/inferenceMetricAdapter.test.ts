import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTemporal } from '../packages/core/temporalForecast';
import { toInferenceMetricSet } from '../apps/nextjs/src/components/inferenceMetricAdapter';

const measured = (value: number, rank = false) => evaluateTemporal(
  [{ time: 0, value, scanId: 'receipt-1' }],
  0,
  7,
  { min: rank ? 1 : 0, max: rank ? 20 : 100 },
);

test('metric presentation preserves measured zero, missing observations and position units', () => {
  const empty = evaluateTemporal([], 0, 7, { min: 0, max: 100 });
  const metrics = toInferenceMetricSet({
    localTop3: measured(0),
    localRank: measured(2.5, true),
    ai_visible: empty,
    ai_cardPosition: measured(1, true),
  });
  assert.equal(metrics.localTop3Visibility?.value, '0.0%');
  assert.equal(metrics.localTop3Visibility?.scanCount, 1);
  assert.equal(metrics.rankWhenFound?.value, '2.5');
  assert.equal(metrics.cardPositionWhenFeatured?.value, '1.0');
  assert.equal(metrics.businessVisibleReadableAio?.value, null);
  assert.equal(metrics.businessVisibleReadableAio?.observedText, 'Observed —');
  assert.equal(metrics.businessVisibleReadableAio?.scanCount, 0);
});

test('metric presentation never reconstructs permission-withheld or unsupported signals', () => {
  const metrics = toInferenceMetricSet({
    localTop3: measured(25),
    localRank: measured(4, true),
    ai_trigger: measured(75),
    ai_overall: measured(25),
    ai_visible: measured(33.33),
  });
  assert.equal(Object.keys(metrics).length, 5);
  assert.equal(metrics.aioTrigger?.value, '75.0%');
  assert.equal(metrics.oneBoxOccurrence, undefined);
  assert.equal(metrics.featuredOrNamedParsedAio, undefined);
  assert.equal(metrics.verifiedWebsiteCitedParsedAio, undefined);
  assert.equal(metrics.cardPositionWhenFeatured, undefined);
});
