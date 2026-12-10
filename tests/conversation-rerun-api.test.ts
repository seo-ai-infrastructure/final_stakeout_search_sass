import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import { SAFE_ID } from '../packages/core/conversationCapture';
import { requestKeyValid } from '../packages/core/requestKey';

const filename = 'apps/nextjs/src/app/api/admin/conversations/[scanId]/rerun/route.ts';
const code = ts.transpileModule(readFileSync(filename, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const scanId = 'scan-16';
const context = { params: Promise.resolve({scanId}) };
const key = 'b'.repeat(64);
const quote = {scanId, pinIds:['p1','p2'], credits:4, perPin:2, quoteKey:key, totalPins:16, templateVersion:'final'};
const confirmation = {pinIds:quote.pinIds, credits:quote.credits, quoteKey:key};
const accepted = {scanId, rerunCount:2, credits:quote.credits};
const base = 'https://example.test/api/admin/conversations/scan-16/rerun';
const request = (value:unknown=confirmation,extra:Record<string,string>={}) => new Request(base, {method:'POST',
  headers:{'content-type':'application/json','idempotency-key':'retry-abcdef',...extra}, body:JSON.stringify(value)});

function setup() {
  const flags = { admin:true, owner:true, replay:false, ready:true, supports:true, template:'final',
    counts:[1,9,16], lock:true, stale:false, failedWake:false, lowBalance:false };
  const calls:string[]=[];
  const modules:Record<string,unknown> = {
    '@stakeout/core/conversationCapture':{SAFE_ID},
    '@stakeout/core/requestKey':{requestKeyValid},
    '@stakeout/core/grid':{InputError},
    '@/lib/auth':{getSignedInUser:async()=>({id:'owner', role:flags.admin?'ADMIN':'AGENCY'})},
    '@/lib/api':{errorResponse:(cause:InputError)=>Response.json({error:cause.message},{status:cause.status??500})},
    '@/lib/conversationLaunch':{
      withConversationLaunchLock:async(user:string,run:()=>Promise<unknown>)=>{
        assert.equal(user,'owner'); calls.push('lock');
        if (!flags.lock) throw new InputError('Another launch is being prepared.',409);
        return run();
      },
      conversationWorkerReadiness:async()=>{calls.push('worker');return{
        ready:flags.ready,reason:flags.ready?null:'Worker unavailable.',rerunPins:flags.supports,version:flags.template,supportedPointCounts:flags.counts};},
    },
    '@stakeout/core/conversationRerun':{
      quoteConversationRerun:async(id:string,user:string)=>{
        assert.equal(id,scanId);assert.equal(user,'owner');calls.push('quote');
        if(!flags.owner)throw new InputError('Conversation unavailable.',404);
        return flags.stale?{...quote,quoteKey:'c'.repeat(64)}:quote;
      },
      lookupConversationRerun:async(id:string,user:string,body:unknown,requestKey:string)=>{
        assert.equal(id,scanId);assert.equal(user,'owner');assert.ok(body);assert.equal(requestKey,'retry-abcdef');
        calls.push('lookup');return flags.replay?accepted:null;
      },
      requestConversationRerun:async(id:string,user:string,body:unknown,requestKey:string)=>{
        assert.equal(id,scanId);assert.equal(user,'owner');assert.deepEqual(body,confirmation);assert.equal(requestKey,'retry-abcdef');
        calls.push('commit');if(flags.lowBalance)throw new InputError('Insufficient credits for the failed locations.',402);
        flags.replay=true;return accepted;
      },
    },
    '@stakeout/core/wake':{wakeWorker:async()=>{calls.push('wake');if(flags.failedWake)throw new Error('lost signal');}},
  };
  const mod={exports:{} as typeof import('../apps/nextjs/src/app/api/admin/conversations/[scanId]/rerun/route')};
  new Function('require','exports',code)((id:string)=>{if(!(id in modules))throw new Error('Unexpected dependency '+id);return modules[id];},mod.exports);
  return { route:mod.exports, flags, calls };
}

test('conversation quotes only read owned admin data and never wake or queue a worker',async()=>{
  const {route,flags,calls}=setup();
  let response=await route.GET(new Request(base),context);
  assert.equal(response.status,200);assert.deepEqual(await response.json(),quote);
  assert.match(response.headers.get('cache-control')??'',/private, no-store/);
  assert.deepEqual(calls,['quote']);
  flags.owner=false; assert.equal((await route.GET(new Request(base),context)).status,404);
  flags.admin=false; response=await route.POST(request(),context);
  assert.equal(response.status,403);assert.deepEqual(calls,['quote','quote']);
});

test('rerun admission checks the matching worker, original plan, launch slot and quote before queuing',async()=>{
  for(const [change,status] of [
    [{lock:false},409],[{ready:false},503],[{supports:false},503],[{template:'old'},503],
    [{counts:[1,9]},503],[{stale:true},409],[{owner:false},404],
  ] as const) {
    const {route,flags,calls}=setup(); Object.assign(flags,change);
    assert.equal((await route.POST(request(),context)).status,status);
    assert.ok(!calls.includes('commit'));assert.ok(!calls.includes('wake'));
  }
  const {route,calls}=setup();
  for(const [r,status] of [
    [request(confirmation,{'origin':'https://other.example'}),403],
    [request(confirmation,{'sec-fetch-site':'cross-site'}),403],
    [request(confirmation,{'content-type':'text/plain'}),415],
    [request(confirmation,{'idempotency-key':''}),400],
    [request({...confirmation,pinIds:[]}),400], [request({...confirmation,pinIds:['p1','p1']}),400],
    [request({...confirmation,pinIds:['bad/id']}),400], [request({...confirmation,credits:-1}),400],
  ] as const) assert.equal((await route.POST(r,context)).status,status);
  assert.deepEqual(calls,[]);
});

test('the user must confirm the exact paid amount and locations, and insufficient credits never wake the worker',async()=>{
  const {route,flags,calls}=setup();
  for(const body of [{...confirmation,credits:0},{...confirmation,pinIds:['p1','p3']}]) {
    assert.equal((await route.POST(request(body),context)).status,409);
    assert.ok(!calls.includes('worker'));assert.ok(!calls.includes('commit'));assert.ok(!calls.includes('wake'));
  }
  flags.lowBalance=true;
  assert.equal((await route.POST(request(),context)).status,402);
  assert.ok(!flags.replay);assert.ok(!calls.includes('wake'));
});

test('a committed rerun survives a lost wake and replays after the worker goes offline',async()=>{
  const {route,flags,calls}=setup(); flags.failedWake=true;
  const first=await route.POST(request(),context);
  assert.equal(first.status,202);assert.deepEqual(await first.json(),accepted);
  assert.deepEqual(calls,['lookup','lock','quote','worker','commit','wake']);
  flags.ready=false;flags.lock=false;calls.length=0;
  const second=await route.POST(request(),context);
  assert.equal(second.status,202);assert.deepEqual(await second.json(),accepted);
  assert.deepEqual(calls,['lookup']);
});
