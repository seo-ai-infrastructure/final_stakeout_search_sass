import assert from 'node:assert/strict';
import test from 'node:test';
import { readFinalConversationXml } from '../packages/core/conversationFinalXml';
import { knownConversationProviders, observeFinalXmlReply } from '../packages/core/conversationObservations';

const prompts=['Nearby contractors?','Who is available?','Who costs less?','Whom can I contact?'];
const sha='1'.repeat(64), target="Harbor's Heating";
const submitted={submittedAt:'submitted',exactPromptMatch:true};
function node(value:string, cls='android.widget.TextView', children='',attrs='') {
  const xml=value.replace(/&/gu,'&amp;').replace(/"/gu,'&quot;').replace(/\n/gu,'&#10;');
  return `<node package="com.google.android.googlequicksearchbox" class="${cls}" text="${xml}" ${attrs}>${children}</node>`;
}
const button=(v:string)=>node(v,'android.widget.Button','','clickable="true"');
const group=(...children:string[])=>node('','android.view.View',children.join(''));
const map=()=>node('Map of '+prompts[0],'android.view.View',button('Expand map'));
const card=(n:string)=>button(n+' Rated 4.8 out of 5, 56 reviews. ·Heating contractor');
const reply=(turn:number,content:string)=>node('AI Mode reply for '+prompts[turn-1])+content+button('More options for response: '+prompts[turn-1]);
const parse=(...replies:string[])=>readFinalConversationXml('<hierarchy>'+replies.join('')+'</hierarchy>',prompts);
function observations(replies:ReturnType<typeof parse>,watchlist:string[]=[]){
  const known=knownConversationProviders(replies,target);
  return replies.map((r,i)=>observeFinalXmlReply('one',i+1,submitted,r,sha,[target,...watchlist],known));
}
const detail=(o:ReturnType<typeof observeFinalXmlReply>)=>o.competitors?.map(c=>[c.name,c.rank,c.source]);

test('lists actual positions on each turn and unranked native choices on the fourth, independently of a watchlist',()=>{
  const choice=group(node('• ', 'android.view.View'),node('Which plumber(s)','android.view.View'),node(" from the list you'd like to contact (such as "),
    button('First Heat'),node(', '),button('North Heat'),node(', or '),button('Harbor’s Heating, LLC'),node(')'));
  const replies=parse(reply(1,map()+card('First Heat')+card('Harbor’s Heating, LLC')+card('North Heat Regional')),
    reply(2,node('1. North Heat Regional\n2. First Heat')),
    reply(3,node('First Heat has more reviews than North Heat Regional.')),
    reply(4,choice+button('Watch Only')+node('The budget is flexible.')));
  const [t1,t2,t3,t4]=observations(replies,['Watch Only','budget','https://example.com']);
  assert.deepEqual(detail(t1),[['First Heat',1,'place_cards'],['North Heat Regional',3,'place_cards']]);
  assert.deepEqual(detail(t2),[['North Heat Regional',1,'ordered_list'],['First Heat',2,'ordered_list']]);
  assert.deepEqual(detail(t3),[['First Heat',null,'mention'],['North Heat Regional',null,'mention']]);
  assert.deepEqual(detail(t4),[['First Heat',null,'mention'],['North Heat',null,'mention']]);
  assert.ok(t4.competitors?.every(row=>row.excerpt.startsWith("Which plumber(s) from the list") && row.excerpt.includes(row.name)));
  assert.deepEqual(t4.mentions,[true,null,true,null]);
});

test('supports explicitly headed providers and strong business names without the tracked business',()=>{
  const list=(...rows:string[])=>observations(parse(reply(1,rows.map(x=>node(x)).join(''))))[0];
  assert.deepEqual(detail(list('Recommended local providers:','1. Winter Group','2. Copper Star')),
    [['Winter Group',1,'ordered_list'],['Copper Star',2,'ordered_list']]);
  assert.deepEqual(detail(list('Local plumbers:\n1. Winter Group\n2. Copper Star')),
    [['Winter Group',1,'ordered_list'],['Copper Star',2,'ordered_list']]);
  assert.deepEqual(detail(list('1. Alpha Plumbing\n2. Beta Plumbing')),
    [['Alpha Plumbing',1,'ordered_list'],['Beta Plumbing',2,'ordered_list']]);
  for(const text of ['1. Flat Rates\n2. Weekend Hours','1. Copper Pipe\n2. Steel Pipe','1. Commercial Plumbing\n2. Emergency Plumbing',
    'Tools for plumbers:\n1. Basin Wrench\n2. Pipe Cutter','Parts sold by local plumbers:\n1. Basin Wrench\n2. Pipe Cutter'])
    assert.deepEqual(detail(list(text)),[],text);
  const mixed=list('Recommended plumbers:\n1. Winter Group\n2. Copper Star\nTools for plumbers:\n1. Basin Wrench\n2. Pipe Cutter');
  assert.deepEqual(detail(mixed),[['Winter Group',1,'ordered_list'],['Copper Star',2,'ordered_list']]);
});

test('only names confirmed by a provider offer can be discovered through buttons',()=>{
  const inline=(lead:string)=>group(node(lead+' (such as '),button('Pine Plumbing'),node(' or '),button('Cedar Mechanical'),node(')'));
  assert.deepEqual(detail(observations(parse(reply(1,inline('You can request quotes from local plumbers'))))[0]),
    [['Pine Plumbing',null,'mention'],['Cedar Mechanical',null,'mention']]);
  for(const lead of ['Tools for plumbers','Parts sold by local plumbers','Your plumber checks appliances','Which materials from the list would you like to buy'])
    assert.deepEqual(detail(observations(parse(reply(1,node('Here are some options.')+inline(lead))))[0]),[],lead);
});

test('prose can name a new service provider with an exact receipt, while earlier identities only establish current-turn literal mentions',()=>{
  const [one,two,three,four]=observations(parse(reply(1,node('I recommend calling Bright River Plumbing for same-day repairs.')),
    reply(2,node('Bright River Plumbing LLC offers same-day repairs.')),reply(3,node('For emergencies, choose "Bright River Plumbing" near the station.')),
    reply(4,node('I recommend calling the manufacturer for a replacement. Contact Copper Pipe for pricing. Commercial Plumbing offers same-day repairs.'))));
  assert.deepEqual(detail(one),[['Bright River Plumbing',null,'mention']]);
  assert.deepEqual(detail(two),[['Bright River Plumbing LLC',null,'mention']]);
  assert.deepEqual(detail(three),[['Bright River Plumbing',null,'mention']]);
  assert.deepEqual(detail(four),[]);
  for(const join of [' and ',' or ',', ']) {
    const [pair]=observations(parse(reply(1,node('Contact Alpha Plumbing'+join+'Beta Mechanical for local service.'))));
    assert.deepEqual(detail(pair),[['Alpha Plumbing',null,'mention'],['Beta Mechanical',null,'mention']],join);
  }
  const [companies]=observations(parse(reply(1,node('Contact Alpha Plumbing, LLC and Beta Mechanical for local service.'))));
  assert.deepEqual(detail(companies),[['Alpha Plumbing, LLC',null,'mention'],['Beta Mechanical',null,'mention']]);
  const [brand]=observations(parse(reply(1,node('Smith and Sons Plumbing, LLC offers same-day repairs.'))));
  assert.deepEqual(detail(brand),[['Smith and Sons Plumbing, LLC',null,'mention']]);
  const long='For your home, '+('check before proceeding. '.repeat(40))+'I recommend calling Bright River Plumbing for same-day repairs.';
  const [longResult]=observations(parse(reply(1,node(long))));
  const quote=longResult.competitors?.[0].excerpt;
  assert.ok(quote && quote.length<=300 && long.includes(quote) && quote.includes('Bright River Plumbing'));
  assert.deepEqual(detail(observations(parse(reply(1,node('This is an ordinary readable reply about First Heat.'))))[0]),[]);
});

test('withholds unsupported numbers, suppresses target and nested names, and excludes reviews, source text, map labels and controls',()=>{
  const first=reply(1,map()+card('Rain Heating')+card('Rain Heating North')+card('Cedar Mechanical')+card(target)+node('1. Cedar Mechanical\n2. Rain Heating'));
  const second=reply(2,node('Rain Heating North is available.')+node('Rain Heating North is open while Rain Heating North can provide estimates.')+
    node('A customer review said “Cedar Mechanical was excellent.”')+node('Cedar Mechanical','android.view.View','','clickable="true"')+
    node('Sources:')+node('Cedar Mechanical serves the region.'));
  const [one,two]=observations(parse(first,second));
  assert.deepEqual(detail(one),[['Rain Heating North',2,'place_cards'],['Cedar Mechanical',null,'mention'],['Rain Heating',null,'mention']]);
  assert.deepEqual(detail(two),[['Rain Heating North',null,'mention']]);
  const [noOrder]=observations(parse(reply(1,map()+card('Rain Heating')+button('unrated not yet rated')+card('Cedar Mechanical')+card('Rain Heating'))));
  assert.deepEqual(detail(noOrder),[['Rain Heating',null,'mention'],['Cedar Mechanical',null,'mention']]);
  const [controlOnly]=observations(parse(reply(1,map()+button('Cedar Mechanical'))));
  assert.equal(controlOnly.competitors,undefined);
});

test('unavailable rows never report a competitive list or seed another point',()=>{
  const xml=reply(1,map()+card('Cedar Group'))+reply(2,node('Cedar Group can return today.'));
  const rows=parse(xml);
  for(const [submission,receipt,row] of [[undefined,sha,rows[0]],[{...submitted,exactPromptMatch:false},sha,rows[0]],
    [submitted,'invalid',rows[0]],[submitted,sha,{...rows[0],bounded:false}]] as const)
    assert.equal(observeFinalXmlReply('one',1,submission,row,receipt,[target]).competitors,undefined);
  const knownOnOtherPoint=knownConversationProviders([rows[1]],target);
  assert.deepEqual(observeFinalXmlReply('other',2,submitted,rows[1],sha,[target],knownOnOtherPoint).competitors,[]);
});
