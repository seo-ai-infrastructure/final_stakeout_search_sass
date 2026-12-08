import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceCounts,reportTurns,compareConversationReports,type ConversationReport} from '../apps/nextjs/src/lib/conversationReport';
const point=(id:string,lat:number)=>({id,status:'FAILED',lat,lng:-81,city:'Example',stateCode:'FL',lastError:null,insights:{conversation:{prompts:['one','two','three','four']}}});
const r=(id:string):ConversationReport=>({id,keyword:'one',targetBusiness:'Example',status:'FAILED',createdAt:'2026-12-08T00:00:00Z',pins:[point('a',28),point('b',28.1)]});
test('all points retain their own prompt and comparison uses complete geometry',()=>{
 const a=r('one'),b=r('two');assert.equal(evidenceCounts(a).files,0);assert.equal(reportTurns(a,'b')[0].prompt,'one');assert.equal(compareConversationReports(a,b).comparable,true);b.pins[1].lat+=0.01;assert.equal(compareConversationReports(a,b).comparable,false);
});
