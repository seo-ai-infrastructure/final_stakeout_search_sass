import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractTemplateVars, pickKeywordKey } from '../packages/core/rpaRules';
import { appleCaptureMode, appleMapsReadiness, assertAppleCaptureReady, APPLE_TEMPLATE_VARIABLES } from '../apps/worker/src/appleReadiness';

const source = JSON.parse(readFileSync(new URL('../docs/rpa/Stakeout_apple_maps_v1.1.json', import.meta.url), 'utf8'));
const vars = extractTemplateVars({ config: source.config });
const template = { variables: vars.map((v) => v.key), keywordKey: pickKeywordKey(vars) };

test('the actual Apple template is ready with the default ADB transport and evidence settings', () => {
  assert.deepEqual(appleMapsReadiness(true, template, { SEARCH_MODE: 'rpa' }), { ready: true, reason: null });
  assert.deepEqual(appleMapsReadiness(true, template, { SEARCH_MODE: 'RPA' }), { ready: true, reason: null });
  assert.doesNotThrow(() => assertAppleCaptureReady(true, template.variables));
});

test('script mode, API-only transport, unavailable phones, and phone upload cannot launch Apple', () => {
  for (const env of [{}, { SEARCH_MODE: 'script' }, { SEARCH_MODE: 'rpa', DEVICE_TRANSPORT: 'api' }, { SEARCH_MODE: 'rpa', EVIDENCE_TRANSFER: 'phone_upload' }]) {
    const readiness = appleMapsReadiness(true, template, env);
    assert.equal(readiness.ready, false);
    assert.ok(readiness.reason);
  }
  assert.equal(appleMapsReadiness(false, template, { SEARCH_MODE: 'rpa' }).ready, false);
  assert.throws(() => assertAppleCaptureReady(false, template.variables), /RPA_APPLE_REQUIRES_ADB/);
});

test('a missing template or any missing capture-contract variable blocks the launch and the capture', () => {
  assert.equal(appleMapsReadiness(true, null, { SEARCH_MODE: 'rpa' }).ready, false);
  for (const key of APPLE_TEMPLATE_VARIABLES) {
    const variables = template.variables.filter((v) => v !== key);
    const readiness = appleMapsReadiness(true, { ...template, variables }, { SEARCH_MODE: 'rpa' });
    assert.equal(readiness.ready, false);
    assert.ok(readiness.reason?.includes(key));
    assert.throws(() => assertAppleCaptureReady(true, variables), /RPA_APPLE_TEMPLATE_INVALID/);
  }
});

test('a bad keyword override is reported before a task is submitted', () => {
  assert.equal(appleMapsReadiness(true, { ...template, keywordKey: null }, { SEARCH_MODE: 'rpa' }).ready, false);
  assert.equal(appleMapsReadiness(true, { ...template, keywordKey: 'missing_override' }, { SEARCH_MODE: 'rpa' }).ready, false);
});

for (const mode of ['adb_chrome', 'adb_focus'] as const) test(`explicit ${mode} readiness needs ADB evidence but no remote template, while remote stays default`, () => {
  assert.equal(appleCaptureMode({}), 'rpa');
  assert.equal(appleCaptureMode({ APPLE_CAPTURE_MODE: mode }), mode);
  assert.equal(appleCaptureMode({ APPLE_CAPTURE_MODE: ' ' + mode.toUpperCase() + ' ' }), mode);
  assert.equal(appleCaptureMode({ APPLE_CAPTURE_MODE: 'unknown' }), null);
  const env = { APPLE_CAPTURE_MODE: mode };
  assert.deepEqual(appleMapsReadiness(true, null, env), { ready: true, reason: null });
  assert.doesNotThrow(() => assertAppleCaptureReady(true, [], mode));
  assert.equal(appleMapsReadiness(false, null, env).ready, false);
  assert.equal(appleMapsReadiness(true, null, { ...env, DEVICE_TRANSPORT: 'api' }).ready, false);
  assert.equal(appleMapsReadiness(true, null, { ...env, EVIDENCE_TRANSFER: 'phone_upload' }).ready, false);
  assert.throws(() => assertAppleCaptureReady(false, [], mode), /REQUIRES_ADB/);
  assert.throws(() => assertAppleCaptureReady(true, [], null), /CAPTURE_MODE_INVALID/);
});

test('homepage capture accepts its keyword binding without a coordinate URL', () => {
  const variables = ['keyword','pin_id','record_start','apple_search_method'];
  const ready = (keywordKey: string) => appleMapsReadiness(true, {variables, keywordKey}, {SEARCH_MODE: 'rpa'}).ready;
  assert.equal(ready('keyword'), true);
  assert.equal(ready('record_start'), false);
  assert.doesNotThrow(() => assertAppleCaptureReady(true, variables));
});
