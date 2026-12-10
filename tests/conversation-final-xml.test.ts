import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateObservations, observeFinalXmlReply } from '../packages/core/conversationObservations';
import { readFinalConversationXml } from '../packages/core/conversationFinalXml';
import { FINAL_XML_NAME, FINAL_XML_VERSION, initialTurns, type ConversationReceipt } from '../packages/core/conversationCapture';
import { evidenceCounts, observationFingerprint, turnCoverage, type ConversationReport } from '../apps/nextjs/src/lib/conversationReport';

const questions = ['Best local plumber?', 'Who offers same-day service?', 'What does it cost?', 'How can I book?'];
const escape = (s:string)=>s.replaceAll('&','&amp;').replaceAll('"','&quot;');
const node = (text:string, cls='android.widget.TextView', body='', pkg='com.google.android.googlequicksearchbox') =>
  `<node package="${pkg}" class="${cls}" text="${escape(text)}" bounds="[6,48][150,48]">${body}</node>`;
const reply = (q:string) => node('AI Mode reply for '+q);
const end = (q:string) => node('More options for response: '+q,'android.widget.Button');
const unknown = {matched:false, bounded:false, latest:false, passages:[]};
const headingOnly = {...unknown, matched:true};
const retained = (passages:string[],latest=false)=>({matched:true,bounded:true,latest,passages});
const doc = (...elements:string[])=>'<hierarchy>'+elements.join('')+'</hierarchy>';

test('one final XML can attribute multiple retained reply groups, including mounted offscreen text', () => {
  const xml = doc(node('Unrelated Shop'),reply(questions[0]),node("Example Plumbing"),end(questions[0]),
    node('Unrelated Shop'),reply(questions[3]),node('Ask anything'),
    node('Stale query','android.widget.EditText',node("Do not read this query")),
    node('Book online & compare services.'),end(questions[3]));
  assert.deepEqual(readFinalConversationXml(xml,questions),[
    retained(['Example Plumbing']), unknown, unknown, retained(['Book online & compare services.'],true),
  ]);
});

test('rejoins native inline business buttons and preserved whitespace into the source sentence', () => {
  const wrap=(...children:string[])=>node('','android.view.View',children.join(''));
  const button=(text:string)=>node(text,'android.widget.Button');
  const namedButton=(text:string)=>button('').replace('text=""','text="" content-desc="'+escape(text)+'"');
  const xml=doc(reply(questions[3]),node('Check appointments for me'),node('I can help check availability.'),
    wrap(node('Which providers','android.view.View'),node(" from the list would you like to contact (such as "),
      button('North & East Repair'),node(', '),namedButton('Example 24-7'),node(', or '),button("Riverside’s Repair"),node(')')),
    end(questions[3]));
  const result=readFinalConversationXml(xml,questions)[3];
  const sentence='Which providers from the list would you like to contact (such as North & East Repair, Example 24-7, or Riverside’s Repair)';
  assert.deepEqual(result,{...retained(['I can help check availability.',sentence],true),
    linkedProviders:['North & East Repair','Example 24-7','Riverside’s Repair'].map(name=>({name,quote:sentence}))});
  const observed=observeFinalXmlReply('p',4,{submittedAt:'2026-12-01',exactPromptMatch:true},result,'a'.repeat(64),
    ["Riverside's Repair",'Example 24-7','North & East Repair','Another Provider']);
  assert.deepEqual(observed.mentions,[true,true,true,null]);
  assert.equal(observed.finalXml?.excerpt,sentence);
});

