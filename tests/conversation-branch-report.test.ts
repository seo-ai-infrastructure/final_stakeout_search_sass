import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {buildSync} from 'esbuild';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import { buildConversationBranchReport } from '../apps/nextjs/src/lib/conversationBranchReport';
import type { ConversationReport } from '../apps/nextjs/src/lib/conversationReport';
import { CONVERSATION_VERSION, FINAL_XML_NAME, FINAL_XML_VERSION, initialTurns } from '../packages/core/conversationCapture';
import type { CandidateObservation } from '../packages/core/conversationObservations';

const at = '2026-12-09T16:00:00Z';
const fern = 'Fern Plumbing', arc = 'Arc Plumbing';
const names = [arc, fern]; // Ensure the target is found by name, independent of its array position.
const pricePrompt = 'How much does it cost?';
const prompts = ['Please start.', pricePrompt, 'Continue.', 'Anything else?'];
const hashA = 'a'.repeat(64), hashB = 'b'.repeat(64);
type Point = ConversationReport['pins'][number];
type BranchEvidence = NonNullable<CandidateObservation['branchEvidence']>;
const offerPrice: BranchEvidence['offers'][number] = { text: 'Would you like a price estimate?', branches: ['price'] };
const offerTrust: BranchEvidence['offers'][number] = { text: 'Would you like to see customer reviews?', branches: ['trust'] };
const priceSignal: BranchEvidence['signals'][number] = { text: 'An estimate costs $25.', branches: ['price'] };

function point(id:string, digest:string|null, planned=prompts, version:string=FINAL_XML_VERSION):Point {
  const turns = initialTurns(planned).map(turn => ({...turn, submittedAt:at, terminalAt:at, exactPromptMatch:true, state:'REPLY_OBSERVED' as const}));
  const artifacts = digest ? [{name:FINAL_XML_NAME, sha256:digest, at, bytes:2048, contentType:'application/xml' as const}] : [];
  return {id,status:'COMPLETED',lat:39,lng:-82,city:'Example',stateCode:'OH',insights:{conversation:{
    prompts:planned,templateVersion:version,progress:{session:'TERMINAL',templateVersion:version,turns,artifacts}
  }}};
}

function scan(...pins:Point[]):ConversationReport {
  return {id:'scan-branch-test',status:'COMPLETED',keyword:prompts[0],targetBusiness:fern,createdAt:at,totalPins:pins.length,pins};
}

function reply(pinId:string,turn:number,sha256:string,branchEvidence?:BranchEvidence):CandidateObservation {
  return {pinId,turn,sha256,state:'XML_REPLY',mentions:[null,true],openingMentions:null,links:null,reason:null,
    finalXml:{name:FINAL_XML_NAME,sha256,excerpt:'Fern Plumbing provided an estimate.'},branchEvidence};
}

const evidence = (offers:BranchEvidence['offers'], signals:BranchEvidence['signals']=[]):BranchEvidence => ({offers,signals});

const chartPath='apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationCharts.tsx';
const {outputFiles}=buildSync({entryPoints:[chartPath],bundle:true,platform:'node',format:'cjs',jsx:'automatic',
  write:false,tsconfig:'apps/nextjs/tsconfig.json',external:['react','react-dom','lucide-react'],outfile:'charts.js'});
const charts={exports:{} as typeof import('../apps/nextjs/src/app/(dashboard)/admin/ai-conversations/ConversationCharts')};
new Function('require','module','exports',outputFiles[0].text)(createRequire(import.meta.url),charts,charts.exports);

