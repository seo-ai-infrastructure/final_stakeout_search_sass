import test from 'node:test';
import assert from 'node:assert/strict';
import { publicConversationInsights, findConversationManifest, conversationReportPinStatus, evidenceCounts, reportTurns, turnArtifacts, turnCoverage, observationFingerprint, compareConversationReports, type ConversationReport } from '../apps/nextjs/src/lib/conversationReport';
import { initialTurns, type ConversationReceipt } from '../packages/core/conversationCapture';
const make=(id:string):ConversationReport=>({id,keyword:'test query',targetBusiness:'Example business',status:'FAILED',createdAt:'2026-12-08T00:00:00Z',pins:[{id:'pin',status:'FAILED',lat:28,lng:-81,city:'Example',stateCode:'FL',insights:{conversation:{prompts:['one','two','three','four']}}}]});
test('missing evidence is not a negative semantic result and the planned chain is preserved',()=>{
 const r=make('a');assert.deepEqual(reportTurns(r).map(t=>t.prompt),['one','two','three','four']);
 assert.equal(evidenceCounts(r).files,0);assert.equal(evidenceCounts(r).candidates,0);
 assert.equal(compareConversationReports(r,make('b')).semanticComparison,null);
});
test('matched retests require exact coordinates, prompts, target, distinct terminal runs',()=>{
 const a=make('a'),b=make('b');assert.equal(compareConversationReports(a,b).comparable,true);
 assert.equal(compareConversationReports(a,a).comparable,false);
 b.pins[0].lat+=0.000001;assert.equal(compareConversationReports(a,b).comparable,false);
 b.pins[0].lat=28;b.pins[0].insights!.conversation!.prompts![1]='other';assert.equal(compareConversationReports(a,b).comparable,false);
 b.pins[0].insights!.conversation!.prompts![1]='two';b.status='RUNNING';assert.equal(compareConversationReports(a,b).comparable,false);
});
test('a turn receipt filter never assigns other turns or whole-session video to a turn',()=>{
 const a=['t01.prompt.txt','t01.copy_candidate.txt','t02_0001_capture.png','video_001.mp4'].map(name=>({name,at:'2026-12-08T00:00:00Z',sha256:'a'.repeat(64),bytes:5,contentType:'text/plain',key:'private/'+name}));
 assert.deepEqual(turnArtifacts(a,1).map(x=>x.name),['t01.prompt.txt','t01.copy_candidate.txt']);
});
const receipt=(name:string):ConversationReceipt=>({name,at:'2026-12-08T00:00:00Z',sha256:'a'.repeat(64),bytes:5,contentType:name.endsWith('.png')?'image/png':name.endsWith('.xml')?'application/xml':'text/plain',key:'private/'+name});
test('grid counts and selected-point counts cannot borrow a candidate from another point',()=>{
 const r=make('grid');r.totalPins=16;
 const turns=initialTurns(['one','two','three','four']);turns[0]={...turns[0],state:'CANDIDATE_UNVERIFIED',submittedAt:'2026-12-08T00:00:00Z',exactPromptMatch:true,candidateReview:'UNVERIFIED_CLIPBOARD_CANDIDATE'};
 r.pins[0].insights!.conversation!.progress={session:'capture',turns,artifacts:[receipt('t01.copy_candidate.txt'),receipt('t01_0001_capture.png')],errors:[]};
 r.pins.push({...make('empty').pins[0],id:'second',lat:29,insights:{conversation:{prompts:['one','two','three','four'],progress:{session:'capture',turns:initialTurns(['one','two','three','four']),artifacts:[receipt('t01_0001_capture.xml')],errors:[]}}}});
 assert.equal(evidenceCounts(r).candidates,1);assert.equal(evidenceCounts(r,'second').candidates,0);
 assert.equal(reportTurns(r,'second')[0].submittedAt,null);
 assert.deepEqual(turnCoverage(r)[0],{turn:1,total:16,submitted:1,repliesArchived:0,repliesObserved:0,candidates:1,completionXml:0});
 r.pins[0].insights!.conversation!.progress!.artifacts.push(receipt('t01_0001_turn_complete.xml'));
 assert.equal(turnCoverage(r)[0].completionXml,1);
});
test('video-first analysis refresh tracks completion XML without requiring screenshots',()=>{
 const r=make('a'),turns=initialTurns(['one','two','three','four']);
 const progress={session:'capture',turns,artifacts:[receipt('t01.copy_candidate.txt')],errors:[]};
 r.pins[0].insights!.conversation!.progress=progress;
 const before=observationFingerprint(r);
 progress.artifacts.push(receipt('t01_0001_turn_complete.xml'));
 const complete=observationFingerprint(r);assert.notEqual(complete,before);
 assert.equal(evidenceCounts(r).screenshots,0);assert.equal(evidenceCounts(r).xml,1);assert.equal(turnCoverage(r)[0].completionXml,1);
 progress.artifacts.push(receipt('t01_0002_capture.png'),receipt('t01_0002_capture.xml'));assert.equal(observationFingerprint(r),complete);
 progress.turns[0].exactPromptMatch=true;assert.notEqual(observationFingerprint(r),complete);
 const matched=observationFingerprint(r);progress.turns[1].submittedAt='2026-12-08T00:05:00Z';assert.equal(observationFingerprint(r),matched);
});
test('matched grid retest compares every coordinate and every point chain',()=>{
 const a=make('a'),b=make('b');
 a.pins.push({...make('a2').pins[0],id:'second',lat:29});b.pins.push({...make('b2').pins[0],id:'other',lat:29});
 assert.equal(compareConversationReports(a,b).comparable,true);
 b.pins[1].lat=30;assert.equal(compareConversationReports(a,b).comparable,false);
 b.pins[1].lat=29;b.pins[1].insights!.conversation!.prompts![3]='changed';assert.equal(compareConversationReports(a,b).comparable,false);
});

