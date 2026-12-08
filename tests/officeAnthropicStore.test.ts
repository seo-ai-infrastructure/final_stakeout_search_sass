import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  normalizeOfficeAnthropicConnection, sameOfficeAnthropicConnection, resolveOfficeAnthropicConnectionInput,
  managedOfficeAnthropicConnection, validOfficeModelSelection, loadOfficeModelKey, saveOfficeModelSettings, OfficeModelError,
} from '../packages/core/officeModelStore';
import { OFFICE_MODEL_PROFILES, type OfficeModelSelection } from '../packages/core/officeModelTypes';

const key='sk-ant-api03-'+ 'a'.repeat(40);
const scope={workspaceId:'wrkspc_011CZkZaBF1tNoB5wlCeusgy'};
const selection=(overrides:Partial<OfficeModelSelection>={}):OfficeModelSelection=>({
  profileVersion:'office-model.v1',fundingMode:'managed',provider:'anthropic',model:OFFICE_MODEL_PROFILES.anthropic.model,
  credentialId:null,credentialVersion:'f'.repeat(64),maxCostMicros:100_000,maxOutputTokens:1600,...overrides,
});

test('Claude scope accepts a bounded workspace ID and rejects cross-provider fields and header injection',()=>{
  assert.deepEqual(normalizeOfficeAnthropicConnection(scope),scope);
  for(const value of [null,undefined,[],{},'wrkspc_a',{workspaceId:'workspace'},
    {workspaceId:'wrkspc_a\r\nAuthorization: stolen'},{workspaceId:' wrkspc_a'},
    {workspaceId:'wrkspc_é'},{workspaceId:'wrkspc_'+ 'a'.repeat(122)},
    {...scope,endpoint:'https://attacker.invalid'},{...scope,mode:'express'},
  ])assert.throws(()=>normalizeOfficeAnthropicConnection(value),OfficeModelError);
  assert.equal(sameOfficeAnthropicConnection(scope,{...scope}),true);
  assert.equal(sameOfficeAnthropicConnection(scope,{workspaceId:'wrkspc_other'}),false);
  assert.equal(sameOfficeAnthropicConnection(undefined,null),true);
  assert.equal(sameOfficeAnthropicConnection(undefined,{}),false);
  assert.equal(sameOfficeAnthropicConnection({},{}),false);
});

test('omitted Claude workspace preserves scope, null clears it, and invalid saved scope fails closed',()=>{
  assert.deepEqual(resolveOfficeAnthropicConnectionInput(scope,undefined),scope);
  assert.equal(resolveOfficeAnthropicConnectionInput(scope,null),undefined);
  assert.deepEqual(resolveOfficeAnthropicConnectionInput(scope,{workspaceId:'wrkspc_next'}),{workspaceId:'wrkspc_next'});
  assert.equal(resolveOfficeAnthropicConnectionInput(null,undefined),undefined);
  assert.throws(()=>resolveOfficeAnthropicConnectionInput({mode:'express'},undefined),OfficeModelError);
  assert.equal(resolveOfficeAnthropicConnectionInput({mode:'express'},null),undefined);
  assert.throws(()=>resolveOfficeAnthropicConnectionInput(scope,{workspaceId:'bad'}),OfficeModelError);
});

test('frozen selections preserve legacy Claude but reject malformed or cross-provider workspace metadata',()=>{
  assert.equal(validOfficeModelSelection(selection()),true);
  assert.equal(validOfficeModelSelection(selection({anthropic:scope})),true);
  assert.equal(validOfficeModelSelection(selection({anthropic:{workspaceId:'bad'}})),false);
  assert.equal(validOfficeModelSelection(selection({anthropic:null as never})),false);
  assert.equal(validOfficeModelSelection(selection({provider:'openai',model:OFFICE_MODEL_PROFILES.openai.model,anthropic:scope})),false);
  assert.equal(validOfficeModelSelection(selection({provider:'google',model:OFFICE_MODEL_PROFILES.google.model,maxOutputTokens:4096,google:{mode:'express'},anthropic:scope})),false);
});

test('save rejects browser-owned managed or cross-provider Claude scope before vault or database access',async()=>{
  for(const input of [
    {provider:'openai',fundingMode:'byok',anthropic:scope},
    {provider:'google',fundingMode:'byok',anthropic:null},
    {provider:'anthropic',fundingMode:'managed',anthropic:scope},
    {provider:'anthropic',fundingMode:'managed',anthropic:null},
    {provider:'anthropic',fundingMode:'byok',anthropic:{workspaceId:'bad'}},
  ])await assert.rejects(saveOfficeModelSettings('owner',input),(error:unknown)=>error instanceof OfficeModelError&&['ANTHROPIC_SCOPE_INPUT','ANTHROPIC_CONNECTION_INVALID'].includes(error.code));
});

test('managed Claude keeps legacy fingerprints and freezes every configured workspace without fallback',async()=>{
  const names=['OFFICE_MODEL_ENABLED','OFFICE_ANTHROPIC_API_KEY','OFFICE_ANTHROPIC_WORKSPACE_ID','OFFICE_OPENAI_API_KEY']as const;
  const previous=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  try{
    process.env.OFFICE_MODEL_ENABLED='true';process.env.OFFICE_ANTHROPIC_API_KEY=key;delete process.env.OFFICE_ANTHROPIC_WORKSPACE_ID;
    const legacy=selection({credentialVersion:createHash('sha256').update('stakeout-office-managed:'+key).digest('hex')});
    assert.equal(managedOfficeAnthropicConnection(),undefined);assert.equal(await loadOfficeModelKey('owner',legacy),key);
    process.env.OFFICE_ANTHROPIC_WORKSPACE_ID=scope.workspaceId;
    await assert.rejects(loadOfficeModelKey('owner',legacy),(error:unknown)=>error instanceof OfficeModelError&&error.code==='ANTHROPIC_SCOPE_CHANGED');
    const scoped=selection({anthropic:scope,credentialVersion:createHash('sha256').update('stakeout-office-managed:'+key+':anthropic:'+JSON.stringify(scope)).digest('hex')});
    assert.deepEqual(managedOfficeAnthropicConnection(),scope);assert.equal(await loadOfficeModelKey('owner',scoped),key);
    process.env.OFFICE_ANTHROPIC_WORKSPACE_ID='wrkspc_another';
    await assert.rejects(loadOfficeModelKey('owner',scoped),(error:unknown)=>error instanceof OfficeModelError&&error.code==='ANTHROPIC_SCOPE_CHANGED');
    delete process.env.OFFICE_ANTHROPIC_WORKSPACE_ID;
    await assert.rejects(loadOfficeModelKey('owner',scoped),(error:unknown)=>error instanceof OfficeModelError&&error.code==='ANTHROPIC_SCOPE_CHANGED');
    process.env.OFFICE_ANTHROPIC_WORKSPACE_ID='bad';
    await assert.rejects(loadOfficeModelKey('owner',legacy),(error:unknown)=>error instanceof OfficeModelError&&error.code==='ANTHROPIC_CONNECTION_INVALID');
    delete process.env.OFFICE_ANTHROPIC_WORKSPACE_ID;delete process.env.OFFICE_ANTHROPIC_API_KEY;process.env.OFFICE_OPENAI_API_KEY='sk-proj-'+ 'b'.repeat(40);
    await assert.rejects(loadOfficeModelKey('owner',legacy),(error:unknown)=>error instanceof OfficeModelError&&error.code==='KEY_CHANGED');
  }finally{for(const name of names){if(previous[name]===undefined)delete process.env[name];else process.env[name]=previous[name];}}
});
