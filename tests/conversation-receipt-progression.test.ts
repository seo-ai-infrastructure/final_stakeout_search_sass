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

function fixture() {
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
  const render=(turn:number,observations:CandidateObservation[]=rows,recordingHref?:string)=>renderToStaticMarkup(
    createElement(compiled.exports.default,{report,point:report.pins[0],turn,recordingHref,
      data:{names:['Cedar Heat'],observations,generatedAt:at},loading:false,onTurn(){}}));
  return {render,rows,prompts,hash};
}

function timelineRows(markup:string) {
  return Array.from(markup.matchAll(/<li data-turn="([1-4])"[^>]*>([\s\S]*?)<\/li>/g),match=>match[2]);
}

test('all four prompts and their own evidence are visible in order, with selected-turn detail',()=>{
  const {render,rows,prompts}=fixture();
  const t2=render(2);
  const timeline=timelineRows(t2);
  assert.equal(timeline.length,4);
  assert.equal((t2.match(/aria-pressed=/g)??[]).length,4);
  assert.match(t2,/<li data-turn="2" aria-current="step"/);
  for (const [index,row] of timeline.entries()) {
    assert.ok(row.includes(prompts[index]));
    assert.match(row,index<3?/Exact submitted prompt/:/Planned prompt/);
  }
  assert.match(timeline[0],/Turn 1 excerpt/);
  assert.match(timeline[0],/Mentioned without a list rank/);
  assert.match(timeline[1],/Lead recommendation · Business card position · #2/);
  assert.match(timeline[1],/We recommend Cedar Heat\./);
  assert.match(timeline[1],/<details[^>]*><summary>Turn 2 evidence<\/summary>/);
  assert.match(timeline[1],/Turn 2 excerpt\./);
  assert.match(timeline[2],/No verified reply excerpt/);
  assert.doesNotMatch(timeline[2],/Turn 3 excerpt/);
  assert.match(timeline[3],/Rank unknown/);
  assert.doesNotMatch(timeline[3],/20\+/);
  assert.match(t2,/Entered the captured list<\/dt><dd>Ash Heating/);
  assert.match(t2,/Left the captured list<\/dt><dd>Oak Plumbing/);
  assert.doesNotMatch(t2,/Fir Mechanical/);
  const t3=render(3);
  assert.match(t3,/Comparison incomplete/);
  assert.doesNotMatch(t3,/Turn 3 excerpt|Left the captured list/);
  assert.match(render(2,[{...rows[0],competitorRoster:{source:'ordered_list',names:[]}},rows[1]]),/Comparison incomplete/);
});

test('keeps a verified absence, unknown and long captured quote distinct at every turn',()=>{
  const {render,rows,hash}=fixture();
  const complete='A long opening sentence. '.repeat(10)+'The qualified recommendation appears at the end.';
  const observations=[
    {...rows[0],mentions:[null],finalXml:{name:FINAL_XML_NAME,sha256:hash,excerpt:complete}},
    {...rows[0],turn:2,mentions:[null],targetAbsenceVerified:true as const,absenceReviewKey:'c'.repeat(64)},
    {...rows[0],turn:3,pinId:'different-point',finalXml:{name:FINAL_XML_NAME,sha256:hash,excerpt:'Wrong pin reply'}},
  ];
  const active=timelineRows(render(1,observations));
  assert.match(active[0],/Rank unknown/);
  assert.match(active[0],/<details/);
  assert.ok(active[0].includes(complete));
  assert.match(active[1],/20\+ · Not found/);
  assert.match(active[2],/No verified reply excerpt/);
  assert.doesNotMatch(active[2],/Wrong pin reply|20\+/);
  const switched=timelineRows(render(2,observations));
  assert.match(switched[0],/A long opening sentence/);
  assert.doesNotMatch(switched[0],/qualified recommendation appears|<details/);
});

test('links only the original point recording supplied by the authenticated report',()=>{
  const {render,rows}=fixture();
  const missing=render(1);
  assert.match(missing,/No recording for this attempt/);
  assert.doesNotMatch(missing,/<a /);
  const href='/api/admin/conversations/scan/artifact?pinId=p1&attempt=current&name=session.mp4';
  const available=render(1,rows,href);
  assert.match(available,/href="\/api\/admin\/conversations\/scan\/artifact\?pinId=p1&amp;attempt=current&amp;name=session.mp4"/);
  assert.match(available,/View point recording/);
  assert.doesNotMatch(available,/No recording for this attempt/);
});
