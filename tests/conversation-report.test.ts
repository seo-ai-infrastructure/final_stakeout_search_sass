import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceCounts, reportTurns, turnArtifacts, compareConversationReports, type ConversationReport } from '../apps/nextjs/src/lib/conversationReport';
const make=(id:string):ConversationReport=>({id,keyword:'test query',targetBusiness:'Example business',status:'FAILED',createdAt:'2026-12-08T00:00:00Z',pins:[{id:'pin',status:'FAILED',lat:28,lng:-81,city:'Example',stateCode:'FL',lastError:'NO_ATTEMPT_DIRECTORY',insights:{conversation:{prompts:['one','two','three','four']}}}]});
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
