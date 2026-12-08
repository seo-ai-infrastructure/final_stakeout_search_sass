import test from 'node:test';
import assert from 'node:assert/strict';
import { literalMention,analyzeCandidate,aggregateObservations,type CandidateObservation } from '../packages/core/conversationObservations';
test('literal mention does not match a substring or certify a recommendation',()=>{
 assert.equal(literalMention("Example's Plumbing — not recommended","Example's Plumbing"),true);
 assert.equal(literalMention('A plumber','plumb'),false);
 assert.equal(literalMention('EXAMPLE  Plumbing','example plumbing'),true);
});
test('links are literal, deduplicated, and stripped of query strings',()=>{
 const x=analyzeCandidate('Example Plumbing https://example.com/service?token=abc https://example.com/service#more https://user:pw@example.net/a',['Example Plumbing','Other']);
 assert.deepEqual(x.mentions,[true,false]);assert.deepEqual(x.links,[{url:'https://example.com/service',domain:'example.com'}]);
});
test('unknown turns are excluded from retention denominators',()=>{
 const r=(pinId:string,turn:number,seen:boolean|null):CandidateObservation=>({pinId,turn,state:seen===null?'UNAVAILABLE':'READABLE_CANDIDATE',reason:null,sha256:null,mentions:seen===null?null:[seen],openingMentions:seen===null?null:[seen],links:seen===null?null:[]});
 const data=[r('a',1,true),r('a',2,null),r('a',3,true),r('a',4,true),r('b',1,true),r('b',2,true),r('b',3,true),r('b',4,true)];
 const x=aggregateObservations(data,0);assert.equal(x.full,1);assert.equal(x.retention,1);assert.equal(x.byTurn[1].readable,1);
 assert.equal(aggregateObservations([r('a',1,null)],0).retention,null);
});
