import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyBranchText, conversationBranchEvidence, type BranchId } from '../packages/core/conversationBranches';
import { observeFinalXmlReply } from '../packages/core/conversationObservations';
import { readFinalConversationXml } from '../packages/core/conversationFinalXml';

test('submitted prompt families follow the literal query and can repeat on any turn', () => {
  const cases: [string, BranchId[]][] = [
    ['emergency plumber near me', ['service','geo','availability']],
    ['same day service', ['availability']],
    ['cheapest options', ['price']],
    ['calling plumber', ['service','trust']],
    ['How soon can someone come for a same-day heat pump repair?', ['service','availability','technical']],
    ['Which dentist offers PPO financing in 33812?', ['service','geo','price']],
    ['What roof material and shingle grade do I have?', ['technical']],
    ['Can I book a bedside intake for my car crash?', ['service','trust']],
    ['I need a written warranty for exterior painting.', ['service','trust']],
    ['33812', ['geo']], ['serving 33812-4521', ['geo']],
    ['The installation cost is $12500.', ['service','price']],
    ['The claim amount is 12345 USD.', ['price']], ['Ticket #33812', []],
    ['My intake number is 12345.', ['trust']], ['Model number 33812', ['technical']],
    ['Immediate dispatch for a repair', ['service','availability']],
    ['Immediate steps to stop water damage', []], ['Find the best specialist for my heat pump', ['service','technical']],
    ['Details in 12345 dollars.', ['price']], ['Please continue', []],
  ];
  for (const [text, expected] of cases) assert.deepEqual(classifyBranchText(text), expected, text);
  assert.deepEqual(classifyBranchText('Compare Budget Roofing and Emergency Dentist, then book a visit.',
    ['Budget Roofing','Emergency Dentist']), ['trust']);
});

test('explicit multi-branch and unclassified offers carry literal short quotes', () => {
  const plumbing = 'Would you like me to check dispatch fees and same-day openings?';
  const technical = 'Is your system gravity-fed or does it use a lift station?';
  const next = 'Which plumber(s) from the list you’d like to contact';
  const unknown = 'Would you like to know more?';
  const open = 'I can help reach out to compare dispatch times and rates.';
  const check = 'I can check availability, though I can’t book an appointment.';
  const passages = [plumbing,technical,next+' (such as Budget Repairs, 24/7 Service, or Licensed Contractors)',
    unknown,open,check,plumbing];
  const evidence = conversationBranchEvidence(passages, []);
  assert.deepEqual(evidence, {offers:[
    {text:plumbing,branches:['availability','price']}, {text:technical,branches:['technical']},
    {text:passages[2],branches:['service','trust']}, {text:unknown,branches:[]},
    {text:open,branches:['availability','price','trust']}, {text:check,branches:['availability']},
  ],signals:[]});
  for (const {text} of evidence.offers) assert.ok(passages.some(p=>p.includes(text)));
  const longList=next+' (such as '+('Budget Repairs, '.repeat(25))+'or Licensed Contractors)';
  assert.deepEqual(conversationBranchEvidence([longList],[]).offers,[{text:next,branches:['service','trust']}]);
});

test('constraints stay separate from questions, source controls, product names and quoted advice', () => {
  const finance = 'The clinic accepts your PPO plan.';
  const shingles = 'The inspection requires a sample of the existing shingle.';
  const eta = 'The crew is available within 40 minutes.';
  const warranty = 'Each job includes a written warranty.';
  const dental = 'Do you prefer extraction or a bone graft?';
  const hvac = 'What is your heat pump model number?';
  const legal = 'Do you need a bedside intake or a virtual consult?';
  const evidence = conversationBranchEvidence([
    finance,shingles,eta,warranty,dental,hvac,legal,
    'Call','Reviews','Check availability for me','Ask a follow-up','More options for response: Local lawyer?',
    'Budget Dental','24 Hour Emergency Plumbing','Call Now Roofing','Licensed Painters',
    'Ask the contractor: “Could you confirm the price for a same-day visit?”',
    'Ask if a dispatch fee is waived after a repair.', 'What is a heat pump?',
    'Services, prices and availability may vary.', 'Here are three businesses.',
    'If you let me know', 'Would you like to check with, and which', 'Do you need help with?',
    'To give the technicians the information, let me know:',
    'https://example.test/same-day-price', 'Example offers.',
  ], ['Call Now Roofing','Budget Dental']);
  assert.deepEqual(evidence, {
    offers:[{text:dental,branches:['service','technical']}, {text:hvac,branches:['technical']},
      {text:legal,branches:['service','trust']}],
    signals:[{text:finance,branches:['price']}, {text:shingles,branches:['service','technical']},
      {text:eta,branches:['availability']}, {text:warranty,branches:['trust']}],
  });
});

