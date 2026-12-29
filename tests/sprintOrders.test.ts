import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as workflow from '../apps/nextjs/src/lib/sprintWorkflow';

// Exercise the actual admin API, storage decisions, scan readings and workflow with
// in-memory fixtures only. Reject any unexpected dependency or outbound call.
function compile(file: string) {
  const source = readFileSync(file, 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const run = new Function('require', 'exports', js);
  return (deps: Record<string, unknown>) => {
    const api: any = {};
    run((name: string) => {
      assert.ok(Object.hasOwn(deps, name), 'Unexpected dependency ' + name);
      return deps[name];
    }, api);
    return api;
  };
}
const root = 'apps/nextjs/src/';
const route = compile(root + 'app/api/admin/gbp-sprints/route.ts');
const orders = compile(root + 'lib/sprintOrders.ts');
const evidence = compile(root + 'lib/sprintEvidence.ts');
const localRank = compile('packages/core/localRank.ts')({
  './appleMaps': { appleHomepageSearch: () => false }, './locations': { sameBusinessName: (a: string, b: string) => a === b },
});
const flags = compile('packages/core/aiFlags.ts')({});
class InputError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const origin = 'https://www.stakeoutsearch.com';
const reference = 'GBP-' + 'A'.repeat(16);
const testRef = 'GBP-' + 'B'.repeat(16);
const scope = 'gbp-sprint:' + 'a'.repeat(64);
const testScope = 'gbp-sprint:' + 'b'.repeat(64);
const buyer = 'buyer@example.com';
const receipt = { reference, email: buyer, count: 5, cents: 199700, payment: 'pi_fixture', live: true };
const brief = { business: 'Example Electric', query: 'electrician', services: 'Panel upgrades\nRewiring\nLighting', areas: 'Tampa', proof: 'License', access: true };
const when = new Date('2026-10-10T00:00:00Z');
type Row = { scope: string; key: string; value: string; updatedAt: Date };
function matches(row: Row, where: any): boolean {
  return (!where.OR || where.OR.some((x: unknown) => matches(row, x))) &&
    (['scope','key','value'] as const).every(k => {
      const v = where[k];
      return v === undefined || (typeof v === 'string' ? row[k] === v : row[k].startsWith(v.startsWith));
    });
}
function fixture() {
  const table: Row[] = [];
  const add = (scope: string, key: string, data: unknown) => table.push({scope, key, value:JSON.stringify(data), updatedAt:when});
  add(scope, 'order', {...receipt, session:'cs_live_hidden'});
  add(scope, 'brief:1', {...brief, extra:'private-unsolicited-value'});
  add(scope, 'brief:2', {...brief, business:'Example East', website:'https://example.com/', city:'Tampa'});
  add(scope, 'sent:hidden', 'private-marker');
  add(testScope, 'order', {...receipt, live:false, reference:testRef, email:'test-order@example.com'});
  add(testScope, 'brief:1', {...brief, business:'DO NOT SHOW'});
  const user = {role:'ADMIN', agent:false, email:'staff@example.com'};
  const calls: string[] = [];
  const scan = {
    id:'scan_1', keyword:brief.query, targetBusiness:brief.business, targetPlaceId:'ChIJexample',
    targetType:'mobile_chrome', status:'COMPLETED', trackAiOverviews:true, completedAt:when,
    totalPins:27, completedPins:27, failedPins:0, shareToken:'private-scan-token',
    pins:Array.from({length:27}, (_,i) => ({
      lat:27+i/100, lng:-82, status:'COMPLETED', hasAiOverview:i<12,
      rankFound:i<15 ? 2 : 9, proxyMeta:{finderShown:true} as any,
      insights:i<12 ? {ai:{presence:{status:'parsed',named:i<8}}} : null,
      videoUrl:'private-recording',
    })),
  };
  const db = {
    gridScan:{findUnique:async ({where}:any)=>{calls.push('scan');return where.id===scan.id ? scan : null;}},
    kept:{
      findMany:async ({where}:any)=>{calls.push('read');return table.filter(r=>matches(r,where));},
      findUnique:async ({where}:any)=>table.find(r=>matches(r,where.scope_key)) ?? null,
      createMany:async ({data:[row],skipDuplicates}:any)=>{
        assert.equal(skipDuplicates,true);
        if(table.some(r=>r.scope===row.scope && r.key===row.key)) return {count:0};
        table.push(row);
        return {count:1};
      },
      updateMany:async ({where,data}:any)=>{
        assert.equal(typeof where.value,'string');
        const i=table.findIndex(r=>matches(r,where));
        if(i===-1) return {count:0};
        table[i]={...table[i],...data};
        return {count:1};
      },
    },
  };
  const common={'@stakeout/core/grid':{InputError},'@stakeout/db':{db}};
  const read=evidence({...common,'node:crypto':crypto,'@stakeout/core/localRank':localRank,'@stakeout/core/aiFlags':flags});
  const stripe = async (path:string, method='GET') => {
    calls.push(method + ' ' + path);
    assert.equal(method,'GET');
    assert.equal(path,'/payment_intents/pi_fixture?expand[]=latest_charge');
    return {id:receipt.payment,currency:'usd',livemode:true,status:'succeeded',amount_received:receipt.cents,
      metadata:{kind:'gbp_sprint'},latest_charge:{amount_refunded:39940,disputed:false,billing_details:'private-billing'}};
  };
  const store=orders({...common,'server-only':{},'./sprintEvidence':read,'./sprintWorkflow':workflow,'./stripe':{stripe,stripeTestMode:()=>false}});
  const api=route({...common,'@/lib/sprintOrders':store,'@/lib/sprintEvidence':read,
    '@/lib/auth':{getSignedInUser:async()=>{if(!user.role)throw new InputError('Sign in',401);return user;}},
    '@/lib/acting':{isAgent:()=>user.agent},
    '@/lib/serviceAccess':{
      serviceResponse:(data:unknown)=>Response.json(data),
      serviceErrorResponse:(e:unknown)=>{if(!(e instanceof InputError))throw e;return Response.json({error:e.message},{status:e.status});},
    },
  });
  const post=(body:object,headers:Record<string,string>={}):Promise<Response>=>api.POST(new Request(origin+'/api/admin/gbp-sprints',{
    method:'POST', headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin',...headers},body:JSON.stringify(body),
  }));
  const save=(slot:number,work:Partial<workflow.Work>,revision=0)=>post({action:'save',reference,slot,revision,work:{...workflow.emptyWork(),...work}});
  return {table,user,calls,scan,post,save,get:api.GET as ()=>Promise<Response>};
}

test('sprint admin rejects anonymous, agency, agent and cross-origin requests before data access', async ()=>{
  const f=fixture();
  const body={action:'save',reference,slot:1,revision:0,work:workflow.emptyWork()};
  for (const [role,agent,status] of [['',false,401],['AGENCY',false,403],['ADMIN',true,403]] as const) {
    Object.assign(f.user,{role,agent});
    assert.equal((await f.get()).status,status);
    for(const action of ['scan','check','save']) assert.equal((await f.post({...body,action})).status,status);
  }
  Object.assign(f.user,{role:'ADMIN',agent:false});
  for(const [k,v] of [['origin','https://other.example'],['origin',''],['sec-fetch-site','cross-site'],['content-type','text/plain']])
    assert.equal((await f.post(body,{[k]:v})).status,403);
  assert.deepEqual(f.calls,[]);
});

test('sprint admin exposes the live intake and unfilled slots only, with no internal receipt secrets',async ()=>{
  const f=fixture();
  const text=await (await f.get()).text();
  assert.doesNotMatch(text,/cs_live_hidden|gbp-sprint:|sent:hidden|private-marker|private-unsolicited|DO NOT SHOW|test-order@example/);
  const data=JSON.parse(text);
  assert.equal(data.orders.length,1);
  const [order]=data.orders;
  assert.equal(order.email,buyer);
  assert.equal(order.slots.length,5);
  assert.deepEqual(order.slots[0].intake,brief);
  assert.equal(order.slots[1].intake.city,'Tampa');
  assert.equal(order.slots[2].intake,null);
  assert.equal((await f.post({action:'check',reference:testRef})).status,404);
  assert.equal((await f.save(6,{})).status,400);
  assert.equal((await f.save(3,{steps:['access']})).status,400);
});

test('separate location revisions survive reload and stale or racing saves cannot overwrite them',async ()=>{
  const f=fixture();
  const original=JSON.stringify(f.table);
  const race=await Promise.all(['one','two'].map(notes=>f.save(1,{notes})));
  assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);
  assert.equal((await f.save(2,{owner:'Brock',steps:['invite']})).status,200);
  assert.equal((await f.save(1,{notes:'stale'})).status,409);
  const edits=await Promise.all([f.save(1,{notes:'reviewed',pages:[0,1,2]},1),f.save(1,{notes:'confirmed',pages:[0,1,2]},1)]);
  assert.deepEqual(edits.map(x=>x.status).sort(),[200,409]);
  const [a,b,c]=(await (await f.get()).json()).orders[0].slots;
  assert.equal(a.revision,2);
  assert.ok(a.work.steps.includes('silo'));
  assert.equal(a.history.length,2);
  assert.equal(a.history[0].actor,f.user.email);
  assert.equal(b.revision,1);
  assert.equal(b.work.owner,'Brock');
  assert.equal(c.revision,0);
  assert.equal(JSON.stringify(f.table.filter(r=>r.scope.startsWith('gbp-sprint:'))),original);
});

