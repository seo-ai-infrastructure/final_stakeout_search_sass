import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeOfficeSnapshot, buildOfficeScanSnapshot, type OfficeScanInput } from '../packages/core/officeAnalysis';
import { buildOfficeModelContext, officeAttemptReservationMicros, officeModelCostMicros, officeRequestBody, requestOfficeInterpretation, validateOfficeModelOutput } from '../packages/core/officeModel';
import { OFFICE_MODEL_PROFILES, type OfficeGoogleConnection, type OfficeModelSelection } from '../packages/core/officeModelTypes';

function fixture() {
  const source:OfficeScanInput={id:'scan-google',userId:'account',keyword:'plumber near me',targetBusiness:'Example Plumbing',targetType:'mobile_chrome',status:'COMPLETED',totalPins:2,gridSize:3,spacingKm:1.6,centerLat:28,centerLng:-82,
    pins:[0,1].map(i=>({id:`google-pin-${i}`,rowIdx:0,colIdx:i,lat:28,lng:-82+i/100,status:'COMPLETED',rankFound:i?1:4,hasAiOverview:true,aiOverviewText:'Captured service result.',topCompetitors:['Example Plumbing','Other Plumbing'],insights:{ai:{presence:{status:'parsed',named:true,featured:null,listingCitedAsSource:false,websiteCited:i?'verified':false}}}}))};
  const snapshot=buildOfficeScanSnapshot(source,'2026-12-07T22:00:00Z'),report=analyzeOfficeSnapshot(snapshot),context=buildOfficeModelContext(report,snapshot);
  const pin=context.pins[0],observation=context.observations.find(o=>o.evidencePinIds.includes(pin.pinId))!;
  const output={findings:[{title:'Review local service clarity',interpretation:'The captured evidence may suggest a service relevance gap worth reviewing.',recommendedAction:'Compare the service descriptions with the captured competitor evidence.',evidencePinIds:[pin.pinId],observationIds:[observation.id]}]};
  return{context,output};
}
function selection(google:OfficeGoogleConnection={mode:'express'},model:string=OFFICE_MODEL_PROFILES.google.model):OfficeModelSelection{return{profileVersion:'office-model.v1',fundingMode:'byok',provider:'google',model,credentialId:'google-credential',credentialVersion:'version-1234567890',maxCostMicros:100_000,maxOutputTokens:OFFICE_MODEL_PROFILES.google.maxOutputTokens,google};}
function responseBody(output:unknown,overrides:Record<string,unknown>={}){return{responseId:'google_request_test',usageMetadata:{promptTokenCount:200,candidatesTokenCount:80,thoughtsTokenCount:20,totalTokenCount:300,cachedContentTokenCount:60},candidates:[{finishReason:'STOP',content:{role:'model',parts:[{text:JSON.stringify(output)}]}}],...overrides};}
const key='AIza'+'x'.repeat(35);

test('Google express and project requests use fixed hosts, header-only keys and bounded structured output',async()=>{
  const{context,output}=fixture();
  for(const google of [{mode:'express'},{mode:'project',projectId:'stakeout-test',location:'global'}] as OfficeGoogleConnection[]){
    const s=selection(google);let calls=0;
    const reply=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async(url,init)=>{
      calls++;
      const prefix=google.mode==='express'?'':'projects/stakeout-test/locations/global/';
      assert.equal(url,`https://aiplatform.googleapis.com/v1/${prefix}publishers/google/models/gemini-3.8-flash:generateContent`);
      assert.ok(!String(url).includes(key));assert.equal(init?.method,'POST');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');
      const headers=new Headers(init?.headers);assert.equal(headers.get('x-goog-api-key'),key);assert.equal(headers.get('authorization'),null);
      const body=JSON.parse(String(init?.body));assert.ok(!String(init?.body).includes(key));
      assert.equal(body.generationConfig.maxOutputTokens,4096);assert.equal(body.generationConfig.thinkingConfig.thinkingLevel,'LOW');
      assert.equal(body.generationConfig.responseMimeType,'application/json');assert.deepEqual(body.generationConfig.responseJsonSchema,context.schema);
      assert.equal(body.generationConfig.responseSchema,undefined);assert.equal(body.generationConfig.candidateCount,undefined);assert.equal(body.generationConfig.temperature,undefined);
      assert.equal(body.tools,undefined);assert.equal(body.cachedContent,undefined);assert.equal(body.model,undefined);
      assert.equal(body.systemInstruction.parts[0].text,context.instructions);assert.equal(body.contents[0].parts[0].text,context.evidenceJson);
      return new Response(JSON.stringify(responseBody(output)),{status:200});
    })as typeof fetch);
    assert.equal(calls,1);assert.equal(reply.outcome,'ok');assert.equal(reply.inputTokens,200);assert.equal(reply.outputTokens,100);assert.equal(reply.costMicros,1050);assert.equal(reply.requestId,'google_request_test');
    assert.ok(validateOfficeModelOutput(reply.value,context));
  }
});