test('controls, standalone names, nested sources, and buttons across different parents cannot establish an inline mention', () => {
  const button=(text:string,child='')=>node(text,'android.widget.Button',child);
  const wrap=(...children:string[])=>node('','android.view.View',children.join(''));
  const archive=(...children:string[])=>readFinalConversationXml(doc(reply(questions[3]),...children,end(questions[3])),questions)[3];
  const controls=archive(node('Check appointments for me'),node('Sources'),button('Call Isolated Provider',node('Isolated Provider')),
    button('Reviews for Isolated Provider'),button('Isolated Provider Menu'),button('Standalone Provider'),
    node('Reviews for Isolated Provider','android.view.View',node('Isolated Provider')), node('Call Isolated Provider').replace('bounds=','clickable="true" bounds='),
    wrap(node('Source-only Provider')).replace('bounds=','resource-id="app:id/sources_carousel" bounds='),node(', or '),node(')'));
  assert.deepEqual(controls,retained([],true));
  const nativeMenu=end(questions[3]).replace('bounds=','resource-id="app:id/menu_button" bounds=');
  assert.deepEqual(readFinalConversationXml(doc(reply(questions[3]),node('A real reply.'),nativeMenu),questions)[3],
    retained(['A real reply.'],true));
  const lead=node('You could contact a provider (such as ');
  const last=node(')');
  const cases=[
    [lead,button('Call Other Provider'),last], [lead,button('Other Provider reviews'),last],
    [lead,button('Menu for Other Provider'),last], [lead,button('Source for Other Provider'),last],
    [lead,button('Other Provider').replace('bounds=','content-desc="See reviews for Other Provider" bounds='),last],
    [wrap(lead),wrap(button('Other Provider'),last)], [lead,node('Other Provider','android.widget.Button','','other.app'),last],
    [lead,button('Other Provider'),node(', '),end(questions[3])],
  ];
  for(const elements of cases) assert.ok(!archive(...elements).passages.some(text=>text.includes('Other Provider')));
});

test('a bullet before a linked choice keeps the full offer and the named business on its turn', () => {
  const span=(text:string)=>node(text,'android.view.View');
  const button=(text:string)=>node(text,'android.widget.Button').replace('bounds=','clickable="true" bounds=');
  const names=['Budget River Works','Emergency Cedar Co','Harbor Field Co'];
  const intro="Which plumber(s) from the list you'd like to contact (such as ";
  const question='Which repair is needed?';
  const tail=[span('• '),span('Which plumber(s)'),node(" from the list you'd like to contact (such as "),
    button(names[0]),node(', '),button(names[1]),node(', or '),button(names[2]),node(')')];
  const analyze=(items:string[])=>{
    const xml=doc(reply(questions[3]),node('','android.view.View',items.join('')),node(question),end(questions[3]));
    const answer=readFinalConversationXml(xml,questions)[3];
    return observeFinalXmlReply('example-point',4,{submittedAt:'recorded',exactPromptMatch:true},answer,'f'.repeat(64),[names[2]]);
  };
  const observed=analyze(tail);
  const sentence=intro+names[0]+', '+names[1]+', or '+names[2]+')';
  assert.deepEqual(observed.mentions,[true]);
  assert.equal(observed.finalXml?.excerpt,sentence);
  assert.deepEqual(observed.branchEvidence?.offers,[
    {text:sentence,branches:['service','trust']},{text:question,branches:['service']},
  ]);
  const unclosed=analyze(tail.slice(0,-1));
  assert.deepEqual(unclosed.mentions,[null]);
  assert.deepEqual(unclosed.branchEvidence?.offers,[{text:question,branches:['service']}]);
});

test('exact own reply headings are distinct from readable answer evidence', () => {
  const xml = doc(reply(questions[0]),node('Its answer could be incomplete'),reply('A different question'),
    node('Do not borrow this answer'),end(questions[0]),node('AI Mode reply for '+questions[1],'android.widget.TextView','','foreign.app'),
    node('AI Mode reply for '+questions[3]+'!'),reply(questions[2]),reply(questions[2]));
  assert.deepEqual(readFinalConversationXml(xml,questions),[
    headingOnly,unknown,unknown,unknown,
  ]);
  assert.deepEqual(readFinalConversationXml(doc(reply('same'),node('example'),end('same')),['same','same']),
    [unknown,unknown]);
  assert.throws(()=>readFinalConversationXml('<!DOCTYPE hierarchy>'+xml,questions));
  assert.throws(()=>readFinalConversationXml('<hierarchy><node',questions));
});

