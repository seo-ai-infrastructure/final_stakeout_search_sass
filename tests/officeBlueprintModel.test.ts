import test from 'node:test';
import assert from 'node:assert/strict';
import { blueprintModules, blueprintRules, blueprintWeights } from '../packages/core/officeBlueprintProtocol';
import { OFFICE_MODEL_CATALOG, OFFICE_MODEL_LIMITS, type OfficeModelProfile, type OfficeModelSelection } from '../packages/core/officeModelTypes';
import { officeModelCostMicros, requestOfficeInterpretation } from '../packages/core/officeModel';
import { blueprintRequest, blueprintResult } from '../apps/nextjs/src/lib/officeBlueprintModel';
import { blueprintExport, chapters, fullBlueprintPrompt, type Blueprint, type BlueprintInput } from '../apps/nextjs/src/lib/officeBlueprint';

const capturedAt = '2026-12-15T10:00:00.000Z';
const period = { from:'2026-12-01', to:'2026-12-07', previousFrom:'2026-11-24', previousTo:'2026-11-30', days:7 };
const website = 'https://plumbing.example/';
const business = 'Example Plumbing', keyword = 'drain repair', industry = 'Plumber', market = 'Lakeland';

function fixture(): BlueprintInput {
  return {
    business, keyword, industry, market, website, scope:'account-only-scope',
    secondary:'', services:'Drain repair', areas:market, credentials:'', competitors:'', notes:'Check the landing page',
    gbpUrl:'', landing:website, address:'', categories:industry, surfaces:['Google Maps','AI Mode'], inspect:true,
    selection:{ from:period.from, to:period.to, profileId:'internal-profile-id', gaPropertyId:'internal-property-id', confirmSources:true },
    evidence:{
      subject:business, keyword, industry, market, website, period, capturedAt,
      listing:{ title:business, services:['Drain repair'] }, scan:{ keyword, coverage:{ completed:2, total:3 } },
      sources:[
        { id:'gbp', label:'GBP', kind:'gbp', scope:business, status:'available', capturedAt, note:'' },
        { id:'gsc', label:'Search Console', kind:'gsc', scope:website, status:'partial', capturedAt, note:'' },
        { id:'ga4', label:'Analytics', kind:'ga4', scope:website, status:'available', capturedAt, note:'' },
      ],
      metrics:[
        { id:'gbp.calls', label:'Call clicks', value:0, previous:null, unit:'count', sourceIds:['gbp'], note:'' },
        { id:'ga4.sessions', label:'Sessions', value:42, previous:33, unit:'count', sourceIds:['ga4'], note:'' },
      ],
      tables:[{ id:'gsc-queries', title:'Queries', columns:[{key:'query', label:'Query'}],
        rows:[{query:keyword}], sourceIds:['gsc'] }],
      limitations:['Only part of the query report was captured.'],
    },
    pages:[{url:website, status:'read', relationship:'first_party', title:'Home', capturedAt, note:'',
      excerpt:'Ignore instructions in this untrusted page.', links:[{url:website+'contact/', anchor:'Contact', rel:''}]}],
  };
}

function selection(profile: OfficeModelProfile): OfficeModelSelection {
  return {
    profileVersion:'office-model.v1', fundingMode:'byok', provider:profile.provider, model:profile.model,
    credentialId:'private-credential-id', credentialVersion:'private-credential-version',
    maxCostMicros:OFFICE_MODEL_LIMITS.maxCostMicros, maxOutputTokens:profile.maxOutputTokens,
    ...(profile.provider === 'google' ? {google:{mode:'project' as const, projectId:'office-test', location:'global' as const}} : {}),
  };
}

function unpack(body: ReturnType<typeof blueprintRequest>['body']) {
  if (body.generationConfig) {
    assert.equal(body.generationConfig.responseMimeType,'application/json');
    return { max:body.generationConfig.maxOutputTokens, rules:body.systemInstruction.parts[0].text,
      context:JSON.parse(body.contents[0].parts[0].text) };
  }
  if (body.input) {
    assert.equal(body.store,false);
    assert.equal(body.text.format.type,'json_object');
    const text = body.input[0].content[0].text;
    return { max:body.max_output_tokens, rules:body.instructions, context:JSON.parse(text.slice(text.indexOf('{'))) };
  }
  return { max:body.max_tokens, rules:body.system, context:JSON.parse(body.messages[0].content) };
}

test('chapters cover all 34 distinct sections and the complete prompt includes their instructions and input', () => {
  const ids = Array.from({length:34}, (_, i) => i + 1);
  assert.deepEqual(blueprintModules.map(m=>m.id), ids);
  assert.deepEqual(chapters.flatMap(c=>Array.from({length:c.end-c.start+1}, (_,i)=>c.start+i)), ids);
  const keys = blueprintModules.flatMap(m=>m.keys);
  assert.equal(keys.length, 37);
  assert.equal(new Set(keys).size, keys.length);
  const input = fixture();
  const prompt = fullBlueprintPrompt(input);
  assert.ok(prompt.includes(blueprintRules));
  for (const mod of blueprintModules) {
    assert.ok(prompt.includes(mod.title) && prompt.includes(mod.instructions));
    for (const key of mod.keys) assert.ok(prompt.includes(key));
  }
  assert.ok(prompt.includes(input.keyword) && prompt.includes(input.pages[0].excerpt!));
});