test('Google counts thinking as output and cached prompt tokens once at undiscounted list prices',async()=>{
  assert.equal(officeModelCostMicros('google',1_000_000,0),1_500_000);assert.equal(officeModelCostMicros('google',0,1_000_000),7_500_000);
  const{context,output}=fixture(),s=selection();
  const reply=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async()=>new Response(JSON.stringify(responseBody(output,{usageMetadata:{promptTokenCount:300,candidatesTokenCount:100,thoughtsTokenCount:900,cachedContentTokenCount:200,totalTokenCount:1300}})),{status:200}))as typeof fetch);
  assert.equal(reply.outcome,'ok');assert.equal(reply.inputTokens,300);assert.equal(reply.outputTokens,1000);assert.equal(reply.costMicros,7950);
  const reservation=officeAttemptReservationMicros(s,officeRequestBody(s,context));
  assert.ok(reservation>officeModelCostMicros('google',Buffer.byteLength(JSON.stringify(officeRequestBody(s,context)),'utf8'),4096));assert.ok(reservation<=s.maxCostMicros);
});

test('Google Flash-Lite uses the chosen model endpoint and its own frozen reservation and usage rates',async()=>{
  const{context,output}=fixture(),s=selection({mode:'project',projectId:'ai-infrastructure-2026',location:'global'},'gemini-3.5-flash-lite'),body=officeRequestBody(s,context);let calls=0;
  const reply=await requestOfficeInterpretation({selection:s,key,body},(async(url)=>{
    calls++;assert.equal(url,'https://aiplatform.googleapis.com/v1/projects/ai-infrastructure-2026/locations/global/publishers/google/models/gemini-3.5-flash-lite:generateContent');
    return new Response(JSON.stringify(responseBody(output,{usageMetadata:{promptTokenCount:100,candidatesTokenCount:70,thoughtsTokenCount:30,totalTokenCount:200}})),{status:200});
  })as typeof fetch);
  assert.equal(calls,1);assert.equal(reply.outcome,'ok');assert.equal(reply.inputTokens,100);assert.equal(reply.outputTokens,100);assert.equal(reply.costMicros,280);
  assert.equal(officeModelCostMicros('google',100,100,'gemini-3.5-flash-lite'),280);assert.equal(officeModelCostMicros('google',100,100,'gemini-3.8-flash'),900);
  assert.equal(officeAttemptReservationMicros(s,body),Math.ceil((Buffer.byteLength(JSON.stringify(body),'utf8')*2+4096)*0.3+4096*2.5));
  assert.throws(()=>officeModelCostMicros('google',100,100,'unlisted-model'),/not supported/);
});

test('Google thought parts are excluded from final JSON while final text parts can be combined',async()=>{
  const{context,output}=fixture(),s=selection(),json=JSON.stringify(output),middle=Math.floor(json.length/2);
  const reply=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async()=>new Response(JSON.stringify(responseBody(output,{candidates:[{finishReason:'STOP',content:{role:'model',parts:[{thought:true,text:'Private intermediate reasoning is not a finding.'},{text:json.slice(0,middle)},{text:json.slice(middle),thoughtSignature:'opaque-signature'}]}}]})),{status:200}))as typeof fetch);
  assert.equal(reply.outcome,'ok');assert.deepEqual(reply.value,output);assert.ok(!JSON.stringify(reply.value).includes('Private intermediate'));
});

test('Google token exhaustion and safety refusals preserve known billed usage without partial output',async()=>{
  const{context,output}=fixture(),s=selection(),args={selection:s,key,body:officeRequestBody(s,context)};
  const exhausted=await requestOfficeInterpretation(args,(async()=>new Response(JSON.stringify(responseBody(output,{usageMetadata:{promptTokenCount:120,thoughtsTokenCount:4096,totalTokenCount:4216},candidates:[{finishReason:'MAX_TOKENS',content:{role:'model',parts:[]}}]})),{status:200}))as typeof fetch);
  assert.equal(exhausted.outcome,'failed');assert.equal(exhausted.inputTokens,120);assert.equal(exhausted.outputTokens,4096);assert.equal(exhausted.costMicros,30900);assert.equal(exhausted.value,undefined);assert.match(exhausted.reason!,/token limit/);
  const safety=await requestOfficeInterpretation(args,(async()=>new Response(JSON.stringify({usageMetadata:{promptTokenCount:120,totalTokenCount:120},promptFeedback:{blockReason:'SAFETY'}}),{status:200}))as typeof fetch);
  assert.equal(safety.outcome,'failed');assert.equal(safety.outputTokens,0);assert.equal(safety.costMicros,180);assert.equal(safety.value,undefined);
});

