import test from 'node:test';
import assert from 'node:assert/strict';
import { pickTemplate, buildTaskConfig } from '../packages/core/rpaRules';
import { advanceTurn, initialTurns, exactPrompts, conversationVars, FINAL_XML_VERSION, CONVERSATION_VERSION, attemptDirectory, parseConversationReceipt, parseRecordingTerminal, validateConversationTemplate } from '../packages/core/conversationCapture';

const prompts=['plumber near me','same day','cost','contact'];
const at='2026-12-08T14:00:00Z';
test('conversation RPA never replaces a single-turn template or guesses a template ID', () => {
  const list=[{id:'a',name:'Stakeout Google App Conversation'},{id:'b',name:'Google App'}];
  assert.equal(pickTemplate(list,'google')?.id,'b');
  assert.equal(pickTemplate(list,'conversation'),null);
  assert.equal(pickTemplate(list,'conversation','a')?.id,'a');
});
test('all four exact prompts and a worker-owned recorder are bound', () => {
  const vars=[...['turn_01_prompt','turn_02_prompt','turn_03_prompt','turn_04_prompt','pin_id','evidence_video_mode','template_version'].map(key=>({key,type:'string',required:true,desc:'',value:key==='template_version'?CONVERSATION_VERSION:key==='evidence_video_mode'?'worker':''}))];
  assert.equal(validateConversationTemplate(vars), CONVERSATION_VERSION);
  const modern = vars.map(v => v.key === 'template_version' ? {...v, value:FINAL_XML_VERSION} : v);
  assert.equal(validateConversationTemplate(modern), FINAL_XML_VERSION);
  assert.equal(conversationVars('run_1', prompts, FINAL_XML_VERSION).template_version, FINAL_XML_VERSION);
  assert.throws(()=>validateConversationTemplate(vars.slice(0,-1)));
  const cfg=buildTaskConfig(vars,'turn_01_prompt',prompts[0],'run_1','',conversationVars('run_1',prompts));
  for(let i=0;i<4;i++)assert.equal(cfg['turn_0'+(i+1)+'_prompt'].value,prompts[i]);
  assert.equal(cfg.evidence_video_mode.value,'worker');
  assert.equal(cfg.pin_id.value,'run_1');
  assert.throws(()=>exactPrompts(['x','y','z']));
  assert.throws(()=>conversationVars('../escape',prompts));
});
test('receipt directory must be exactly the current attempt and expected version', () => {
  const meta='schema=stakeout.conversation.raw.v2\npin_id=abc\nsurface=GOOGLE_APP\nvideo_mode=worker\ntemplate_version='+CONVERSATION_VERSION;
  const path='/sdcard/stakeout/abc_conversation/run_1_2';
  assert.equal(attemptDirectory('abc',path,meta),path);
  const modern = meta.replace(CONVERSATION_VERSION, FINAL_XML_VERSION);
  assert.equal(attemptDirectory('abc',path,modern,FINAL_XML_VERSION),path);
  assert.throws(()=>attemptDirectory('abc',path,modern,CONVERSATION_VERSION));
  assert.throws(()=>attemptDirectory('abc',path,meta,FINAL_XML_VERSION));
  assert.throws(()=>attemptDirectory('abc',path+'/../other',meta));
  assert.throws(()=>attemptDirectory('abc',path,meta.replace('pin_id=abc','pin_id=def')));
});
test('partial files, path traversal, missing hashes, and oversized artifacts fail closed', () => {
  const h='a'.repeat(64);
  assert.equal(parseConversationReceipt('t01.prompt.txt',[at,h,'3','t01.prompt.txt'].join('\t')).bytes,3);
  for(const n of ['../a.xml','video_001.partial.mp4','t05.prompt.txt'])assert.throws(()=>parseConversationReceipt(n,[at,h,'3',n].join('\t')));
  assert.throws(()=>parseConversationReceipt('video_001.mp4',[at,h,'9999999999','video_001.mp4'].join('\t')));
  assert.throws(()=>parseConversationReceipt('t01.prompt.txt',[at,'UNAVAILABLE','3','t01.prompt.txt'].join('\t')));
});
test('T1 appears immediately; a clipboard candidate and missing turns are not ranked',()=>{
 const turns=initialTurns(prompts);
 advanceTurn(turns[0],'submitted',at+'\tSUBMITTED');
 assert.equal(turns[0].state,'SUBMITTED');
 assert.equal(turns[1].state,'NOT_OBSERVED');
 advanceTurn(turns[0],'turn_ready',at+'\tCANDIDATE_SAVED_UNVERIFIED');
 assert.equal(turns[0].state,'CANDIDATE_UNVERIFIED');
 assert.equal(turns[0].recommendations,null);
 assert.equal(turns[0].citations,null);
 advanceTurn(turns[1],'turn_ready',at+'\tCAPTURE_NOT_CONFIRMED');
 assert.equal(turns[1].state,'CAPTURE_NOT_CONFIRMED');
 assert.equal(turns[1].contactReadiness,null);
 assert.equal(parseRecordingTerminal(at+'\tSTOPPED\t1\t0')?.completed,1);
 assert.equal(parseRecordingTerminal(at+'\tRUNNING\t1\t0'),null);
});
