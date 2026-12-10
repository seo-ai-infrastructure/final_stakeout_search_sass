import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { initialTurns, artifactType, type ConversationReceipt } from '../packages/core/conversationCapture';
import type { CandidateObservation } from '../packages/core/conversationObservations';
import { investigateConversation } from '../apps/nextjs/src/lib/conversationInvestigator';
import type { InvestigatorScan as ConversationReport } from '../apps/nextjs/src/lib/conversationScanAccess';

const questions = ['Who is local?', 'Who is open tonight?', 'Compare pricing', 'How do I contact them?'];
const names = ['Example Plumbing', 'Other Plumbing'];
const scanId = 'scan-1';

function capturedPin(id: string, mentions: (boolean | null)[], prompts = questions) {
  const turns = initialTurns(prompts);
  const artifacts: ConversationReceipt[] = [];
  const observations: CandidateObservation[] = [];
  function save(name: string) {
    const sha256 = createHash('sha256').update(id + name).digest('hex');
    artifacts.push({ name, key: `scans/${scanId}/conversation/${id}/attempt-1/artifacts/${name}`,
      bytes: 45, at: '2026-12-08T00:00:00Z', sha256, contentType: artifactType(name) });
    return sha256;
  }
  save('video_001.mp4');
  for (const [index, value] of mentions.entries()) {
    if (value === null) continue;
    const turn = turns[index];
    turn.submittedAt = '2026-12-08T00:00:00Z';
    turn.state = 'CANDIDATE_UNVERIFIED';
    turn.exactPromptMatch = true;
    turn.candidateReview = 'UNVERIFIED_CLIPBOARD_CANDIDATE';
    const sha256 = save(turn.turn + '.copy_candidate.txt');
    save(turn.turn + '_0001_turn_complete.xml');
    observations.push({ pinId: id, turn: index + 1, state: 'READABLE_CANDIDATE', reason: null,
      sha256, mentions: [value, !value], openingMentions: [false, false], links: [] });
  }
  const pin = { id, status: 'COMPLETED', lat: 28, lng: -81, city: 'Example', stateCode: 'FL',
    insights: { conversation: { prompts, progress: { attemptId: 'attempt-1', session: 'done', turns, artifacts, errors: [] } } } };
  return {pin, observations};
}
function run(points: ReturnType<typeof capturedPin>[], override: Partial<ConversationReport> = {}, watchNames = names) {
  const report: ConversationReport = { id: scanId, status: 'COMPLETED', keyword: questions[0], targetBusiness: names[0],
    createdAt: '2026-12-08T00:00:00Z', pins: points.map(p => p.pin), ...override };
  return investigateConversation(report, { names: watchNames, observations: points.flatMap(p => p.observations) });
}

test('compares adjacent turns on each pin and links both exact attempt-bound text receipts', () => {
  const a = capturedPin('alpha', [true, false, false, false]);
  const b = capturedPin('beta', [false, true, true, true]);
  const result = run([a,b]);
  assert.deepEqual([result.readableTurns, result.comparablePairs, result.lossCount], [8, 6, 1]);
  const [loss, gain] = result.findings;
  assert.deepEqual([loss.pinId, loss.turn, loss.prompt, loss.kind, gain.pinId, gain.kind], ['alpha',2,questions[1],'loss','beta','gain']);
  assert.deepEqual(loss.receipts.filter(r => r.name.endsWith('.txt')).map(r => [r.pinId, r.turn, r.name, r.sha256]),
    a.observations.slice(0,2).map(r => [r.pinId, r.turn, 't0' + r.turn + '.copy_candidate.txt', r.sha256]));
  assert.match(loss.detail, /Other Plumbing/);
  assert.doesNotMatch(loss.detail, /recommend|replaced/i);
  assert.match(loss.receipts.find(r => r.name.endsWith('.mp4'))!.label, /Point recording/);
});

test('counts repeated changes only for the same full prompt prefix, same turn and eligible starting state', () => {
  const a = capturedPin('a', [false,true,false,false]);
  const b = capturedPin('b', [false,true,false,true]);
  const c = capturedPin('c', [true,true,true,true]);
  const d = capturedPin('d', [false,true,false,false], ['Another initial search', ...questions.slice(1)]);
  const e = capturedPin('e', [false,false,false,false]);
  const f = capturedPin('f', [false,true,null,false]);
  const result = run([a,b,c,d,e,f]);
  assert.match(result.findings.find(row => row.pinId === 'a' && row.kind === 'loss')!.detail, /2 of 3 points/);
  assert.doesNotMatch(result.findings.find(row => row.pinId === 'd' && row.kind === 'loss')!.detail, /same change/);
});

test('missing turns stay unknown even between opposing readable observations, with a single rerun suggestion', () => {
  const a = capturedPin('p1', [true,null,false,null]);
  const b = capturedPin('p2', [false,null,false,null]);
  const result = run([a,b]);
  assert.equal(result.lossCount, 0);
  assert.equal(result.comparablePairs, 0);
  assert.deepEqual(result.findings.map(f => [f.kind, f.turn]), [['gap',2],['gap',2]]);
  assert.match(result.nextStep, /point 1 at T2/);
  assert.match(run([a], {status:'RUNNING'}).nextStep, /when the active scan finishes/);
});