test('refund records do not move money and checking Stripe only reads the original payment',async ()=>{
  const f=fixture();
  assert.equal((await f.save(1,{refund:'refunded'})).status,400);
  assert.equal((await f.save(1,{refund:'refunded',refundNote:'Already refunded in Stripe'})).status,200);
  assert.ok(f.calls.every(c=>c==='read'));
  const r=await f.post({action:'check',reference,payment:'pi_other'});
  assert.deepEqual(await r.json(),{refunded:39940,disputed:false,status:'succeeded'});
  assert.equal(f.calls.filter(c=>c.startsWith('GET ')).length,1);
});

test('scan imports use complete 27-location evidence and re-read client-supplied metrics on save',async ()=>{
  const f=fixture();
  const read=()=>f.post({action:'scan',id:f.scan.id});
  const r=await read();
  const raw=await r.text();
  assert.doesNotMatch(raw,/private-recording|private-scan-token|insights/);
  const s=JSON.parse(raw);
  assert.equal(s.top,15);
  assert.equal(s.ai,8);
  assert.equal(s.at,when.toISOString());
  f.scan.pins.reverse();
  assert.equal((await (await read()).json()).grid,s.grid);
  const saved=await f.save(1,{before:{at:'',top:27,ai:27,source:{...s,top:27,ai:27}}});
  const result=(await saved.json()).work.before;
  assert.equal(result.ai,8);
  assert.equal(result.top,15);
  f.scan.pins[0].insights=null;
  f.scan.pins[0].hasAiOverview=true;
  f.scan.pins[0].proxyMeta={finderShown:false,rankFrom:'ai_overview_list'};
  f.scan.pins[0].rankFound=1;
  const legacy=await (await read()).json();
  assert.equal(legacy.top,15);
  assert.equal(legacy.ai,null);
  assert.ok(legacy.warnings.length>0);
  f.scan.pins[0].status='FAILED';
  assert.equal((await read()).status,400);
  f.scan.pins[0].status='COMPLETED';
  f.scan.trackAiOverviews=false;
  assert.equal((await read()).status,400);
});