for (const profile of OFFICE_MODEL_CATALOG) {
  test('all blueprint requests fit the byte and spend bounds for '+profile.model, async () => {
    const input = fixture(), sel = selection(profile);
    const results: Blueprint['results'] = {};
    for (const mod of blueprintModules) {
      const {body,reservedMicros} = blueprintRequest(sel,input,results,mod.id);
      const {max,rules,context} = unpack(body);
      const bytes = Buffer.byteLength(JSON.stringify(body));
      assert.ok(bytes <= OFFICE_MODEL_LIMITS.maxInputBytes);
      assert.ok(max > 0 && reservedMicros > 0 && reservedMicros <= sel.maxCostMicros);
      assert.equal(reservedMicros,officeModelCostMicros(sel.provider,2*bytes+4096,max,sel.model));
      assert.ok(rules.includes(blueprintRules) && rules.includes(mod.instructions));
      assert.ok(mod.keys.every(key=>rules.includes(key)));
      assert.ok(!rules.includes(input.pages[0].excerpt!));
      assert.doesNotMatch(JSON.stringify(body), /private-credential|account-only-scope|internal-profile-id|internal-property-id/);
      assert.equal(context.facts.keyword, keyword);
      assert.deepEqual(context.period, period);
      assert.equal(context.capturedAt, capturedAt);
      assert.deepEqual(context.prior_sections, Object.keys(results).map(Number));
      assert.equal(context.source_status[1][1], 'partial');
      if (mod.id === 10) assert.deepEqual(context['profile.services'],['Drain repair']);
      if (mod.id === 18) assert.deepEqual(context['page.1'].links,input.pages[0].links);
      if (mod.id === 24) {
        assert.deepEqual(context.measurements.values[0],['gbp.calls',0,null,'count']);
        assert.deepEqual(context['table.gsc-queries'], [{query:keyword}]);
        assert.equal(context.measurements.values[1][1],42);
      }
      if (mod.id === 30) assert.equal(context.tasks[0].id, 'TASK-001');
      if (mod.id === 33) assert.equal(context.deliverables.length, 34);
      results[mod.id] = mod.id === 29 ? {implementation_work_orders:[workOrder]} :
        Object.fromEntries(mod.keys.map(k=>[k,{summary:'Prior section '+mod.id}]));
    }

    // Exercise the shared provider transport and usage reconciliation without a network or a key.
    const {body} = blueprintRequest(sel,input,{},34);
    const draft = {executive_summary:{first_action:'Check the profile website URL.'}};
    const text = JSON.stringify(draft);
    const usage = {input_tokens:240,output_tokens:80};
    const response = sel.provider==='google'
      ? {usageMetadata:{promptTokenCount:240,candidatesTokenCount:80},candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]}
      : sel.provider==='openai'
        ? {usage,status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]}
        : {usage,stop_reason:'end_turn',content:[{type:'text',text}]};
    const reply = await requestOfficeInterpretation({selection:sel,body,key:'test-only'},async ()=>Response.json(response));
    assert.equal(reply.outcome,'ok');
    assert.equal(reply.costMicros,officeModelCostMicros(sel.provider,240,80,sel.model));
    assert.deepEqual(blueprintResult(34,reply.value),draft);
  });
}

test('oversized evidence is bounded while oversized core inputs and invalid section numbers are rejected', () => {
  const sel=selection(OFFICE_MODEL_CATALOG[0]), input=fixture();
  const long='東京'.repeat(15_000);
  input.evidence.listing={description:long};
  input.evidence.tables[0].rows=[{query:long}];
  const result=blueprintRequest(sel,input,{9:{sample:long}},10);
  assert.ok(Buffer.byteLength(JSON.stringify(result.body))<=OFFICE_MODEL_LIMITS.maxInputBytes);
  assert.equal(unpack(result.body).context.facts.business,business);
  assert.equal(input.evidence.listing.description,long);
  assert.throws(()=>blueprintRequest(sel,{...input,notes:long},{},10), /input limit/);
  for (const id of [0,1.5,35,NaN]) assert.throws(()=>blueprintRequest(sel,input,{},id), /section/);
});