test('unresolvable receipts, mismatched snapshots and wrong-target observations cannot produce a loss', () => {
  const point = capturedPin('p', [true,false,false,false]);
  const files = point.pin.insights.conversation.progress.artifacts;
  const copy = files.find(f => f.name === 't02.copy_candidate.txt')!;
  copy.key = copy.key.replace('/p/', '/another-pin/');
  const xml = files.find(f => f.name === 't03_0001_turn_complete.xml')!;
  xml.key = xml.key.replace('/attempt-1/', '/old-attempt/');
  point.observations[3].sha256 = '0'.repeat(64);
  const result = run([point], {totalPins:9});
  assert.equal(result.totalPins, 9);
  assert.equal(result.readableTurns, 1);
  assert.equal(result.lossCount, 0);
  assert.ok(result.findings.every(f => !f.receipts.some(r => r.name === copy.name || r.name === xml.name)));
  assert.equal(run([point], {}, ['A different target']).readableTurns, 0);
});

test('all unreadable turns offer capture context without a recommendation, rank or fabricated link', () => {
  const a = capturedPin('p', [true,true,true,true]);
  const {progress} = a.pin.insights.conversation;
  progress.turns[0].candidateReview = 'REPEATED_CANDIDATE_REVIEW_REQUIRED';
  progress.turns[1].exactPromptMatch = false;
  progress.turns[2].submittedAt = null;
  a.observations[3].state = 'UNAVAILABLE';
  const result = run([a]);
  assert.equal(result.readableTurns, 0);
  assert.equal(result.findings[0].kind, 'gap');
  assert.match(result.findings[0].detail, /clipboard repeated/);
  assert.equal(result.findings[0].receipts.filter(r => r.name.endsWith('.xml')).length, 4);
  progress.artifacts = [];
  assert.deepEqual(run([a]).findings[0].receipts, []);
});

test('an isolated opening mention remains inspectable alongside missing follow-ups and the last available screen', () => {
  const a = capturedPin('partial', [true,null,null,null]);
  const files = a.pin.insights.conversation.progress.artifacts;
  const sample = files.find(f => f.name.endsWith('.xml'))!;
  for (const name of ['t02_0001_keyboard.xml', 't02_0003_answer_ready.xml']) {
    files.push({...sample, name, key:sample.key.replace(sample.name, name)});
  }
  const { findings, readableTurns, comparablePairs } = run([a]);
  const gap = findings[0];
  assert.deepEqual([readableTurns,comparablePairs,gap.turn], [1,0,2]);
  assert.match(gap.detail, /T1 text mentions Example Plumbing/);
  assert.match(gap.detail, /T2 is unknown/);
  assert.ok(gap.receipts.some(r => r.turn === 1 && r.name === 't01.copy_candidate.txt'));
  assert.ok(gap.receipts.some(r => r.name === 't02_0003_answer_ready.xml'));
  assert.ok(!gap.receipts.some(r => r.name.includes('keyboard')));
});

test('positive screen evidence can qualify a text loss only for the same pin, turn and digest', () => {
  const a = capturedPin('p', [true,false,true,true]);
  const source = a.pin.insights.conversation.progress.artifacts.find(file => file.name.startsWith('t02_'))!;
  const evidence = {pinId:'p',turn:2,receiptName:source.name,sha256:source.sha256,snippet:'Example Plumbing serves the area.'};
  const scan: ConversationReport = { id:scanId, pins:[a.pin], status:'COMPLETED', createdAt:'2026-12-08T00:00:00Z',
    keyword:questions[0], targetBusiness:names[0] };
  const investigate = (screen:typeof evidence[]) => investigateConversation(scan, {names,observations:a.observations}, screen);
  const loss = investigate([evidence]).findings.find(f => f.kind === 'loss')!;
  assert.equal(loss.screenEvidence?.[0].snippet, evidence.snippet);
  assert.match(loss.detail, /screen still shows the name/);
  assert.ok(loss.receipts.some(r => r.name === evidence.receiptName && r.sha256 === evidence.sha256));
  const other = investigate([{...evidence,pinId:'wrong'}, {...evidence,turn:3}, {...evidence,sha256:'0'.repeat(64)}]);
  assert.ok(other.findings.every(f => !f.screenEvidence));
});

