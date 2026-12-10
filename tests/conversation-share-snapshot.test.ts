import test from 'node:test';
import assert from 'node:assert/strict';
import { FINAL_XML_NAME, initialTurns } from '../packages/core/conversationCapture';
import type { CandidateObservation } from '../packages/core/conversationObservations';
import type { ConversationReport } from '../apps/nextjs/src/lib/conversationReport';
import { buildConversationShareSnapshot } from '../apps/nextjs/src/lib/conversationShareSnapshot';

const at = '2026-12-01T12:00:00Z';
const digest = 'a'.repeat(64);
const prompts = ['Plumber near me', 'Who repairs water heaters?', 'Any same-day appointments?', 'Who should I call?'];
const id = 'private-database-pin';

function scan(): ConversationReport {
  const capture = {
    session: 'TERMINAL', attemptId: 'private-operation-1',
    turns: initialTurns(prompts).map(t => ({...t, submittedAt: at, exactPromptMatch: true})),
    artifacts: [
      {name: FINAL_XML_NAME, sha256: digest, at, contentType: 'application/xml', bytes: 32, key: 'private-r2-key'},
      {name: 'session_001.mp4', sha256: 'd'.repeat(64), at, contentType: 'video/mp4', bytes: 120},
    ],
  };
  const pin = {id, lat: 28, lng: -81, city: 'Lakeland', stateCode: 'FL', status: 'COMPLETED', rowIdx: 2, colIdx: 3,
    insights: {conversation: {progress: capture, prompts}, assignedDeviceId: 'private-phone'}};
  return {id: 'private-scan', status: 'COMPLETED', keyword: prompts[0], createdAt: at, targetBusiness: 'Fern Plumbing', pins: [pin]};
}

function reply(turn: number, sha256 = digest): CandidateObservation {
  return {pinId: id, turn, sha256, state: 'XML_REPLY', reason: null, mentions: [true], openingMentions: [true],
    links: [{domain: 'private-host', url: 'https://private-host/secret'}],
    finalXml: {name: FINAL_XML_NAME, sha256, excerpt: 'Fern Plumbing repairs water heaters.'}};
}

test('public snapshot preserves confirmed outcomes and competitor evidence, with fresh point labels and no receipt metadata', () => {
  const rival = {name:'Arc Plumbing', rank:4, source:'place_cards' as const, excerpt:'Arc Plumbing is fourth.', rawCapture:'private-extra'};
  const offer = {text:'Compare same-day service?', branches:['availability' as const], internalContext:'private-branch'};
  const observations: CandidateObservation[] = [
    {...reply(1), rank:2, rankSource:'place_cards', recommendation:{excerpt:'I recommend Fern Plumbing.'}, competitors:[rival],
      branchEvidence:{offers:[offer],signals:[]},
      competitorRoster:{source:'place_cards',names:['Arc Plumbing']}},
    {...reply(2), competitors:[]},
    {...reply(3), mentions:[null], targetAbsenceVerified:true, absenceReviewKey:'e'.repeat(64)},
    {...reply(4,'b'.repeat(64)), rank:1, recommendation:{excerpt:'Unrelated or old recommendation'}},
  ];
  const snapshot = buildConversationShareSnapshot(scan(),{names:['Fern Plumbing'], observations});
  const [point] = snapshot.points;
  assert.equal(point.id, 'point-1');
  assert.equal(point.rowIdx, 2);
  assert.deepEqual(point.turns.map(t => t.rank), [{kind:'recommendation',rank:2}, 'M', 'absent', null]);
  assert.deepEqual(point.turns.map(t => t.prompt), prompts);
  assert.deepEqual(point.turns.map(t => t.matrixStatus), ['Read','Read','Read','Unread']);
  assert.equal(point.turns[0].rankSource, 'place_cards');
  assert.equal(point.turns[0].recommendationExcerpt, 'I recommend Fern Plumbing.');
  assert.deepEqual(point.turns[0].competitorRoster, {source:'place_cards',names:['Arc Plumbing']});
  assert.deepEqual(point.turns[0].competitors, [{name:'Arc Plumbing',rank:4,source:'place_cards',excerpt:'Arc Plumbing is fourth.'}]);
  assert.deepEqual(point.turns[1].competitors, []);
  assert.equal(point.turns[3].competitors, null);
  assert.equal(point.turns[3].excerpt, null);
  assert.equal(point.turns[3].recommendationExcerpt, null);
  assert.equal(point.turns[0].branch.offers[0].text, 'Compare same-day service?');
  assert.equal(snapshot.branchGroups.find(group=>group.id==='availability')?.offerTurns, 1);
  assert.doesNotMatch(JSON.stringify(snapshot), /private-|\.mp4|session_001|\.xml|api\/admin|sha256|absenceReviewKey|Unrelated|[a-f0-9]{64}/);
});

test('missing and stale replies remain unknown; watching a different first name cannot produce a target rank', () => {
  const report = scan();
  const empty = buildConversationShareSnapshot(report,{names:['Fern Plumbing'],observations:[]});
  assert.equal(empty.points[0].turns.length, 4);
  assert.ok(empty.points[0].turns.every(t => t.rank === null && t.excerpt === null && t.competitors === null));
  const foreign = buildConversationShareSnapshot(report,{names:['Arc Plumbing','Fern Plumbing'],observations:[{...reply(1), rank:1}]});
  assert.equal(foreign.points[0].turns[0].rank, null);
});