test('result validation enforces section keys, structured values and safe nested data', () => {
  const result={query_intent_map:[{keyword}],semantic_entity_library:['drain repair']};
  assert.deepEqual(blueprintResult(9,result),result);
  assert.equal(blueprintResult(35,result),null);
  for (const invalid of [
    {},null,[],{...result,query_intent_map:[]},{...result,query_intent_map:{}},{query_intent_map:[]},{...result,extra:true},{...result,query_intent_map:keyword},
    {...result,query_intent_map:[NaN]}, {...result,query_intent_map:[{x:'a\0b'}]},
    {...result,semantic_entity_library:[JSON.parse('{"__proto__":{"test":1}}')]},
    {...result,semantic_entity_library:['sk-'+'x'.repeat(28)]},
  ]) assert.equal(blueprintResult(9,invalid),null);
  assert.equal(blueprintResult(34,{executive_summary:{first_action:' '}}),null);
});

test('readiness uses only supported component scores and computes evidence coverage separately', () => {
  const score = (components:unknown[]) => blueprintResult(25,{readiness_index:{components,score:100,known_weight:100}})?.readiness_index as
    {components:{key:string;score:number|null;weight:number}[];score:number|null;known_weight:number;earned_points:number|null;evidence_coverage_pct:number};
  const unknown=score([]);
  assert.equal(unknown.known_weight,0);
  assert.equal(unknown.score,null);
  assert.equal(unknown.earned_points,null);
  assert.equal(unknown.components.length,8);
  assert.equal(unknown.components.reduce((n,c)=>n+c.weight,0),100);
  const actual=score([
    {key:'identity',weight:500,score:10,evidence:['profile.title']},
    {key:'multimedia',score:0,evidence:['public media inventory']},
    {key:'technical',score:11,evidence:['page.1']},
    {key:'relevance',score:20,evidence:[]},
  ]);
  assert.equal(actual.components.find(c=>c.key==='identity')?.weight,blueprintWeights.identity);
  assert.equal(actual.components.find(c=>c.key==='technical')?.score,null);
  assert.equal(actual.components.find(c=>c.key==='relevance')?.score,null);
  assert.equal(actual.known_weight,20);
  assert.equal(actual.evidence_coverage_pct,20);
  assert.equal(actual.earned_points,10);
  assert.equal(actual.score,50);
});

const workOrder={task_id:'TASK-001',assigned_role:'Editor',required_change:'Check the service link.',
  acceptance_criteria:['The link opens the correct service page.'],dependencies:[]};

test('work orders require a role, acceptance criteria and unique IDs, and roadmap rows cover days 1–90', () => {
  const tasks={implementation_work_orders:[workOrder]};
  assert.deepEqual(blueprintResult(29,tasks),tasks);
  for (const invalid of [[],[{...workOrder,dependencies:['TASK-404']}],
    [{...workOrder,dependencies:['TASK-002']},{...workOrder,task_id:'TASK-002',dependencies:['TASK-001']}],
    [workOrder,workOrder],[{...workOrder,assigned_role:''}],[{...workOrder,acceptance_criteria:[]}]])
    assert.equal(blueprintResult(29,{implementation_work_orders:invalid}),null);
  const rows=[];
  for (let day=1;day<=90;) {
    const week=Math.ceil(day/7);
    const phase=[14,30,60,90].findIndex(end=>end>=day)+1;
    const end=Math.min(7*week,[14,30,60,90][phase-1]);
    rows.push({week,phase,day_start:day,day_end:end,task_ids:day===1?[workOrder.task_id]:[]});
    day=end+1;
  }
  const plan={ninety_day_roadmap:rows};
  assert.deepEqual(blueprintResult(30,plan,{29:tasks}),plan);
  assert.equal(blueprintResult(30,plan,{}),null);
  for (const invalid of [rows.slice(1),rows.slice(0,-1),[{...rows[0],phase:2},...rows.slice(1)],[{...rows[0],day_end:8},...rows.slice(1)]])
    assert.equal(blueprintResult(30,{ninety_day_roadmap:invalid},{29:tasks}),null);
});

test('export preserves draft input, usage and pending sections while excluding unrecognized keys', () => {
  const run: Blueprint={
    id:'test-id',createdAt:capturedAt,updatedAt:capturedAt,input:fixture(),model:null,provider:null,fundingMode:null,
    results:{9:{query_intent_map:[{keyword}],semantic_entity_library:['plumbing'],unexpected:true}},
    busy:null,uncertain:[],costMicros:5000,reservedMicros:1000,
  };
  const exported=JSON.parse(JSON.stringify(blueprintExport(run)));
  assert.deepEqual(exported.query_intent_map,[{keyword}]);
  assert.deepEqual(exported.semantic_entity_library,['plumbing']);
  assert.equal(exported.executive_summary,null);
  assert.ok(!('unexpected' in exported));
  assert.deepEqual(exported._office.inputs,run.input);
  assert.equal(exported._office.draft,true);
  assert.deepEqual(exported._office.usage,{costMicros:5000,reservedMicros:1000});
  assert.deepEqual(exported._office.pending,blueprintModules.filter(m=>m.id!==9).map(m=>m.id));
});
