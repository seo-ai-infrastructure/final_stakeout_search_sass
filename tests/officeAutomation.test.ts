import test from 'node:test';
import assert from 'node:assert/strict';
import { officeAutomaticEligible, officeAutomationDisposition } from '../packages/core/officeAutomation';
import { OfficeRuntimeError } from '../packages/core/officeRuntime';

test('automatic briefs require the active rule revision and a future completion', () => {
  const rule={active:true,version:2,activatedAt:'2026-01-01T10:00:00.000Z'};
  const event={ruleVersion:2,sourceCompletedAt:'2026-01-01T11:00:00.000Z'};
  assert.equal(officeAutomaticEligible(rule,event),true);
  assert.equal(officeAutomaticEligible({...rule,active:false},event),false);
  assert.equal(officeAutomaticEligible({...rule,version:3},event),false);
  assert.equal(officeAutomaticEligible(rule,{...event,sourceCompletedAt:'2026-01-01T09:59:59.999Z'}),false);
  assert.equal(officeAutomaticEligible({...rule,activatedAt:'2026-01-01T12:00:00.000Z'},event),false);
});

test('capacity and entitlement blocks defer saved events; invalid scope and superseded rules cannot run', () => {
  const now=new Date('2026-01-01T10:00:00.000Z');
  const busy=officeAutomationDisposition(new OfficeRuntimeError('ACTIVE_LIMIT','Two assignments are active.'),now);
  assert.equal(busy.status,'DEFERRED');
  assert.equal(busy.nextAttemptAt.toISOString(),'2026-01-01T10:00:30.000Z');
  assert.equal(officeAutomationDisposition(new OfficeRuntimeError('ACCESS_PAUSED','Access is paused.'),now).status,'DEFERRED');
  for(const code of ['AUTOMATION_RULE_CHANGED','INVALID_SCOPE','EVIDENCE_INTEGRITY','AUTOMATION_SOURCE_UNAVAILABLE','INPUT_LIMIT','SCAN_NOT_READY'])
    assert.equal(officeAutomationDisposition(new OfficeRuntimeError(code,'Unavailable.'),now).status,'SKIPPED');
});

test('daily automatic allowance resumes on the next UTC day without losing the event', () => {
  const held=officeAutomationDisposition(new OfficeRuntimeError('AUTOMATION_DAILY_LIMIT','Daily limit reached.'),new Date('2026-12-31T23:59:00Z'));
  assert.equal(held.status,'DEFERRED');
  assert.equal(held.nextAttemptAt.toISOString(),'2027-01-01T00:01:00.000Z');
  const internal=officeAutomationDisposition(new Error('postgresql://private-credential'));
  assert.equal(internal.reason.includes('private-credential'),false);
  assert.equal(internal.status,'DEFERRED');
});