test('Google missing or inconsistent usage remains unknown instead of becoming a free attempt',async()=>{
  const{context,output}=fixture(),s=selection();
  for(const usageMetadata of [undefined,{}, {promptTokenCount:200}, {promptTokenCount:200,candidatesTokenCount:-1}, {promptTokenCount:200,candidatesTokenCount:80,thoughtsTokenCount:20,totalTokenCount:280}, {promptTokenCount:200,candidatesTokenCount:80,cachedContentTokenCount:201}, {promptTokenCount:200,candidatesTokenCount:'80'}, {promptTokenCount:null,candidatesTokenCount:0}, {promptTokenCount:200,candidatesTokenCount:80,thoughtsTokenCount:1_000_001}, {promptTokenCount:200,candidatesTokenCount:80,thoughtsTokenCount:null,totalTokenCount:280}, {promptTokenCount:200,candidatesTokenCount:null,totalTokenCount:200}, {promptTokenCount:200,candidatesTokenCount:80,cachedContentTokenCount:null}]){
    const reply=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async()=>new Response(JSON.stringify(responseBody(output,{usageMetadata})),{status:200}))as typeof fetch);
    assert.equal(reply.outcome,'unknown');assert.equal(reply.costMicros,undefined);assert.equal(reply.value,undefined);assert.match(reply.reason!,/reserved/);
  }
});

test('Google malformed, multiple, tool-assisted or unfinished candidates cannot publish',async()=>{
  const{context,output}=fixture(),s=selection();
  const candidates=[
    [],
    [{finishReason:'STOP',content:{parts:[{text:'not json'}]}}],
    [{finishReason:'STOP',content:{parts:[{functionCall:{name:'start_scan',args:{}}}]}}],
    [{finishReason:'SAFETY',content:{parts:[{text:JSON.stringify(output)}]}}],
    [{finishReason:'STOP',content:{parts:[]} }],
    [{finishReason:'STOP',content:{parts:[{text:JSON.stringify(output)}]}},{finishReason:'STOP',content:{parts:[{text:JSON.stringify(output)}]}}],
  ];
  for(const value of candidates){const reply=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async()=>new Response(JSON.stringify(responseBody(output,{candidates:value})),{status:200}))as typeof fetch);assert.equal(reply.outcome,'failed');assert.equal(reply.costMicros,1050);assert.equal(reply.value,undefined);}
  const toolUsage=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async()=>new Response(JSON.stringify(responseBody(output,{usageMetadata:{promptTokenCount:200,candidatesTokenCount:80,thoughtsTokenCount:20,toolUsePromptTokenCount:10,totalTokenCount:310}})),{status:200}))as typeof fetch);
  assert.equal(toolUsage.outcome,'failed');assert.equal(toolUsage.inputTokens,210);assert.equal(toolUsage.costMicros,1065);assert.equal(toolUsage.value,undefined);
});

test('Google credentials and rate errors never leak provider bodies or fall back to another funding source',async()=>{
  const{context}=fixture(),s=selection();
  for(const [status,outcome] of [[401,'blocked'],[403,'blocked'],[429,'retry'],[503,'unknown'],[400,'failed']] as const){
    let calls=0;const reply=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async(url)=>{calls++;assert.match(String(url),/^https:\/\/aiplatform\.googleapis\.com\//);return new Response(JSON.stringify({error:{code:status,status:'PROVIDER_ERROR',message:key}}),{status});})as typeof fetch);
    assert.equal(calls,1);assert.equal(reply.outcome,outcome);assert.ok(!JSON.stringify(reply).includes(key));assert.equal(reply.value,undefined);
  }
});

test('Google invalid model, project or location never reaches fetch; canceled transport sends nothing',async()=>{
  const s=selection();let calls=0;const fetcher=(async()=>{calls++;throw new Error('Unexpected request');})as typeof fetch;
  for(const invalid of [
    {...s,model:'attacker-model'},
    {...s,model:'gemini-3.5-flash-lite'},
    {...s,google:undefined},
    {...s,google:{mode:'express',baseURL:'https://evil.invalid'}},
    {...s,google:{mode:'project',projectId:'../other-project',location:'global'}},
    {...s,google:{mode:'project',projectId:'stakeout-test',location:'us-central1'}},
    {...s,maxOutputTokens:4097},
  ]){const reply=await requestOfficeInterpretation({selection:invalid as OfficeModelSelection,key,body:{}},fetcher);assert.equal(reply.outcome,'blocked');}
  const controller=new AbortController();controller.abort();
  const canceled=await requestOfficeInterpretation({selection:s,key,body:{},signal:controller.signal},fetcher);assert.equal(canceled.outcome,'blocked');assert.equal(calls,0);
});

test('Google uncertain network and oversized response preserve an unknown outcome without retrying',async()=>{
  const{context}=fixture(),s=selection();
  for(const fetcher of [async()=>{throw new Error('Possible acceptance; '+key);},async()=>new Response('x'.repeat(128_001),{status:200}),async()=>new Response('{"usageMetadata":',{status:200})]){
    let calls=0;const reply=await requestOfficeInterpretation({selection:s,key,body:officeRequestBody(s,context)},(async()=>{calls++;return fetcher();})as typeof fetch);
    assert.equal(calls,1);assert.equal(reply.outcome,'unknown');assert.ok(!JSON.stringify(reply).includes(key));assert.equal(reply.value,undefined);
  }
});
