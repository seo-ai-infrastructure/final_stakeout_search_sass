import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConversationReport } from '../apps/nextjs/src/lib/conversationReport';
import type { CandidateObservation, ObservedCompetitor } from '../packages/core/conversationObservations';
import { FINAL_XML_NAME, FINAL_XML_VERSION, initialTurns } from '../packages/core/conversationCapture';

const path = 'apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationTurnCompetitors.tsx';
const {outputFiles} = buildSync({
  entryPoints:[path],bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,
  tsconfig:'apps/nextjs/tsconfig.json',external:['react','react-dom','lucide-react'],outfile:'panel.js',
});
const component = {exports:{} as {default:typeof import('../apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationTurnCompetitors').default}};
new Function('require','module','exports',outputFiles[0].text)(createRequire(import.meta.url),component,component.exports);

test('the four competitor lists bind to the current point, turn and capture while preserving verified empty and unavailable states', () => {
  const hash = 'a'.repeat(64), stale = 'b'.repeat(64), at = '2026-12-10T13:00:00Z';
  const prompts = ['Local service','Open now','Compare price','Next steps'];
  const report: ConversationReport = {
    id:'test',targetBusiness:'Elm Heating',keyword:prompts[0],status:'COMPLETED',createdAt:at,
    pins:['p1','p2'].map(id=>({id,lat:1,lng:2,city:'',stateCode:'',status:'COMPLETED',
      insights:{conversation:{prompts,progress:{session:'TERMINAL',turns:initialTurns(prompts),templateVersion:FINAL_XML_VERSION,
        artifacts:[{name:FINAL_XML_NAME,sha256:hash,at,bytes:1234,contentType:'application/xml'}]}}}})),
  };
  const ranked:ObservedCompetitor={name:'Birch Mechanical',source:'place_cards',rank:4,excerpt:'Birch Mechanical Rated 4.2 out of 5'};
  const mentioned:ObservedCompetitor={name:'Spruce Air',source:'mention',rank:null,excerpt:'Spruce Air also serves the area.'};
  const row=(pinId:string,turn:number,digest:string,competitors:ObservedCompetitor[]):CandidateObservation=>({
    pinId,turn,sha256:digest,state:'XML_REPLY',competitors,mentions:[null],links:null,openingMentions:null,reason:null,
    finalXml:{name:FINAL_XML_NAME,sha256:digest,excerpt:'Retained reply.'},
  });
  const html=renderToStaticMarkup(createElement(component.exports.default,{report,point:report.pins[0],
    data:{names:[report.targetBusiness],generatedAt:at,observations:[
      row('p2',1,hash,[{...ranked,name:'Other point'}]),row('p1',3,stale,[{...ranked,name:'Old capture'}]),
      row('p1',2,hash,[]),row('p1',1,hash,[mentioned,ranked]),
    ]},loading:false,failed:false,onInspect(){} }));
  assert.equal([...html.matchAll(/aria-label="Turn [1-4] competitors"/g)].length,4);
  assert.ok(html.indexOf(ranked.name) >= 0 && html.indexOf(ranked.name) < html.indexOf(mentioned.name));
  assert.match(html,/Observed rank 4/);
  assert.match(html,/Mention only/);
  assert.match(html,/Birch Mechanical Rated 4.2 out of 5/);
  assert.match(html,/Inspect point 1, turn 1/);
  assert.match(html,/No competitors identified in this captured reply/);
  assert.equal([...html.matchAll(/Competitor evidence is unavailable for this turn/g)].length,2);
  assert.doesNotMatch(html,/Other point|Old capture|\.xml|sha256|\/api\//);
});