test('terminal proof excludes incomplete, ambiguous, foreign, out-of-order and generating replies', () => {
  const t4 = questions[3], final = [reply(t4),node('Book online.'),end(t4)];
  const latest = (...items:string[]) => readFinalConversationXml(doc(...items),questions)[3];
  assert.deepEqual(latest(...final),retained(['Book online.'],true));
  assert.deepEqual(latest(reply(t4),node('Generating a response…')),headingOnly);
  assert.deepEqual(latest(reply(t4),node('Thinking…'),end(t4)),retained([],true));
  assert.deepEqual(latest(reply(t4),node('Incomplete response'),node('Generating…'),end(t4)),retained([],true));
  assert.deepEqual(latest(reply(t4),node('Something went wrong. Try again.'),end(t4)),retained([],true));
  assert.equal(latest(...final,reply('another question')).latest,false);
  assert.equal(latest(reply('another question'),end('another question'),...final).latest,false);
  assert.equal(latest(reply(questions[1]),end(questions[1]),reply(questions[0]),end(questions[0]),...final).latest,false);
  assert.equal(latest(reply(questions[0]),reply(questions[0]),...final).latest,false);
  assert.deepEqual(latest(reply(t4),node('AI Mode reply for a different question','android.view.View'),node('Wrong body'),end(t4)),headingOnly);
  assert.deepEqual(latest(reply(t4),...final),unknown);
});

test('XML excerpts assert literal positives only, and always link back to their source checksum', () => {
  const sha='f'.repeat(64), submitted={submittedAt:'2026-12-01',exactPromptMatch:true};
  const row = observeFinalXmlReply('p',2,submitted,retained(['Compare several services.','Visit Local Plumbing.']),sha,['Local Plumbing','Other Co']);
  assert.equal(row.state,'XML_REPLY');
  assert.deepEqual(row.mentions,[true,null]);
  assert.deepEqual(row.finalXml,{name:FINAL_XML_NAME,sha256:sha,excerpt:'Visit Local Plumbing.'});
  assert.equal(row.openingMentions,null);
  assert.equal(aggregateObservations([row],0).byTurn[1].readable,0);
  for(const recorded of [undefined,{...submitted,exactPromptMatch:false}]) {
    const missing=observeFinalXmlReply('p',2,recorded,retained(['Local Plumbing.']),sha,['Local Plumbing']);
    assert.equal(missing.state,'UNAVAILABLE');
    assert.equal(missing.mentions,null);
    assert.equal(missing.finalXml?.sha256,sha);
  }
  const split=observeFinalXmlReply('p',2,submitted,retained(['Local','Plumbing']),sha,['Local Plumbing']);
  assert.deepEqual(split.mentions,[null]);
});

test('final archive is one point receipt, distinct from observed turns or saved clipboard candidates', () => {
  const receipt:ConversationReceipt={name:FINAL_XML_NAME,sha256:'a'.repeat(64),at:'2026-12-09T12:00:00Z',bytes:20,contentType:'application/xml',key:'test'};
  const turns=initialTurns(questions);turns[3].state='REPLY_OBSERVED';turns[0].state='REPLY_ARCHIVED';
  const report:ConversationReport={id:'run',status:'COMPLETED',createdAt:'2026-12-09',keyword:questions[0],targetBusiness:'Test',
    pins:[{id:'p',status:'COMPLETED',lat:0,lng:0,city:'Test',stateCode:'FL',
      insights:{conversation:{progress:{session:'TERMINAL',templateVersion:FINAL_XML_VERSION,turns,artifacts:[receipt],errors:[]}}}}]};
  const counts=evidenceCounts(report);
  assert.equal(counts.finalXml,1);assert.equal(counts.repliesObserved,1);assert.equal(counts.candidates,0);assert.equal(counts.repliesArchived,1);
  assert.equal(turnCoverage(report)[3].repliesObserved,1);
  const hash=observationFingerprint(report);receipt.sha256='b'.repeat(64);assert.notEqual(observationFingerprint(report),hash);
});

