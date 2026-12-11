import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec } from '../packages/core/grid';
import { CONVERSATION_VERSION, FINAL_XML_VERSION } from '../packages/core/conversationCapture';
import { conversationDemoPoints, CONVERSATION_SHAPES } from '../packages/core/conversationPlacement';
import { conversationPilotCount, conversationPilotPlan, conversationPilotReadiness } from '../packages/core/conversationPilot';

const spec = parseSpec({ targetType: 'mobile_google', targetBusiness: 'Example Plumbing', keyword: 'plumber near me',
  centerLat: 28.0395, centerLng: -81.9498, gridSize: 3, spacingKm: 1.60934, network: 'mobile' });

test('a sixteen-point launch uses exactly the previewed coordinates, order and center', () => {
  for (const shape of CONVERSATION_SHAPES) {
    for (const radiusMiles of [0.1, 5, 30]) {
      const plan = conversationPilotPlan(spec, { pointCount: 16, shape: shape.id, radiusMiles });
      const preview = conversationDemoPoints(shape.id, 16, { lat: spec.centerLat, lng: spec.centerLng }, radiusMiles);
      assert.equal(plan.pins.length, 16);
      assert.equal(plan.gridSize, 5);
      assert.deepEqual(plan.pins.map(({ lat, lng }) => ({ lat, lng })), preview.map(({ lat, lng }) => ({ lat, lng })));
      assert.equal(new Set(plan.pins.map(p => `${p.rowIdx},${p.colIdx}`)).size, 16);
      assert.ok(plan.pins.every(p => p.rowIdx < plan.gridSize && p.colIdx < plan.gridSize));
      assert.equal(plan.pins[0].lat, spec.centerLat);
      assert.equal(plan.pins[0].lng, spec.centerLng);
    }
  }
});

test('the bounded pilot preserves one and nine points and rejects larger preview-only sizes', () => {
  assert.equal(conversationPilotPlan(spec, {}).pins.length, 1);
  assert.equal(conversationPilotPlan(spec, { pointCount: 9 }).pins.length, 9);
  for (const count of [0, 2, 15, 24, 36, 48, 64, '16', null, NaN]) {
    assert.throws(() => conversationPilotCount(count));
  }
  assert.throws(() => conversationPilotPlan(spec, { pointCount: 16, shape: 'grid' }));
  for (const radiusMiles of [0, 31, '5', NaN, Infinity]) {
    assert.throws(() => conversationPilotPlan(spec, { pointCount: 16, radiusMiles }));
  }
});

test('a prior worker with a matching RPA version cannot accidentally enable a new point count', () => {
  const now = Date.parse('2026-12-08T22:00:00Z');
  const health = { at: new Date(now).toISOString(), mobileLanes: true,
    conversation: { ready: true, version: CONVERSATION_VERSION } };
  assert.deepEqual(conversationPilotReadiness(health, now).supportedPointCounts, [1]);
  const modern = {...health, conversation: {ready:true, version:FINAL_XML_VERSION, supportedPointCounts:[1,9,16]}};
  assert.deepEqual(conversationPilotReadiness(modern, now), {ready:true, reason:null, version:FINAL_XML_VERSION, supportedPointCounts:[1,9,16], labMemberScans:false});
  const lab = {...modern, conversation:{...modern.conversation, labMemberScans:true}};
  assert.equal(conversationPilotReadiness(lab, now).labMemberScans,true);
  assert.equal(conversationPilotReadiness({...lab, at:new Date(now-120_000).toISOString()}, now).labMemberScans,false);
  assert.equal(conversationPilotReadiness({...lab, conversation:{...lab.conversation,version:CONVERSATION_VERSION}}, now).labMemberScans,false);
  assert.equal(conversationPilotReadiness({...lab, mobileLanes:false}, now).labMemberScans,false);
  assert.deepEqual(conversationPilotReadiness({ ...health, conversation: { ...health.conversation, supportedPointCounts: [1, 9, 16, 48] } }, now).supportedPointCounts, [1, 9, 16]);
  assert.deepEqual(conversationPilotReadiness({ ...health, conversation: { ...health.conversation, supportedPointCounts: [1, 9] } }, now).supportedPointCounts, [1, 9]);
  for (const stale of [now - 120_000, now + 30_001]) {
    assert.equal(conversationPilotReadiness({ ...health, at: new Date(stale).toISOString() }, now).ready, false);
  }
  assert.deepEqual(conversationPilotReadiness({ ...health, mobileLanes: false }, now).supportedPointCounts, []);
  assert.equal(conversationPilotReadiness({ ...health, conversation: { ...health.conversation, version: 'older' } }, now).ready, false);
});
