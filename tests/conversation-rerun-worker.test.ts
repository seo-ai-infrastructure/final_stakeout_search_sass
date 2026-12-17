import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationMeasureJob, conversationJobMatches, mayRunConversationPin, queueUnclaimedConversationRetry } from '../apps/worker/src/conversationRetryJob';
import { conversationRetryKey } from '../packages/core/conversationCapture';

test('one durable queue job per accepted pin and generation, independent of the previous execution',()=>{
  const pinId='point', next='a'.repeat(64), later='b'.repeat(64);
  const original=conversationMeasureJob(pinId,null);
  const retry=conversationMeasureJob(pinId,next);
  const latest=conversationMeasureJob(pinId,later);
  assert.deepEqual(original,{jobId:pinId,data:{pinId}});
  assert.deepEqual(conversationMeasureJob(pinId,next),retry);
  assert.equal(new Set([original.jobId,retry.jobId,latest.jobId]).size,3);
  assert.notEqual(conversationMeasureJob('other',next).jobId,retry.jobId);
  const current=conversationRetryKey({conversation:{retryKey:next},conversationReruns:{[next]:{progress:{}}}});
  assert.ok(conversationJobMatches(retry.data,current));
  assert.ok(!conversationJobMatches(original.data,current));
  assert.ok(!conversationJobMatches(latest.data,current));
  assert.ok(!conversationJobMatches(retry.data,conversationRetryKey(null)));
});

test('each retried pin requires its own paid ledger entry even when the original admin pilot was free',async()=>{
  const key='c'.repeat(64);
  const pin={id:'point',scanId:'scan',scan:{userId:'owner',creditsCharged:0,totalPins:16}};
  const checks:string[][]=[];
  const initialUnpaid=async()=>false;
  const paid=async(...args:string[])=>{checks.push(args); return args.join('/')===['scan','point','owner',key].join('/');};
  assert.equal(await mayRunConversationPin(pin,'ADMIN',null,paid,initialUnpaid),true);
  assert.equal(await mayRunConversationPin({...pin,scan:{...pin.scan,creditsCharged:6}},'ADMIN',null,paid,initialUnpaid),false);
  assert.equal(await mayRunConversationPin(pin,'AGENCY',key,paid,initialUnpaid),false);
  assert.equal(await mayRunConversationPin({...pin,scan:{...pin.scan,totalPins:6}},'ADMIN',key,paid,initialUnpaid),false);
  assert.equal(checks.length,0);
  assert.equal(await mayRunConversationPin({...pin,scan:{...pin.scan,creditsCharged:6}},'ADMIN',key,paid,initialUnpaid),true);
  assert.equal(await mayRunConversationPin({...pin,id:'other'},'ADMIN',key,paid,initialUnpaid),false);
  assert.equal(await mayRunConversationPin(pin,'ADMIN','d'.repeat(64),paid,initialUnpaid),false);
  assert.deepEqual(checks[0],['scan','point','owner',key]);
});


test('initial member jobs must match their dedicated scan debit before a phone is taken',async()=>{
  const pin={id:'point',scanId:'scan',scan:{userId:'workspace',totalPins:16,creditsCharged:32}};
  let lookups=0;
  const initial=async(scanId:string,userId:string,amount:number)=>{
    lookups++;
    return scanId==='scan' && userId==='workspace' && amount===32;
  };
  const retry=async()=>false;
  const run=(p: typeof pin, role: string|undefined='AGENCY')=>mayRunConversationPin(p,role,null,retry,initial);
  assert.equal(await run(pin),true);
  assert.equal(await run(pin,'ADMIN'),true);
  assert.equal(await run({...pin,scanId:'other'}),false);
  assert.equal(await run({...pin,scan:{...pin.scan,userId:'other'}}),false);
  assert.equal(await run({...pin,scan:{...pin.scan,creditsCharged:16}}),false);
  assert.equal(lookups,5);
  for (const totalPins of [0,1.5,17,32]) assert.equal(await run({...pin,scan:{...pin.scan,totalPins}}),false);
  for (const creditsCharged of [0,-1,1,17,NaN]) assert.equal(await run({...pin,scan:{...pin.scan,creditsCharged}}),false);
  assert.equal(await mayRunConversationPin(pin,undefined,null,retry,initial),false);
  assert.equal(await mayRunConversationPin(pin,'AGENCY','different-generation',retry,initial),false);
  assert.equal(lookups,5);
});

test('a rolling deployment or replay delivers each unclaimed paid point to a capable worker',async()=>{
  const key='c'.repeat(64), paidId=conversationMeasureJob('pin',key).jobId;
  const states = new Map<string,string>([['pin','failed']]);  // original free attempt
  let adds=0;
  const queue={
    getJob:async (id:string)=>states.has(id)?{
      getState:async()=>states.get(id)!,
      remove:async()=>{states.delete(id);},
    }:undefined,
    add:async(_name:string,data:{pinId:string; conversationRetryKey?:string}, opts:{jobId?:string})=>{
      assert.deepEqual(data,{pinId:'pin',conversationRetryKey:key});
      assert.equal(opts.jobId,paidId);states.set(paidId,'waiting');adds++;
    },
  };
  const deliver=()=>queueUnclaimedConversationRetry(queue,'pin',key,{attempts:1});
  await deliver();
  await deliver();
  assert.equal(adds,1);
  states.set(paidId,'completed'); // legacy worker saw RERUN_PENDING and returned before taking a phone
  await deliver();
  assert.equal(adds,2);
  for (const state of ['active','delayed','waiting','failed']) {
    states.set(paidId,state);
    await deliver();
    assert.equal(states.get(paidId),state);
  }
  assert.equal(adds,2);
  assert.equal(states.get('pin'),'failed');
});

test('paid grids support one through sixteen locations with the matching session hold',async()=>{
  for(let totalPins=1;totalPins<=16;totalPins++){
    const pin={id:'pin',scanId:'scan',scan:{totalPins,userId:'workspace',creditsCharged:totalPins}};
    for(const valid of [false,true]){
      assert.equal(await mayRunConversationPin(pin,'AGENCY',null,async()=>false,async(s,u,n)=>valid && s==='scan' && u==='workspace' && n===totalPins),valid);
    }
  }
});