test('report payload keeps receipt evidence and prevents operational error and device identifiers from reaching the client',()=>{
 const hash='a'.repeat(64),when='2026-12-09T11:12:13Z',sentinel='test-private-adb-endpoint';
 const turns=initialTurns(['one','two','three','four']);turns[0].candidateReview=sentinel;
 const saved={debug:sentinel,conversation:{prompts:['one','two','three','four'],internal:sentinel,progress:{
   turns,session:'TERMINAL',rawError:sentinel,device:sentinel,errors:[{file:sentinel,reason:sentinel}],
   sessionTerminal:{at:when,state:sentinel},recordingTerminal:{reason:sentinel,completed:0,failed:1},
   artifacts:[{name:'conversation_final.xml',at:when,sha256:hash,bytes:500,contentType:'application/xml',key:sentinel}],
 }}};
 const publicData=publicConversationInsights(saved);
 assert.ok(!JSON.stringify(publicData).includes(sentinel));
 assert.equal(publicData?.conversation?.progress?.errorCount,1);
 assert.equal(publicData?.conversation?.progress?.artifacts[0].sha256,hash);
 assert.equal(publicData?.conversation?.progress?.turns[0].prompt,'one');
});

test('a rerun keeps earlier receipts addressable and separate from the current capture',()=>{
 assert.equal(conversationReportPinStatus('RERUN_PENDING'),'PENDING');
 assert.equal(conversationReportPinStatus('COMPLETED'),'COMPLETED');
 const at='2026-12-10T20:00:00Z';
 const file={name:'conversation_final.xml',sha256:'a'.repeat(64),at,bytes:128,contentType:'application/xml',key:'private-path'};
 const previous={attemptId:'first',artifacts:[file]};
 const active={attemptId:'second',artifacts:[{...file,sha256:'b'.repeat(64)}]};
 const raw={conversation:{progress:active},conversationReruns:{retry:{archivedAt:at,lastError:'private-error',progress:previous}}};
 const report=publicConversationInsights(raw)?.conversation;
 assert.equal(report?.previousCaptures?.[0].artifacts[0].sha256,file.sha256);
 assert.equal(report?.progress?.artifacts[0].sha256,active.artifacts[0].sha256);
 assert.doesNotMatch(JSON.stringify(report),/private-|lastError/);
 assert.equal(findConversationManifest(raw,'first'),previous);
 assert.equal(findConversationManifest(raw,'second'),active);
 assert.equal(findConversationManifest(raw,null),active);
 assert.equal(findConversationManifest(raw,null,file.name,file.sha256),previous);
 assert.equal(findConversationManifest(raw,null,file.name,active.artifacts[0].sha256),active);
 assert.equal(findConversationManifest(raw,'other'),undefined);
 assert.equal(findConversationManifest(raw,'../first'),undefined);
});


test('review eligibility refreshes when the recording, prompt receipt, target or terminal state changes',()=>{
  const report=make('review');
  const recording={...receipt('video_001.mp4'),contentType:'video/mp4'};
  const prompt=receipt('t03.prompt.txt');
  const progress={session:'TERMINAL',turns:initialTurns(['one','two','three','four']),artifacts:[receipt('conversation_final.xml'),prompt,recording],
    recordingTerminal:{reason:'STOPPED',completed:1,failed:0}};
  report.pins[0].insights!.conversation!.progress=progress;
  const keys=[observationFingerprint(report)];
  recording.sha256='b'.repeat(64); keys.push(observationFingerprint(report));
  prompt.sha256='c'.repeat(64); keys.push(observationFingerprint(report));
  progress.recordingTerminal.failed=1; keys.push(observationFingerprint(report));
  report.targetBusiness='Different company'; keys.push(observationFingerprint(report));
  report.pins[0].status='COMPLETED'; keys.push(observationFingerprint(report));
  assert.equal(new Set(keys).size,keys.length);
});