test('boundaries in one final archive keep exact evidence with its submitted turn, point and checksum', () => {
  const questions=['First query here?', 'Another query here?', 'Third query here?', 'And the final query?'];
  const sha='c'.repeat(64), submitted={submittedAt:'recorded',exactPromptMatch:true};
  const node=(text:string,button=false)=>'<node package="com.google.android.googlequicksearchbox" class="android.widget.'+
    (button?'Button':'TextView')+'" text="'+text+'"/>';
  const start=(i:number)=>node('AI Mode reply for '+questions[i]);
  const end=(i:number)=>node('More options for response: '+questions[i],true);
  const offer='Would you like me to compare dispatch fees?';
  const next='Which ZIP code should the roofer serve?';
  const name='Example Workshop';
  const long=name+' offers a guide. '+'This is background information. '.repeat(24);
  const xml='<hierarchy>'+[node('I can verify financing.'),start(0),node(long),node(offer),end(0),
    start(1),node('Would you like a written warranty?'),start(2),node(next),end(2),
    start(3),node('Would you like to arrange a consultation?'),end(3)].join('')+'</hierarchy>';
  const replies=readFinalConversationXml(xml,questions);
  const observed = replies.map((reply,i)=>observeFinalXmlReply('point-a',i+1,i===3?undefined:submitted,reply,sha,[name]));
  assert.ok(!observed[0].finalXml?.excerpt?.includes(offer));
  assert.deepEqual(observed[0].branchEvidence?.offers,[{text:offer,branches:['price']}]);
  assert.deepEqual(observed[2].branchEvidence?.offers,[{text:next,branches:['service','geo']}]);
  for (const i of [0,2]) {
    assert.deepEqual([observed[i].pinId,observed[i].turn,observed[i].sha256,observed[i].finalXml?.sha256],
      ['point-a',i+1,sha,sha]);
  }
  for (const i of [1,3]) assert.equal(observed[i].branchEvidence,undefined);
  const incomplete = observeFinalXmlReply('point-b',1,{...submitted,exactPromptMatch:false},replies[0],sha,[name]);
  assert.equal(incomplete.branchEvidence,undefined);
  const noHash = observeFinalXmlReply('point-b',1,submitted,replies[0],'',[name]);
  assert.equal(noHash.branchEvidence,undefined);
  const namesOnly=observeFinalXmlReply('point-c',1,submitted,{bounded:true,passages:['Budget Emergency Repairs']},sha,['Budget Emergency Repairs']);
  assert.deepEqual(namesOnly.branchEvidence,{offers:[],signals:[]});
});

test('retain only the offered action when a different action is declined or attributed to someone else', () => {
  const positive='I can compare local estimates.';
  const answers=[
    'I can’t book a visit, but '+positive,
    'Questions to ask them: Would you like me to call a contractor?',
    'What your provider may ask: Could you confirm the visit price?',
    'Want me to explore another option?',
    'If you share your ZIP, I’ll find a same-day visit.',
    'If the roof uses architectural shingles, the inspection requires photos.',
  ];
  assert.deepEqual(conversationBranchEvidence(answers, []),{
    offers:[{text:answers[0],branches:['price']},{text:answers[3],branches:[]},
      {text:answers[4],branches:['geo','availability']}],
    signals:[{text:answers[5],branches:['service','technical']}],
  });
});
