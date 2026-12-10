import assert from 'node:assert/strict';
import test from 'node:test';
import { readFinalConversationXml } from '../packages/core/conversationFinalXml';
import { observeFinalXmlReply } from '../packages/core/conversationObservations';
import { conversationListRank, turnRankValue } from '../apps/nextjs/src/lib/conversationTurnRank';

const questions=['Who can service a boiler?','Who is open?','Who costs less?','Who can I call?'];
const business='Harbor Heating', sha='a'.repeat(64);
const submission={submittedAt:'submitted',exactPromptMatch:true};
const text=(value:string,cls='android.widget.TextView',more='',children='')=>
  '<node package="com.google.android.googlequicksearchbox" class="'+cls+'" '+more+' text="'+
  value.replace(/&/gu,'&amp;').replace(/"/gu,'&quot;').replace(/\n/gu,'&#10;')+'">'+children+'</node>';
const group=(...rows:string[])=>text('','android.view.View','',rows.join(''));
const button=(label:string)=>text(label,'android.widget.Button','clickable="true"');
const card=(name:string,tail='4.1 out of 5, 1.2K reviews. ·Heating contractor Open ·12 Cedar St ·1.4 mi')=>button(name+' Rated '+tail);
const map=(prompt=questions[0],children=button('Expand map'))=>text('Map of '+prompt,'android.view.View','',children);
const reply=(prompt:string,content:string)=>text('AI Mode reply for '+prompt)+content+button('More options for response: '+prompt);
const doc=(...contents:string[])=>readFinalConversationXml('<hierarchy>'+contents.join('')+'</hierarchy>',questions);
const analyze=(content:string)=>observeFinalXmlReply('p',1,submission,doc(reply(questions[0],content))[0],sha,[business]);

test('only a verified whole-turn review can turn an unknown into an absence',()=>{
  const partial=analyze(text('Other providers are available today.'));
  const reviewed={...partial,absenceReviewKey:'b'.repeat(64),targetAbsenceVerified:true as const};
  assert.equal(turnRankValue(partial),null);
  assert.equal(turnRankValue({...partial,mentions:[false]}),null);
  assert.equal(turnRankValue(reviewed),'absent');
  assert.equal(turnRankValue({...reviewed,state:'READABLE_CANDIDATE'}),null);
  assert.equal(turnRankValue({...reviewed,sha256:'c'.repeat(64)}),null);
  assert.equal(turnRankValue({...reviewed,absenceReviewKey:undefined}),null);
  assert.equal(turnRankValue({...reviewed,rank:2}),null);
  assert.equal(turnRankValue({...reviewed,mentions:[true]}),'M');
  assert.equal(turnRankValue({...reviewed,mentions:[true],rank:2}),2);
});

test('a receipt-bound lead recommendation takes precedence and keeps any observed list position',()=>{
  const row = {...analyze(text('Harbor Heating can help.')), recommendation:{excerpt:'We recommend Harbor Heating.'}};
  assert.equal(turnRankValue({...row, recommendation:undefined}), 'M');
  assert.deepEqual(turnRankValue(row), {kind:'recommendation',rank:null});
  const ranked = turnRankValue({...row,rank:2});
  assert.deepEqual(ranked,{kind:'recommendation',rank:2});
  assert.equal(conversationListRank(ranked),2);
  assert.equal(conversationListRank(turnRankValue(row)),null);
  assert.equal(turnRankValue({...row,sha256:'b'.repeat(64)}),'M');
  assert.equal(turnRankValue({...row,mentions:[null]}),null);
});

test('actual numbered subject positions, including offscreen high ranks, are bound to a point, turn, target and checksum',()=>{
  const first=reply(questions[0],text('1. Cedar Heat')+text('2. Harbor Heating – Same-day repairs.'));
  const second=reply(questions[1],text('Other recommendations:\n#21 Cedar Heat\n#22 Harbor Heating'));
  const third=reply(questions[2],text('Harbor Heating can help.'));
  const fourth=reply(questions[3],text('Call a local technician.'));
  const rows=doc(first,second,third,fourth).map((r,i)=>observeFinalXmlReply('p',i+1,submission,r,sha,[business]));
  assert.deepEqual(rows.map(o=>[o.rank,o.rankSource,o.mentions?.[0]]),[[2,'ordered_list',true],[22,'ordered_list',true],[undefined,undefined,true],[undefined,undefined,null]]);
  assert.equal(rows[0].finalXml?.excerpt,'2. Harbor Heating – Same-day repairs.');
  for(const [record,hash] of [[submission,'invalid'],[{...submission,exactPromptMatch:false},sha]] as const)
    assert.equal(observeFinalXmlReply('p',1,record,doc(first)[0],hash,[business]).rank,undefined);
  const separate=analyze(group(text('1.'),button('Cedar Heat'))+group(text('2.'),button(business)));
  assert.equal(separate.rank,2);
});

test('numbers in prose, task steps, nested or inconsistent rows and incidental mentions cannot become a reply rank',()=>{
  for(const content of [
    text('Call Harbor Heating first. 4.9 stars, 21 reviews.'),
    text('1. Call Cedar Heat\n2. Call Harbor Heating'),
    text('1. Cedar Heat: Ask Harbor Heating for its fee.\n2. Harbor Heating North'),
    text('1. Cedar Heat\n3. Harbor Heating'),
    text('1. Cedar Heat\n  1. Harbor Heating\n  2. Lakeview Heat'),
    group(text('1. Check the warranty'),group(text('1. Cedar Heat'),text('2. Harbor Heating'))),
    text('Sources:')+text('1. Cedar Heat')+text('2. Harbor Heating'),
    group(text('1. Cedar Heat'),text('A different context.'))+group(text('2. Harbor Heating')),
    text('1. Cedar Heat\n2. Harbor Heating\n1. Harbor Heating\n2. Pine Heat'),
    text('1. Cedar Heat\n2. Harbor Heating')+text('Other category')+text('1. Harbor Heating\n2. Lakeview Heat'),
    text('1. Cedar Heat')+button('Expand')+text('2. Harbor Heating'),
  ]) assert.equal(analyze(content).rank,undefined,content);
});

test('observed native business card order spans sections and ignores map markers, unrelated plain buttons and star ratings',()=>{
  const cards=button('Related results')+map(questions[0],button('Expand map')+card('Map marker'))+
    text('Open today')+group(group(card('First Heating'),group(button('Related results'))),group(card('Second Heating'),button('Sources')))+
    text('Independent shops')+group(button('Contact Harbor Heating'),card(business,'4.9 out of 5, 1 review. ·Heating contractor Open'));
  const found=analyze(cards);
  assert.equal(found.rank,3);
  assert.equal(found.rankSource,'place_cards');
  assert.equal(found.finalXml?.excerpt,'Harbor Heating Rated 4.9 out of 5, 1 review. ·Heating contractor Open');
  assert.deepEqual(found.mentions,[true]);
  const captured=doc(reply(questions[0],map()+card('Cedar Heat')+card(business)))[0];
  assert.equal(observeFinalXmlReply('p',1,submission,{...captured,passages:[]},sha,[business]).rank,2);
  assert.equal(observeFinalXmlReply('p',1,submission,{...captured,bounded:false},sha,[business]).rank,undefined);
});

test('a wrong or partial card surface, malformed sibling, duplicate location or conflicting ordinal withholds rank',()=>{
  for(const content of [
    card('Cedar Heat')+card(business),
    map('Unrelated request')+card(business),
    map(questions[0],button('Collapse map'))+card(business),
    map()+card('Cedar Heat')+map()+card(business),
    map()+card('Cedar Heat')+card(business)+card(business),
    map()+card('Cedar Heat','4.9 out of 5, reviews unavailable')+card(business),
    map()+text('Harbor Heating Rated 4.9 out of 5, 123 reviews. ·Heating Contractor Open'),
    map()+button(business),
    map()+button('Harbor Heating North Rated 4.9 out of 5, 123 reviews. ·Heating Contractor Open'),
    map()+card('Cedar Heat')+text('People also search for')+card(business),
    map()+card(business)+text('1. Cedar Heat\n2. Harbor Heating'),
  ]) assert.equal(analyze(content).rank,undefined,content);
});
