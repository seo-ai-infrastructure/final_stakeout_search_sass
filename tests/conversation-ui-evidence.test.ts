import test from 'node:test';
import assert from 'node:assert/strict';
import { collectConversationUiEvidence, displayedBusinessSnippet } from '../apps/nextjs/src/lib/conversationUiEvidence';
import type { InvestigatorScan as ConversationReport } from '../apps/nextjs/src/lib/conversationScanAccess';
import { initialTurns, type ConversationReceipt } from '../packages/core/conversationCapture';
import type { CandidateObservation } from '../packages/core/conversationObservations';

const business = "Example's Plumbing";
const prompts = ['Best plumbers?', "Does Example's Plumbing work tonight?", 'What will it cost?', 'How can I book?'];
const node = (attrs: string, children = '') =>
  `<node package="com.google.android.googlequicksearchbox" class="android.widget.TextView" bounds="[0,1][160,130]" ${attrs}>${children}</node>`;
const screen = (...nodes: string[]) => '<hierarchy rotation="0">' + nodes.join('') + '</hierarchy>';
const answer = "Example’s Plumbing &amp; Drain offers water heater repair.";
const answerNode = node('text="' + answer + '"');
const extract = (xml: string) => displayedBusinessSnippet(xml, business, prompts);

test('XML fallback cites displayed response text with original punctuation and entity decoding', () => {
  assert.equal(extract(screen(node('text="' + prompts[1] + '"'), answerNode)), answer.replace('&amp;', '&'));
  assert.equal(extract(screen(node('content-desc="' + answer + '"'))), answer.replace('&amp;', '&'));
  const long = screen(node('text="' + 'Context '.repeat(60) + answer + ' Details.'.repeat(60) + '"'));
  const quote = extract(long)!;
  assert.ok(quote.includes('Example’s Plumbing'));
  assert.ok(quote.length <= 200);
});

test('query chips, prompts, foreign apps, hidden nodes and malformed documents never corroborate a name', () => {
  const internalHit = node('text="Call Example’s Plumbing."');
  for (const xml of [
    screen(node('text="You asked: Does Example’s Plumbing work tonight?"')),
    screen(node('text="Does Example’s Plumbing"')),
    screen(node('resource-id="com.google.android.googlequicksearchbox:id/search_box"', internalHit)),
    screen(node('resource-id="com.google.android.googlequicksearchbox:id/user_message"', internalHit)),
    screen(node('editable="true"', internalHit)), screen(node('visible-to-user="false"', internalHit)),
    screen(internalHit.replace('com.google.android.googlequicksearchbox', 'com.android.systemui')),
    screen(internalHit.replace('[0,1][160,130]', '[0,0][0,0]')),
    screen(internalHit.replace('android.widget.TextView', 'android.widget.EditText')),
    screen(node('text="Call Example’s Plumbingcare."')), '<!DOCTYPE foo>' + screen(internalHit),
    '<hierarchy><node></hierarchy>', screen(node('text="&lt;node text=&#34;Other shop&#34;/&gt;"')),
  ]) assert.equal(extract(xml), null);
});

test('a fallback is scoped to the exact matched submission, only runs on uncertainty, and ignores failed evidence reads', async () => {
  const turns = initialTurns(prompts).map(turn => ({...turn, submittedAt: '2026-12-08T10:00:00Z', exactPromptMatch: true}));
  turns[3].exactPromptMatch = false;
  const file = (name: string): ConversationReceipt => ({name, contentType:'application/xml', at:'2026-12-08T10:00:00Z',
    bytes:100, sha256:'a'.repeat(64), key:'scans/run/conversation/pin/attempt/artifacts/'+name});
  const names = ['t01_0001_turn_complete.xml','t02_0001_initial_response.xml','t02_0002_turn_complete.xml','t03_0001_turn_complete.xml','t04_0001_turn_complete.xml'];
  const report: ConversationReport = {id:'run',keyword:prompts[0],status:'PARTIAL',targetBusiness:business,createdAt:'2026-12-08',
    pins:[{id:'pin',rowIdx:0,colIdx:0,lat:28,lng:-81,city:'Example City',stateCode:'FL',status:'FAILED',
      insights:{conversation:{prompts,progress:{attemptId:'attempt',session:'TERMINAL',turns,artifacts:names.map(file),errors:[]}}}}]};
  const observation:CandidateObservation = {pinId:'pin',turn:1,state:'READABLE_CANDIDATE',reason:null,sha256:'a'.repeat(64),
    mentions:[true],openingMentions:null,links:null};
  const reads: string[] = [];
  const results = await collectConversationUiEvidence(report, [observation], async (scan,pin,attempt,receipt) => {
    assert.deepEqual([scan,pin,attempt],['run','pin','attempt']);
    reads.push(receipt.name);
    if (receipt.name.startsWith('t03')) throw Error('Fingerprint mismatch');
    return screen(answerNode);
  });
  assert.deepEqual(reads.sort(),[names[2],names[3]]);
  assert.deepEqual(results,[{pinId:'pin',turn:2,receiptName:names[2],sha256:'a'.repeat(64),snippet:answer.replace('&amp;', '&')}]);
});