test('reviewed absence follows the target, point, turn and current capture through the report views',()=>{
  const report=scan(point('A',hashA),point('B',hashB));
  const reviewed=(id:string,turn:number,sha:string):CandidateObservation=>({
    ...reply(id,turn,sha),mentions:[null,null],targetAbsenceVerified:true,absenceReviewKey:'c'.repeat(64),
    finalXml:{name:FINAL_XML_NAME,sha256:sha,excerpt:'Other providers offer estimates.'},
  });
  const data={names:[fern,arc],generatedAt:at,observations:[
    {...reviewed('A',1,hashA),mentions:[null,true]}, {...reviewed('B',1,hashB),targetAbsenceVerified:undefined},
    reviewed('A',2,hashB), {...reviewed('A',3,hashA),mentions:[true,null]},
    {...reviewed('A',4,hashA),mentions:[false,null],absenceReviewKey:undefined},
  ]};
  const {rows}=buildConversationBranchReport(report,data);
  assert.deepEqual(rows.map(row=>row.targetNamed),[false,null,true,null,null,null,null,null]);
  const reordered={names:[arc,fern],observations:[reviewed('A',1,hashA)]};
  assert.equal(buildConversationBranchReport(report,reordered).rows[0].targetNamed,null);

  const namesTable=renderToStaticMarkup(createElement(charts.exports.FinalXmlMentions,{report,data,onInspect(){}}));
  const [target,rival]=namesTable.split('<th scope="row">').slice(1);
  assert.match(target,/1 not mentioned/);
  assert.match(target,/1 unknown/);
  assert.match(target,/Inspect Fern Plumbing at point 1, turn 1/);
  assert.match(rival,/Inspect Arc Plumbing at point 1, turn 1/);
  assert.doesNotMatch(rival.split('</tbody>')[0],/not mentioned/i);
  const matrix=renderToStaticMarkup(createElement(charts.exports.CaptureMatrix,{report,data,pinId:'A',turn:1,onSelect(){}}));
  assert.match(matrix,/Point 1, turn 1: Business not mentioned in the reviewed turn/);
  assert.match(matrix,/Point 1, turn 4: Readable reply, business mention unknown/);
  assert.match(matrix,/Point 2, turn 1: Readable reply, business mention unknown/);
  const pointTable=renderToStaticMarkup(createElement(charts.exports.FinalXmlPointTable,{report,data,point:report.pins[0],receiptHref:null,onTurn(){}}));
  assert.equal(pointTable.split('was not mentioned in the reviewed turn').length-1,1);
  assert.match(pointTable,/Tracked-name mentions stay unknown/);
});

