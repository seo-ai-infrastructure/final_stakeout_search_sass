import test from 'node:test';
import assert from 'node:assert/strict';
import { aiForecastObservation, estimateAiForecast } from '../packages/core/aiForecast';
const asOf = new Date('2026-12-01T00:00:00Z');
const estimate = (pins: ReturnType<typeof aiForecastObservation>[], horizon=7) => estimateAiForecast([{timestamp:asOf, observations:pins}], pins, asOf, horizon);
test('AIO absent is a trigger miss, not conditional visibility miss', () => {
  const a=aiForecastObservation({hasAiOverview:false});
  assert.equal(a.values.trigger,false); assert.equal(a.values.visible,null);
  assert.equal(estimate([a]).visible.forecast,null);
});
test('unparsed AIO is unknown even when the legacy flag was positive', () => {
  const a=aiForecastObservation({hasAiOverview:true,targetCitedInAi:true,insights:{ai:{presence:{status:'unparsed'}}}});
  assert.equal(a.values.visible,null); assert.equal(estimate([a]).cited.forecast,null);
});
test('parsed flags are separate; possible website citation is not verified', () => {
  const a=aiForecastObservation({hasAiOverview:true,insights:{ai:{presence:{status:'parsed',featured:{kind:'card',card_position:2},named:false,websiteCited:'unverified',listingCitedAsSource:false}}}});
  assert.equal(a.values.included,true); assert.equal(a.values.cited,false); assert.equal(a.cardPosition,2);
  assert.equal(estimate([a]).expectedCardPosition.forecast,2);
});
test('legacy summary is not treated as a verified citation', () => {
  const a=aiForecastObservation({hasAiOverview:true,targetCitedInAi:true});
  assert.equal(a.values.visible,true); assert.equal(a.values.cited,null);
});
test('same scan contributes one effective observation regardless of pin count and horizon', () => {
  const a=aiForecastObservation({hasAiOverview:true,targetCitedInAi:true});
  assert.equal(estimate([a]).trigger.effectiveScans,estimate(Array(25).fill(a)).trigger.effectiveScans);
  assert.ok(estimate([a],30).trigger.effectiveScans < estimate([a],7).trigger.effectiveScans);
  const m=estimateAiForecast([{timestamp:new Date('2026-12-02'),observations:[a]}],[],asOf,7);
  assert.equal(m.trigger.forecast,null);
});
