import test from 'node:test';
import assert from 'node:assert/strict';
import { requestOfficeModelConnection } from '../packages/core/officeConnection';
import { OFFICE_MODEL_PROFILES, type OfficeModelSelection } from '../packages/core/officeModelTypes';

const selection=(provider:'anthropic'|'openai'='anthropic'):OfficeModelSelection=>({
  profileVersion:'office-model.v1',fundingMode:'byok',provider,model:OFFICE_MODEL_PROFILES[provider].model,
  credentialId:'saved-account-key',credentialVersion:'version-1234567890',maxCostMicros:100_000,maxOutputTokens:1600,
});
const key='sk-ant-api03-'+ 'x'.repeat(40);
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});

test('Claude connection check makes one fixed metadata GET without prompts, inference or alternate funding',async()=>{
  const s=selection();let calls=0;
  const result=await requestOfficeModelConnection({selection:s,key},(async(url,init)=>{
    calls++;assert.equal(url,`https://api.anthropic.com/v1/models/${s.model}`);assert.equal(init?.method,'GET');assert.equal(init?.body,undefined);
    assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');assert.ok(init?.signal instanceof AbortSignal);
    const headers=new Headers(init?.headers);assert.equal(headers.get('x-api-key'),key);assert.equal(headers.get('anthropic-version'),'2023-06-01');
    assert.equal(headers.get('anthropic-workspace-id'),null);assert.equal(headers.get('authorization'),null);
    return json({type:'model',id:s.model,display_name:'private-unused-name'});
  })as typeof fetch);
  assert.equal(calls,1);assert.equal(result.status,'accessible');assert.equal(result.inferenceTested,false);assert.equal(result.model,s.model);assert.match(result.checkedAt,/^\d{4}-\d{2}-\d{2}T/);
  assert.match(result.reason,/did not test generation or available credit/);assert.ok(!JSON.stringify(result).includes(key));assert.ok(!JSON.stringify(result).includes('private-unused-name'));
});

test('documented missing-workspace response identifies scope without echoing provider text or secret data',async()=>{
  const message='This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use. Add the header, or use an API key that is scoped to a workspace.';
  let calls=0;const result=await requestOfficeModelConnection({selection:selection(),key},(async()=>{
    calls++;return json({error:{type:'invalid_request_error',message:message+' '+key+' private@example.invalid'},request_id:key},400);
  })as typeof fetch);
  assert.equal(calls,1);assert.equal(result.status,'blocked');assert.equal(result.providerError?.category,'WORKSPACE_REQUIRED');assert.equal(result.providerError?.httpStatus,400);assert.equal(result.inferenceTested,false);
  assert.match(result.reason,/workspace/);for(const secret of [key,'private@example.invalid',message])assert.ok(!JSON.stringify(result).includes(secret));
});
test('Claude metadata check sends only the validated saved workspace and distinguishes inaccessible workspace',async()=>{
  const s={...selection(),anthropic:{workspaceId:'wrkspc_011CZkZaBF1tNoB5wlCeusgy'}};let calls=0;
  const result=await requestOfficeModelConnection({selection:s,key},(async(_url,init)=>{
    calls++;assert.equal(new Headers(init?.headers).get('anthropic-workspace-id'),s.anthropic.workspaceId);
    return json({error:{type:'not_found_error',message:'Workspace private-uuid not found.'}},404);
  })as typeof fetch);
  assert.equal(calls,1);assert.equal(result.status,'blocked');assert.equal(result.providerError?.category,'WORKSPACE_UNAVAILABLE');assert.ok(!JSON.stringify(result).includes('private-uuid'));
  const blocked=await requestOfficeModelConnection({selection:{...s,anthropic:{workspaceId:'wrkspc_x\r\nInjected: yes'}},key},(async()=>{calls++;throw new Error('must not run');})as typeof fetch);
  assert.equal(blocked.status,'blocked');assert.equal(calls,1);
});

