import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  officeProvider, validOfficeApiKey, normalizeOfficeGoogleConnection, sameOfficeGoogleConnection,
  validOfficeModelSelection, managedOfficeGoogleConnection, loadOfficeModelKey,
  sealOfficeKey, openOfficeKey, OfficeModelError, officeChosenModel,
} from '../packages/core/officeModelStore';
import { OFFICE_MODEL_PROFILES, OFFICE_MODEL_CATALOG, officeModelProfile, type OfficeModelSelection } from '../packages/core/officeModelTypes';

const key='AIza'+'G'.repeat(35);
const googleSelection=(overrides:Partial<OfficeModelSelection>={}):OfficeModelSelection=>({
  profileVersion:'office-model.v1',fundingMode:'managed',provider:'google',model:'gemini-3.8-flash',
  credentialId:null,credentialVersion:'f'.repeat(64),maxCostMicros:100_000,maxOutputTokens:4096,google:{mode:'express'},...overrides,
});

test('Google Cloud is a distinct provider and API keys cannot cross provider boundaries',()=>{
  assert.equal(officeProvider('google'),'google');
  assert.equal(validOfficeApiKey(key,'google'),true);
  assert.equal(validOfficeApiKey(key,'openai'),false);
  assert.equal(validOfficeApiKey(key,'anthropic'),false);
  assert.equal(validOfficeApiKey('sk-ant-'+'a'.repeat(40),'google'),false);
  assert.equal(validOfficeApiKey('sk-proj-'+'a'.repeat(40),'google'),false);
  assert.equal(validOfficeApiKey(key+'\n','google'),false);
  assert.equal(validOfficeApiKey('ya29.'+'a'.repeat(40),'google'),false);
});

test('Google connection metadata is a strict global-only scope with no endpoint override',()=>{
  assert.deepEqual(normalizeOfficeGoogleConnection({mode:'express'}),{mode:'express'});
  assert.deepEqual(normalizeOfficeGoogleConnection({location:'global',projectId:'stakeout-project',mode:'project'}),{mode:'project',projectId:'stakeout-project',location:'global'});
  assert.equal(sameOfficeGoogleConnection({mode:'project',projectId:'stakeout-project',location:'global'},{location:'global',mode:'project',projectId:'stakeout-project'}),true);
  assert.equal(sameOfficeGoogleConnection({mode:'express'},{mode:'project',projectId:'stakeout-project',location:'global'}),false);
  for(const input of [null,{mode:'express',projectId:'unexpected'},{mode:'project',projectId:'stakeout-project',location:'us-central1'},
    {mode:'project',projectId:'../another-project',location:'global'},{mode:'project',projectId:'https://attacker.test',location:'global'},
    {mode:'project',projectId:'stakeout-project',location:'global',endpoint:'https://attacker.test'}])
    assert.throws(()=>normalizeOfficeGoogleConnection(input),OfficeModelError);
});

test('Google freezes its scope and output cap while existing provider profiles remain valid',()=>{
  assert.equal(validOfficeModelSelection(googleSelection()),true);
  assert.equal(validOfficeModelSelection(googleSelection({google:{mode:'project',projectId:'stakeout-project',location:'global'}})),true);
  assert.equal(validOfficeModelSelection(googleSelection({google:undefined})),false);
  assert.equal(validOfficeModelSelection(googleSelection({maxOutputTokens:1600})),false);
  assert.equal(validOfficeModelSelection(googleSelection({model:'an-arbitrary-model'})),false);
  for(const provider of ['openai','anthropic'] as const){
    const selection:OfficeModelSelection={profileVersion:'office-model.v1',fundingMode:'managed',provider,
      model:OFFICE_MODEL_PROFILES[provider].model,credentialId:null,credentialVersion:'f'.repeat(64),maxCostMicros:100_000,maxOutputTokens:1600};
    assert.equal(validOfficeModelSelection(selection),true);
    assert.equal(validOfficeModelSelection({...selection,google:{mode:'express'}}),false);
  }
});

