import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FINAL_XML_NAME,FINAL_XML_VERSION,initialTurns } from '../packages/core/conversationCapture';
import type { CandidateObservation } from '../packages/core/conversationObservations';
import type { ConversationReport } from '../apps/nextjs/src/lib/conversationReport';

const path='apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationPointTurnReceipt.tsx';
const {outputFiles}=buildSync({entryPoints:[path],bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,
  tsconfig:'apps/nextjs/tsconfig.json',external:['react','react-dom','lucide-react'],outfile:'drawer.js'});
const compiled={exports:{} as {default:typeof import('../apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationPointTurnReceipt').default}};
new Function('require','module','exports',outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports);

test('point receipt binds the four prompts, lead and captured-list changes to one point and matching receipt',()=>{
  const at='2026-12-10T13:00:00Z',hash='a'.repeat(64);
  const prompts=['Who is in the area?','Who is open now?','What are prices?','Who should I call?'];
  const report:ConversationReport={id:'scan',targetBusiness:'Cedar Heat',keyword:prompts[0],status:'COMPLETED',createdAt:at,
    pins:[{id:'p1',lat:1,lng:2,city:'',stateCode:'',status:'COMPLETED',insights:{conversation:{prompts,
      progress:{session:'TERMINAL',templateVersion:FINAL_XML_VERSION,
        turns:initialTurns(prompts).map((t,i)=>({...t,submittedAt:i<3?at:null,exactPromptMatch:i<3})),
        artifacts:[{name:FINAL_XML_NAME,sha256:hash,at,bytes:100,contentType:'application/xml'}]}}}}]};
  const observed=(turn:number,names:string[]):CandidateObservation=>({pinId:'p1',turn,state:'XML_REPLY',sha256:hash,
    mentions:[true],openingMentions:null,links:null,reason:null,finalXml:{name:FINAL_XML_NAME,sha256:hash,excerpt:'Turn '+turn+' excerpt.'},
    competitorRoster:{source:'place_cards',names}});
  const rows=[observed(1,['Fir Mechanical LLC','Oak Plumbing']),{...observed(2,['Fir Mechanical','Ash Heating']),rank:2,rankSource:'place_cards' as const,
    recommendation:{excerpt:'We recommend Cedar Heat.'}},{...observed(3,[]),sha256:'b'.repeat(64)}];
  const render=(turn:number,observations=rows)=>renderToStaticMarkup(createElement(compiled.exports.default,{report,point:report.pins[0],turn,
    data:{names:['Cedar Heat'],observations,generatedAt:at},loading:false,onTurn(){}}));
  const t2=render(2);
  assert.equal((t2.match(/aria-pressed=/g)??[]).length,4);
  assert.match(t2,/Exact submitted prompt/);
  assert.match(t2,/Who is open now\?/);
  assert.match(t2,/Business card position · #2/);
  assert.match(t2,/We recommend Cedar Heat\./);
  assert.match(t2,/Turn 2 excerpt\./);
  assert.match(t2,/Entered the captured list<\/dt><dd>Ash Heating/);
  assert.match(t2,/Left the captured list<\/dt><dd>Oak Plumbing/);
  assert.doesNotMatch(t2,/Fir Mechanical/);
  const t3=render(3);
  assert.match(t3,/Comparison incomplete/);
  assert.match(t3,/No verified reply excerpt/);
  assert.doesNotMatch(t3,/Turn 3 excerpt|Left the captured list/);
  assert.match(render(4),/Planned prompt/);
  assert.match(render(2,[{...rows[0],competitorRoster:{source:'ordered_list',names:[]}},rows[1]]),/Comparison incomplete/);
});