test('known OAuth and admin credentials are rejected before fetch without asserting subscription type',async()=>{
  let calls=0;const fetcher=(async()=>{calls++;throw new Error('must not run');})as typeof fetch;
  for(const credential of ['sk-ant-oat01-'+ 'x'.repeat(40),'sk-ant-admin01-'+ 'x'.repeat(40)]){
    const result=await requestOfficeModelConnection({selection:selection(),key:credential},fetcher);
    assert.equal(result.status,'blocked');assert.equal(result.inferenceTested,false);assert.match(result.reason,/Developer API key/);assert.doesNotMatch(result.reason,/subscription/i);assert.ok(!JSON.stringify(result).includes(credential));
  }
  assert.equal(calls,0);
});

test('connection HTTP failures preserve safe categories with no inference reservation or automatic retry claims',async()=>{
  for(const [status,category,outcome] of [[401,'AUTHENTICATION','blocked'],[403,'PERMISSION_DENIED','blocked'],[404,'MODEL_UNAVAILABLE','blocked'],[429,'RATE_LIMIT','unavailable'],[408,'PROVIDER_UNCERTAIN','unavailable'],[500,'PROVIDER_UNCERTAIN','unavailable']]as const){
    let calls=0;const result=await requestOfficeModelConnection({selection:selection(),key},(async()=>{calls++;return json({error:{type:'invalid_request_error',message:'private-error '+key}},status);})as typeof fetch);
    assert.equal(calls,1);assert.equal(result.status,outcome);assert.equal(result.providerError?.category,category);assert.equal(result.inferenceTested,false);
    assert.doesNotMatch(result.reason,/remains reserved|bounded retry may follow/i);assert.ok(!JSON.stringify(result).includes(key));assert.ok(!JSON.stringify(result).includes('private-error'));
  }
});

test('Claude Code restrictions and documented organization hold are blocked with static explanations',async()=>{
  for(const entry of [
    {error:{type:'invalid_request_error',message:'This credential is only authorized for use with Claude Code and cannot be used for other API requests.'},category:'CREDENTIAL_UNSUPPORTED'},
    {error:{type:'invalid_request_error',message:'Admin API keys cannot call this endpoint.'},category:'CREDENTIAL_UNSUPPORTED'},
    {error:{type:'invalid_request_error',message:'private account detail',details:{error_code:'organization_on_hold',appeal_url:'https://private.invalid'}},category:'ORGANIZATION_BLOCKED'},
  ]){
    const result=await requestOfficeModelConnection({selection:selection(),key},(async()=>json({error:entry.error},400))as typeof fetch);
    assert.equal(result.status,'blocked');assert.equal(result.providerError?.category,entry.category);assert.ok(!JSON.stringify(result).includes('private'));assert.ok(!JSON.stringify(result).includes(entry.error.message));
  }
});

test('wrong providers, invalid model profiles, invalid keys and cancelled checks never send a request',async()=>{
  let calls=0;const fetcher=(async()=>{calls++;throw new Error('must not run');})as typeof fetch;
  for(const input of [
    {selection:selection('openai'),key},
    {selection:{...selection(),model:'https://attacker.invalid'},key},
    {selection:selection(),key:'not-a-key'},
    {selection:selection(),key,signal:AbortSignal.abort()},
  ])assert.equal((await requestOfficeModelConnection(input,fetcher)).status,'blocked');
  assert.equal(calls,0);
});

test('unreadable, oversized and mismatched model replies cannot claim successful access',async()=>{
  for(const fetcher of [
    async()=>new Response('<html>private failure</html>',{status:200}),
    async()=>new Response('private'.repeat(20_000),{status:200}),
    async()=>json({type:'model',id:'different-model',private:key}),
    async()=>json({type:'message',id:selection().model}),
    async()=>{throw new Error('private network failure '+key);},
  ]){
    const result=await requestOfficeModelConnection({selection:selection(),key},fetcher as typeof fetch);
    assert.notEqual(result.status,'accessible');assert.equal(result.inferenceTested,false);assert.ok(!JSON.stringify(result).includes('private'));assert.ok(!JSON.stringify(result).includes(key));
  }
  const result=await requestOfficeModelConnection({selection:selection(),key},(async()=>new Response('<html>private error</html>',{status:400,headers:{'content-type':'text/html'}}))as typeof fetch);
  assert.equal(result.status,'failed');assert.equal(result.providerError?.category,'HTTP_REJECTED');assert.equal(result.providerError?.responseState,'NON_JSON');
});