test('a late literal match stays inside its exact excerpt, including NFKC labels and a competitor-only mention', () => {
  const captured='Ｏﬃce Rene\u0301 Plumbers';
  const passage='🧰 Ask for availability. '.repeat(28)+captured+' can take calls. '.repeat(45);
  const submitted={submittedAt:'2026-12-01',exactPromptMatch:true};
  for (const names of [['Office René Plumbers'],['Another company','Office René Plumbers']]) {
    const row=observeFinalXmlReply('sample',2,submitted,retained([passage]),'f'.repeat(64),names);
    const excerpt=row.finalXml?.excerpt;
    assert.ok(excerpt && excerpt.includes(captured));
    assert.ok(Array.from(excerpt).length<=300);
    assert.ok(passage.includes(excerpt));
    assert.ok(!excerpt.includes('�'));
  }
});

test('native styled spans form one bounded offer while list introductions and unrelated blocks stay separate', () => {
  const view=(body:string)=>node('','android.view.View',body);
  const span=(text:string)=>node(text,'android.view.View');
  const paragraph=(...fragments:string[])=>view(fragments.join(''));
  const issue='your heating problem';
  const conditional='If you let me know '+issue+' (such as a broken fan), I can find a technician with the right equipment.';
  const question='Which technician would you like to call, and what heat pump model do you need help with?';
  const qualification='I can check tonight’s availability, though I can’t book an appointment.';
  const preamble='To give the crew enough detail, let me know:';
  const xml=doc(reply(questions[1]),
    paragraph(node('If you let me know '),span(issue),node(' (such as a broken fan), I can find a technician with the right equipment.')),
    end(questions[1]),reply(questions[3]),
    view(node(qualification)+node(preamble)+paragraph(node('Which '),span('technician'),node(' would you like to call, and what '),
      span('heat pump model'),node(' do you need help with?'))+node('A separate complete paragraph.')),
    end(questions[3]));
  const replies=readFinalConversationXml(xml,questions);
  assert.deepEqual(replies[1],retained([conditional]));
  assert.deepEqual(replies[3],retained([qualification,preamble,question,'A separate complete paragraph.'],true));
  const sha='d'.repeat(64), submitted={submittedAt:'recorded',exactPromptMatch:true};
  const rows=replies.map((reply,i)=>observeFinalXmlReply('demo-point',i+1,submitted,reply,sha,[]));
  assert.deepEqual(rows[1].branchEvidence?.offers.map(e=>e.text),[conditional]);
  assert.deepEqual(rows[3].branchEvidence?.offers,[{text:qualification,branches:['availability']},{text:question,branches:['service','technical','trust']}]);
  assert.equal(rows[3].finalXml?.sha256,sha);
  assert.equal(rows[2].branchEvidence,undefined);
});

test('styled reconstruction stops at interactive controls, complete sentences, distinct parents, and foreign or submitted text', () => {
  const span=(text:string)=>node(text,'android.view.View');
  const wrap=(...fragments:string[])=>node('','android.view.View',fragments.join(''));
  const eligible=(...fragments:string[])=>readFinalConversationXml(doc(reply(questions[3]),...fragments,end(questions[3])),questions)[3].passages;
  const left=node('Which '),right=node(' would you prefer?');
  for (const fragments of [
    [wrap(left),wrap(span('repair'),right)], [wrap(left,span('repair')),wrap(right)],
    [wrap(left,span('repair').replace('bounds=','clickable="true" bounds='),right)],
    [wrap(left,node('repair','android.widget.Button'),right)],
    [wrap(left,node('repair','android.view.View','','foreign.app'),right)],
    [wrap(left,span(questions[0]),right)],
    [wrap(node('Earlier offer. '),span('Different paragraph'),right)],
  ]) assert.ok(!eligible(...fragments).some(p=>p.startsWith('Which repair would') || p.startsWith('Earlier offer. Different')));
  assert.deepEqual(eligible(wrap(node('What is your '),span('ZIP code'),node('?'))),['What is your ZIP code?']);
});