test('matrix cells and their key render matching recommendation, fourth-place and fifth-place colors',()=>{
  const report=scan(point('A',hashA));
  const observations=[2,4,5].map((rank,i)=>({...reply('A',i+1,hashA),mentions:[true],rank,
    ...(i===0?{recommendation:{excerpt:'I recommend Fern Plumbing.'}}:{})}));
  const data={names:[fern],generatedAt:at,observations};
  const html=renderToStaticMarkup(createElement(charts.exports.CaptureMatrix,{report,data,pinId:'A',turn:1,onSelect(){}}));
  const [cells,legend]=html.split('aria-label="Capture matrix key"');
  assert.ok(legend);
  const buttons=Array.from(cells.matchAll(/<button\b[\s\S]*?<\/button>/g),match=>match[0]);
  for(const [turn, label, color] of [[1,'R','#FACC15'],[2,'#4','#06B6D4'],[3,'#5','#8B5CF6']] as const){
    assert.match(buttons[turn-1],new RegExp(`background-color:${color};color:#090D16`, 'i'));
    assert.ok(buttons[turn-1].includes(`<strong>${label}</strong>`));
    assert.match(legend,new RegExp(`background-color:${color}[^>]*>(?:</i>)?${label}`, 'i'));
  }
  assert.match(buttons[0],/list rank #2/);
});

test('counts distinct reply turns and points even when several passages match the same branch', () => {
  const report = scan(point('A',hashA), point('B',hashB));
  const data = {names, observations:[
    reply('A',1,hashA,evidence([offerPrice,{...offerPrice,text:'Want a written quote?'}],[priceSignal,{...priceSignal,text:'Quotes are free.'}])),
    reply('A',2,hashA,evidence([offerPrice])),
    reply('B',1,hashB,evidence([offerTrust],[priceSignal])),
  ]};
  const {rows,groups,totals} = buildConversationBranchReport(report,data);
  assert.equal(rows.length,8);
  assert.deepEqual(
    [totals.plannedPoints,totals.plannedTurns,totals.submittedTurns,totals.readableXmlTurns,totals.analyzedReplyTurns,totals.analyzedPoints,totals.offeredTurns],
    [2,8,8,3,3,2,3]
  );
  const price = groups.find(g=>g.id==='price');
  assert.ok(price);
  assert.deepEqual([price.promptTurns,price.signalTurns,price.offerTurns,price.replyTurns,price.replyPoints],[2,2,2,3,2]);
  const first = rows.find(r=>r.pinId==='A'&&r.turn===1)!;
  assert.equal(first.pointNumber,1);
  assert.equal(first.submittedPrompt,prompts[0]);
  assert.deepEqual(first.named,[fern]);
  assert.equal(first.targetNamed,true);
  assert.equal(first.excerpt,data.observations[0].finalXml?.excerpt);
  assert.equal(first.sha256,hashA);
  const url = new URL(first.xmlHref!,'https://example.test');
  assert.equal(url.pathname,'/api/admin/conversations/scan-branch-test/artifact');
  assert.deepEqual(Object.fromEntries(url.searchParams),{pinId:'A',name:FINAL_XML_NAME,sha256:hashA});
  assert.equal(first.comparison,'overlap');
  assert.deepEqual(first.overlap,['price']);
  assert.equal(rows.find(r=>r.pinId==='B'&&r.turn===1)?.comparison,'different');
});

test('compares only the adjacent submitted turn at the same point; signals alone cannot match a follow-up', () => {
  const a = point('A',hashA,['Begin.','Continue.',pricePrompt,'Continue.']);
  const b = point('B',hashB,['Begin.',pricePrompt,'Continue.','Continue.']);
  const {rows} = buildConversationBranchReport(scan(a,b),{names,observations:[
    reply('A',1,hashA,evidence([offerPrice])),
    reply('A',2,hashA,evidence([],[priceSignal])),
    reply('A',4,hashA,evidence([offerPrice])),
    reply('B',1,hashB,evidence([offerPrice])),
  ]});
  const firstA=rows.find(r=>r.pinId==='A'&&r.turn===1)!;
  assert.equal(firstA.nextPrompt,'Continue.');
  assert.equal(firstA.comparison,'unknown');
  const secondA=rows.find(r=>r.pinId==='A'&&r.turn===2)!;
  assert.equal(secondA.nextPrompt,pricePrompt);
  assert.equal(secondA.comparison,'unknown');
  assert.equal(rows.find(r=>r.pinId==='B'&&r.turn===1)?.comparison,'overlap');
  const last=rows.find(r=>r.pinId==='A'&&r.turn===4)!;
  assert.equal(last.comparison,'last');
  assert.equal(last.nextPrompt,null);
  assert.deepEqual(last.overlap,[]);
});

test('an untagged offer keeps a possible match unknown while a tagged positive overlap still counts', () => {
  const untagged = {text:'Would you like to know more?',branches:[]};
  for(const [offers,comparison] of [
    [[untagged],'unknown'],
    [[offerTrust,untagged],'unknown'],
    [[offerTrust],'different'],
    [[offerPrice,untagged],'overlap'],
  ] as [BranchEvidence['offers'],string][]){
    const {rows}=buildConversationBranchReport(scan(point('A',hashA)),{names,observations:[reply('A',1,hashA,evidence(offers))]});
    assert.equal(rows[0].comparison,comparison);
  }
});

test('keeps planned prompts separate from actual submissions and never skips a missing or mismatched checkpoint', () => {
  for(const issue of ['never-submitted','mismatch','match-unknown'] as const){
    const a=point('A',hashA,['Begin.',pricePrompt,pricePrompt,'Continue.']);
    const t=a.insights!.conversation!.progress!.turns[1];
    if(issue==='never-submitted')t.submittedAt=null;
    else t.exactPromptMatch=issue==='mismatch'?false:null;
    const {rows,totals}=buildConversationBranchReport(scan(a),{names,observations:[
      reply('A',1,hashA,evidence([offerPrice])),reply('A',2,hashA,evidence([offerPrice])),
    ]});
    assert.equal(totals.submittedTurns,3);
    assert.equal(rows[1].evidenceState,'noExcerpt');
    assert.deepEqual(rows[1].offers,[]);
    assert.deepEqual(rows[1].promptBranches,[]);
    assert.equal(rows[1].plannedPrompt,pricePrompt);
    assert.equal(rows[1].submittedPrompt,null);
    assert.equal(rows[0].nextPrompt,null);
    assert.equal(rows[0].comparison,'unknown');
  }
});

test('classifies missing, unread, failed, unattributable, older unanalysed, and analysed-empty receipts separately', () => {
  const report=scan(point('A',hashA),point('B',null));
  const none=buildConversationBranchReport(report,null);
  assert.equal(none.rows[0].evidenceState,'unread');
  assert.equal(none.rows.find(r=>r.pinId==='B')?.evidenceState,'noArchive');
  const unavailable:CandidateObservation={...reply('A',3,hashA),state:'UNAVAILABLE',mentions:null,
    finalXml:{name:FINAL_XML_NAME,sha256:hashA,excerpt:null},reason:'No attributable reply text'};
  const empty={...reply('A',2,hashA,evidence([])),mentions:[true,null]};
  const result=buildConversationBranchReport(report,{names,observations:[
    reply('A',1,hashA),empty,unavailable,{...unavailable,turn:4,readError:'RECEIPT_READ_FAILED'},
  ]});
  assert.deepEqual(result.rows.filter(r=>r.pinId==='A').map(r=>r.evidenceState),['notAnalyzed','ready','noExcerpt','failed']);
  assert.deepEqual([result.totals.readableXmlTurns,result.totals.analyzedReplyTurns,result.totals.analyzedPoints,result.totals.offeredTurns],[2,1,1,0]);
  assert.deepEqual(result.rows[1].named,[arc]);
  assert.equal(result.rows[1].targetNamed,null);
});

test('receipts and observations cannot cross pin, turn, SHA or legacy capture boundaries', () => {
  const a=point('A',hashA), b=point('B',hashB), old=point('C',null,prompts,CONVERSATION_VERSION);
  old.insights!.conversation!.progress!.artifacts=[{name:'t01.copy_candidate.txt',sha256:hashA,at,bytes:128,contentType:'text/plain; charset=utf-8'}];
  const result=buildConversationBranchReport(scan(a,b,old),{names,observations:[
    reply('A',1,hashB,evidence([offerPrice])), reply('unrequested-pin',2,hashA,evidence([offerPrice])),
    {...reply('A',3,hashB,evidence([offerPrice])),sha256:hashA},
    {...reply('A',4,hashA,evidence([offerPrice])),sha256:hashB},
    reply('B',5,hashB,evidence([offerPrice])), reply('C',1,hashA,evidence([offerPrice])),
    {...reply('C',2,hashA,evidence([offerPrice])),state:'READABLE_CANDIDATE',finalXml:undefined},
  ]});
  for(const row of result.rows){
    assert.deepEqual(row.offers,[]);
    assert.deepEqual(row.signals,[]);
    assert.equal(row.targetNamed,null);
    assert.equal(row.excerpt,null);
    assert.equal(row.evidenceState,row.pinId==='C'?'legacy':'unread');
    if(row.pinId==='C')assert.equal(row.xmlHref,null);
  }
  assert.equal(result.totals.analyzedReplyTurns,0);
  assert.equal(result.totals.readableXmlTurns,0);
});

test('branch action catalog covers the six categories independently of any observed text', () => {
  const scanA=scan(point('A',hashA));
  const empty=buildConversationBranchReport(scanA,null);
  const observed=buildConversationBranchReport(scanA,{names,observations:[reply('A',1,hashA,evidence([offerPrice]))]});
  const actions=(groups:typeof empty.groups)=>groups.map(({id,label,gbp,website,proof})=>({id,label,gbp,website,proof}));
  assert.deepEqual(actions(observed.groups),actions(empty.groups));
  assert.deepEqual(empty.groups.map(g=>g.id).sort(),['availability','geo','price','service','technical','trust']);
  for(const row of empty.groups){
    for(const field of [row.label,row.gbp,row.website,row.proof])assert.ok(field.length>0);
    assert.deepEqual([row.offerTurns,row.replyTurns,row.replyPoints],[0,0,0]);
  }
});

test('business names alone do not create prompt branches or a next-prompt overlap', () => {
  const brand='24/7 Example', rival='Emergency Example';
  const custom=['Please start.', 'Tell me about '+brand+'.', 'What about '+rival+'?', 'Is '+brand+' available today?'];
  const report={...scan(point('A',hashA,custom)),targetBusiness:brand};
  assert.deepEqual(buildConversationBranchReport(report,null).rows[1].promptBranches,[]);
  const replyData={names:[brand,rival],observations:[reply('A',1,hashA,evidence([{text:'Do you need someone today?',branches:['availability']}]))]};
  const {rows}=buildConversationBranchReport(report,replyData);
  assert.deepEqual(rows[2].promptBranches,[]);
  assert.equal(rows[0].comparison,'unknown');
  assert.ok(rows[3].promptBranches.includes('availability'));
});

test('counts each quoted follow-up once per point and turn even when multiple families or duplicate labels apply', () => {
  const report=scan(point('A',hashA),point('B',hashB));
  const text='Would you like pricing or availability?', other={text:'Should I explain further?',branches:[]};
  const multi:BranchEvidence['offers'][number]={text,branches:['price','availability']};
  const {rows,totals}=buildConversationBranchReport(report,{names,observations:[
    reply('A',1,hashA,evidence([{text,branches:['price']},{text,branches:['availability']},multi,other,other])),
    reply('A',2,hashA,evidence([multi])),
    reply('B',1,hashB,evidence([other])),
  ]});
  assert.deepEqual(rows[0].offers.map(q=>[q.text,new Set(q.branches)]),[[text,new Set(['price','availability'])],[other.text,new Set()]]);
  assert.equal(totals.offeredTurns,3);
  assert.equal(totals.offeredQuestions,4);
  assert.equal(totals.classifiedQuestions,2);
  assert.equal(totals.unclassifiedQuestions,2);
  const empty=buildConversationBranchReport(report,null).totals;
  assert.deepEqual([empty.offeredQuestions,empty.classifiedQuestions,empty.unclassifiedQuestions],[0,0,0]);
});