test('bounded final XML attaches the exact reply excerpt and receipt while unmentioned and unbounded answers stay unknown', async () => {
  const { FINAL_XML_NAME, FINAL_XML_VERSION } = await import('../packages/core/conversationCapture');
  const { readFinalConversationXml } = await import('../packages/core/conversationFinalXml');
  const { observeFinalXmlReply } = await import('../packages/core/conversationObservations');
  const node = (text:string,cls='android.widget.TextView') =>
    `<node text="${text}" class="${cls}" package="com.google.android.googlequicksearchbox"/>`;
  const bounded = (question:string,body:string) => node('AI Mode reply for '+question)+node(body)+
    node('More options for response: '+question,'android.widget.Button');
  const xml='<hierarchy>'+bounded(questions[0],'Example Plumbing is open.')+
    bounded(questions[1],'Other Plumbing answers at night.')+
    node('AI Mode reply for '+questions[2])+node('Example Plumbing from an incomplete reply.')+'</hierarchy>';
  const digest=createHash('sha256').update(xml).digest('hex');
  const point=capturedPin('p',[true,true,true,true]).pin;
  const progress={...point.insights.conversation.progress,templateVersion:FINAL_XML_VERSION,artifacts:[
    {name:FINAL_XML_NAME, key:'scans/'+scanId+'/conversation/p/attempt-1/artifacts/'+FINAL_XML_NAME,
     at:'2026-12-08T00:00:00Z', contentType:'application/xml',bytes:Buffer.byteLength(xml),sha256:digest}]};
  const scan:ConversationReport={id:scanId,createdAt:'2026-12-08T00:00:00Z',keyword:questions[0],targetBusiness:names[0],
    status:'PARTIAL',pins:[{...point,insights:{conversation:{prompts:questions,progress}}}]};
  const rows=readFinalConversationXml(xml,questions).map((reply,i)=>observeFinalXmlReply('p',i+1,progress.turns[i],reply,digest,names));
  const investigate=()=>investigateConversation(scan,{names,observations:rows});
  const result=investigate();
  assert.deepEqual([result.finalXmlPoints,result.readableTurns,result.comparablePairs,result.lossCount],[1,2,0,0]);
  assert.deepEqual(result.findings.map(f=>[f.turn,f.kind]),[[1,'mention'],[2,'gap'],[3,'gap'],[4,'gap']]);
  assert.equal(result.findings[0].xmlExcerpt,'Example Plumbing is open.');
  assert.equal(result.findings[1].xmlExcerpt,'Other Plumbing answers at night.');
  assert.match(result.findings[1].detail,/names Other Plumbing/);
  assert.equal(result.findings[2].xmlExcerpt,undefined);
  assert.ok(result.findings.every(f=>f.receipts.some(r=>r.name===FINAL_XML_NAME&&r.sha256===digest&&r.pinId==='p')));
  rows[0].sha256='0'.repeat(64);
  assert.ok(investigate().findings.every(f=>f.kind==='gap'));
  progress.artifacts[0].key=progress.artifacts[0].key.replace('/p/','/other/');
  assert.ok(investigate().findings.every(f=>!f.receipts.length && !f.xmlExcerpt));
});

test('one failed archive is retryable once per file and does not erase other points or convert gaps into losses', async () => {
  const {FINAL_XML_NAME,FINAL_XML_VERSION}=await import('../packages/core/conversationCapture');
  const {readConversationObservations}=await import('../apps/nextjs/src/lib/conversationEvidence');
  const xml='<hierarchy>'+['AI Mode reply for '+questions[0],names[0]+' is open.','More options for response: '+questions[0]].map((s,i)=>
    `<node package="com.google.android.googlequicksearchbox" class="${i===2?'android.widget.Button':'android.widget.TextView'}" text="${s}"/>`).join('')+'</hierarchy>';
  const sha256=createHash('sha256').update(xml).digest('hex');
  const pins=['unreadable','readable','missing'].map(id=>{
    const pin=capturedPin(id,[true,true,true,true]).pin;
    const archive={name:FINAL_XML_NAME,contentType:'application/xml',at:'2026-12-08T00:00:00Z',bytes:Buffer.byteLength(xml),sha256,
      key:'scans/'+scanId+'/conversation/'+id+'/attempt-1/artifacts/'+FINAL_XML_NAME};
    return {...pin,insights:{conversation:{prompts:questions,progress:{...pin.insights.conversation.progress,
      templateVersion:FINAL_XML_VERSION,artifacts:id==='missing'?[]:[archive]}}}};
  });
  const scan:ConversationReport={id:scanId,keyword:questions[0],targetBusiness:names[0],status:'PARTIAL',createdAt:'2026-12-08',pins};
  let blocked=true;
  const read=async (_scan:string,id:string) => {
    if(blocked && id==='unreadable')throw Error('Private provider message');
    return xml;
  };
  const partial=await readConversationObservations(scan,[],undefined,read);
  assert.equal(partial.readFailureCount,1);
  assert.equal(partial.observations.filter(o=>o.readError).length,4);
  const investigation=investigateConversation(scan,partial);
  assert.equal(investigation.readFailureCount,1);
  assert.match(investigation.nextStep,/Retry the evidence/);
  assert.equal(investigation.findings.filter(f=>f.kind==='mention').length,1);
  assert.ok(!JSON.stringify(investigation).includes('Private provider message'));
  blocked=false;
  const repaired=await readConversationObservations(scan,[],undefined,read);
  assert.equal(repaired.readFailureCount,0);
  assert.equal(investigateConversation(scan,repaired).findings.filter(f=>f.kind==='mention').length,2);
  assert.ok(repaired.observations.filter(o=>o.pinId==='missing').every(o=>!o.readError));
});
