import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FINAL_XML_NAME, FINAL_XML_VERSION, initialTurns } from '../packages/core/conversationCapture';
import type { ConversationReport } from '../apps/nextjs/src/lib/conversationReport';
import type { CandidateObservation } from '../packages/core/conversationObservations';

// Exercise the same rendered article the browser prints, including href and cite attributes.
const { outputFiles } = buildSync({
  entryPoints: ['apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationBrief.tsx'],
  bundle:true, platform:'node', format:'cjs', jsx:'automatic', write:false,
  tsconfig:'apps/nextjs/tsconfig.json', external:['react','react-dom','lucide-react'],
  outfile:'brief.js', logLevel:'silent',
});
const component = {exports: {} as {default: typeof import('../apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationBrief').default}};
new Function('require','module','exports',outputFiles[0].text)(createRequire(import.meta.url),component,component.exports);

test('customer brief renders only turn anchors, captured passages and verified ranks', () => {
  const at='2026-12-10T13:00:00Z', name='Fern Plumbing', hash='a'.repeat(64);
  const prompts=['Which plumber is first?', 'Who works tonight?', 'What is the price?', 'Who can I book?'];
  const turns=initialTurns(prompts).map(t=>({...t,submittedAt:at,terminalAt:at,exactPromptMatch:true,state:'REPLY_OBSERVED' as const}));
  const report:ConversationReport = {
    id:'private-scan-id',status:'COMPLETED',targetBusiness:name,keyword:prompts[0],createdAt:at,totalPins:1,
    pins:[{id:'private-point-id',lat:1,lng:2,city:'Example',stateCode:'FL',status:'COMPLETED',insights:{conversation:{prompts,
      progress:{session:'TERMINAL',templateVersion:FINAL_XML_VERSION,turns,
        artifacts:[{name:FINAL_XML_NAME,sha256:hash,at,bytes:1234,contentType:'application/xml'}]}}}}],
  };
  const observed=(turn:number,digest:string,excerpt:string):CandidateObservation=>({
    pinId:report.pins[0].id,turn,sha256:digest,state:'XML_REPLY',mentions:[true],openingMentions:null,links:null,reason:null,
    finalXml:{name:FINAL_XML_NAME,sha256:digest,excerpt},
  });
  const observations:CandidateObservation[]=[
    {...observed(1,hash,'2. Fern Plumbing'),rank:2},
    {...observed(2,hash,'Fern Plumbing is available tonight.'),
      branchEvidence:{signals:[],offers:[{text:'Would you like to compare prices?',branches:['price']}]}},
    {...observed(3,'b'.repeat(64),'Private stale excerpt'),rank:9},
    {...observed(4,hash,'Customers can call the other provider.'),mentions:[null],absenceReviewKey:'c'.repeat(64),targetAbsenceVerified:true},
  ];
  const html=renderToStaticMarkup(createElement(component.exports.default,{
    report,data:{names:[name],observations,generatedAt:at},
  }));
  assert.match(html,/Observed rank #2/);
  const withRecommendation=renderToStaticMarkup(createElement(component.exports.default,{
    report,data:{names:[name],observations:[{...observations[0],recommendation:{excerpt:'We recommend Fern Plumbing above these providers.'}},...observations.slice(1)],generatedAt:at},
  }));
  assert.match(withRecommendation,/R · Recommended · List rank #2/);
  assert.match(withRecommendation,/We recommend Fern Plumbing above these providers\./);
  assert.match(withRecommendation,/Turns with an observed rank<\/dt><dd>1<\/dd>/);
  assert.match(html,/M · Named in reply<\/span>/);
  assert.equal([...html.matchAll(/Rank unknown<\/span>/g)].length,1);
  assert.match(html,/20\+ · Not found<\/span>/);
  assert.match(html,/Confirmed by reviewing the full turn recording/);
  assert.ok(!html.includes('c'.repeat(64)));
  assert.match(html,/2\. Fern Plumbing/);
  assert.match(html,/Would you like to compare prices\?/);
  const links=[...html.matchAll(/\bhref="([^"]+)"/g)].map(match=>match[1]);
  assert.ok(links.length>0);
  for(const href of links) {
    assert.ok(href.startsWith('#'));
    assert.ok(html.includes('id="'+href.slice(1)+'"'));
  }
  assert.doesNotMatch(html,/\bXML\b|sha256|\/api\/|\.xml|\bcite=|private-(point|scan)-id|Private stale excerpt|rank #9/i);
  assert.ok(!html.includes(hash));
});