test('Google model catalog allows only supported models and connection modes with fixed rates',()=>{
  assert.deepEqual(OFFICE_MODEL_CATALOG.filter(p=>p.provider==='google').map(p=>p.model),['gemini-3.8-flash','gemini-3.5-flash-lite']);
  assert.equal(officeChosenModel('google',undefined),'gemini-3.8-flash');
  assert.equal(officeChosenModel('google','gemini-3.5-flash-lite'),'gemini-3.5-flash-lite');
  assert.throws(()=>officeChosenModel('google','gemini-unapproved'),OfficeModelError);
  assert.throws(()=>officeChosenModel('openai','gemini-3.5-flash-lite'),OfficeModelError);
  assert.equal(officeModelProfile('google','gemini-unapproved'),null);
  assert.deepEqual(officeModelProfile('google','gemini-3.8-flash')?.googleModes,['express','project']);
  assert.deepEqual(officeModelProfile('google','gemini-3.5-flash-lite')?.googleModes,['project']);
  assert.equal(officeModelProfile('google','gemini-3.8-flash')?.inputMicrosPerToken,1.5);
  assert.equal(officeModelProfile('google','gemini-3.8-flash')?.outputMicrosPerToken,7.5);
  assert.equal(officeModelProfile('google','gemini-3.5-flash-lite')?.inputMicrosPerToken,0.3);
  assert.equal(officeModelProfile('google','gemini-3.5-flash-lite')?.outputMicrosPerToken,2.5);
  assert.equal(validOfficeModelSelection(googleSelection({model:'gemini-3.5-flash-lite',google:{mode:'express'}})),false);
  assert.equal(validOfficeModelSelection(googleSelection({model:'gemini-3.5-flash-lite',google:{mode:'project',projectId:'stakeout-project',location:'global'}})),true);
});

test('Google secrets use the same tenant/provider/version authenticated vault boundary',()=>{
  const vault=Buffer.alloc(32,9).toString('base64');
  const sealed=sealOfficeKey(key,'owner-one','google','version-one',vault);
  assert.equal(openOfficeKey(sealed,'owner-one','google','version-one',vault),key);
  assert.equal(openOfficeKey(sealed,'owner-two','google','version-one',vault),null);
  assert.equal(openOfficeKey(sealed,'owner-one','openai','version-one',vault),null);
  assert.equal(openOfficeKey(sealed,'owner-one','google','version-two',vault),null);
});

test('managed Google resolution detects project changes and never uses another provider key',async()=>{
  const names=['OFFICE_MODEL_ENABLED','OFFICE_GOOGLE_ENABLED','OFFICE_GOOGLE_API_KEY','OFFICE_GOOGLE_MODE','OFFICE_GOOGLE_PROJECT','OFFICE_OPENAI_API_KEY'] as const;
  const previous=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  try{
    process.env.OFFICE_MODEL_ENABLED='true';process.env.OFFICE_GOOGLE_ENABLED='true';process.env.OFFICE_GOOGLE_API_KEY=key;
    process.env.OFFICE_GOOGLE_MODE='project';process.env.OFFICE_GOOGLE_PROJECT='stakeout-project';
    const google={mode:'project' as const,projectId:'stakeout-project',location:'global' as const};
    const version=createHash('sha256').update('stakeout-office-managed:'+key+':'+JSON.stringify(google)).digest('hex');
    const selection=googleSelection({google,credentialVersion:version});
    assert.deepEqual(managedOfficeGoogleConnection(),google);
    assert.equal(await loadOfficeModelKey('owner',selection),key);
    process.env.OFFICE_GOOGLE_PROJECT='another-project';
    await assert.rejects(loadOfficeModelKey('owner',selection),(error:unknown)=>error instanceof OfficeModelError&&error.code==='GOOGLE_SCOPE_CHANGED');
    process.env.OFFICE_GOOGLE_PROJECT='stakeout-project';delete process.env.OFFICE_GOOGLE_API_KEY;
    process.env.OFFICE_OPENAI_API_KEY='sk-proj-'+'x'.repeat(40);
    await assert.rejects(loadOfficeModelKey('owner',selection),(error:unknown)=>error instanceof OfficeModelError&&error.code==='KEY_CHANGED');
    process.env.OFFICE_GOOGLE_API_KEY=key;process.env.OFFICE_GOOGLE_ENABLED='false';
    await assert.rejects(loadOfficeModelKey('owner',selection),(error:unknown)=>error instanceof OfficeModelError&&error.code==='GOOGLE_DISABLED');
    process.env.OFFICE_GOOGLE_MODE='invalid';
    assert.equal(managedOfficeGoogleConnection(),undefined);
  }finally{for(const name of names){if(previous[name]===undefined)delete process.env[name];else process.env[name]=previous[name];}}
});
