import test from 'node:test';
import assert from 'node:assert/strict';
import { FINAL_XML_VERSION } from '../packages/core/conversationCapture';
import { conversationRerunQuote } from '../packages/core/conversationRerun';
import { labConversationScanHold, labConversationScanPaid, conversationHold, conversationRetryAmount, conversationRetryRefundReason } from '../packages/core/conversationRerunBilling';

function scan() {
  const keyword='Who repairs a boiler?',targetBusiness='Fern Heating';
  const prompts=[keyword,'Who works tonight?','Compare their fees','Who should I call?'];
  const pins=Array.from({length:16},(_,i)=>({
    id:'p'+i,status:i<10?'COMPLETED':'FAILED',lat:28+i/100,lng:-82,updatedAt:new Date(1000),startedAt:i===15?null:new Date(0),
    lastError:i<10?null:'capture failed',isRefunded:false,insights:{conversation:{prompts,templateVersion:FINAL_XML_VERSION}},
  }));
  return {id:'scan',status:'PARTIAL',keyword,targetBusiness,totalPins:16,failedPins:6,completedPins:10,creditsCharged:0,pins};
}

test('the standard mobile rate pays for four turns together, and covers only failed coordinates even on a free pilot',()=>{
  const row=scan();
  const quote=conversationRerunQuote(row,2);
  assert.deepEqual(quote.pinIds,['p10','p11','p12','p13','p14','p15']);
  assert.equal(quote.credits,12);
  assert.equal(quote.perPin,2);
  assert.equal(quote.templateVersion,FINAL_XML_VERSION);
  assert.equal(conversationRerunQuote({...row,creditsCharged:12},2).credits,12);
  assert.notEqual(conversationRerunQuote(row,1).quoteKey,quote.quoteKey);
  const changed=structuredClone(row);
  changed.pins[12].insights.conversation.prompts[2]='Different follow-up';
  assert.notEqual(conversationRerunQuote(changed,2).quoteKey,quote.quoteKey);
  for (const bad of [{...row,status:'RUNNING'},{...row,failedPins:5},{...row,pins:row.pins.slice(1)}])
    assert.deepEqual(conversationRerunQuote(bad,2).pinIds,[]);
  assert.deepEqual(conversationRerunQuote(row,0).pinIds,[]);
});

test('a refund uses the debit from this exact pin, attempt, owner and scan',async()=>{
  const key='b'.repeat(64);
  const hold=conversationHold('scan','pin','owner',key,3);
  assert.equal(hold.amount,-3);
  assert.equal(hold.externalEventId,'conversation-hold:pin:'+key);
  assert.equal(conversationRetryRefundReason(key),'CONVERSATION_RETRY_REFUND_'+key);
  const read = (data:unknown) => ({creditLedger:{findUnique:async()=>data}}) as unknown as Parameters<typeof conversationRetryAmount>[0];
  assert.equal(await conversationRetryAmount(read(hold),'scan','pin','owner',key),3);
  for (const invalid of [null,{...hold,amount:3},{...hold,scanId:'other'},{...hold,pinId:'other'},{...hold,userId:'other'},
    {...hold,reason:'CONVERSATION_RETRY_HOLD_'+'a'.repeat(64)}])
    assert.equal(await conversationRetryAmount(read(invalid),'scan','pin','owner',key),0);
});

test('a selected completed or failed point gets its own one-point quote on a terminal scan',()=>{
  const row=scan();
  const selected=conversationRerunQuote(row,3,'p0');
  assert.deepEqual(selected.pinIds,['p0']);
  assert.equal(selected.credits,3);
  assert.deepEqual(conversationRerunQuote(row,3,'p13').pinIds,['p13']);
  assert.deepEqual(conversationRerunQuote(row,3,'foreign').pinIds,[]);
  assert.deepEqual(conversationRerunQuote({...row,status:'RUNNING'},3,'p0').pinIds,[]);
  assert.deepEqual(conversationRerunQuote({...row,completedPins:9},3,'p0').pinIds,[]);
  assert.notEqual(conversationRerunQuote(row,2,'p0').quoteKey,selected.quoteKey);
  row.pins[0].updatedAt=new Date(2000);
  assert.notEqual(conversationRerunQuote(row,3,'p0').quoteKey,selected.quoteKey);
  const onlyFailed={...row,status:'PARTIAL',failedPins:1,completedPins:15,
    pins:row.pins.map((p,i)=>({...p,status:i===5?'FAILED':'COMPLETED'}))};
  assert.deepEqual(conversationRerunQuote(onlyFailed,3).pinIds,['p5']);
  assert.notEqual(conversationRerunQuote(onlyFailed,3).quoteKey,conversationRerunQuote(onlyFailed,3,'p5').quoteKey);
  const allCompleted={...row,status:'COMPLETED',failedPins:0,completedPins:16,
    pins:row.pins.map(p=>({...p,status:'COMPLETED'}))};
  assert.deepEqual(conversationRerunQuote(allCompleted,3).pinIds,[]);
  assert.deepEqual(conversationRerunQuote(allCompleted,3,'p5').pinIds,['p5']);
});


test('only a scan-level member-launch debit for the full booked amount authorizes its initial pins', async()=>{
  const stored = {...labConversationScanHold('scan','owner',32), pinId:null};
  let row: Record<string, unknown> | null = stored;
  let lookedUp = 0;
  const client = {creditLedger:{findUnique:async(query: {where:{externalEventId:string}})=>{
    lookedUp++;
    assert.equal(query.where.externalEventId, 'lab-conversation-launch:scan');
    return row;
  }}} as unknown as NonNullable<Parameters<typeof labConversationScanPaid>[3]>;
  const verify = (credits=32) => labConversationScanPaid('scan','owner',credits,client);
  assert.equal(await verify(),true);
  for (const mismatch of [{scanId:'other'},{userId:'other'},{reason:'SCAN_HOLD'},{amount:-16},{pinId:'point'}]) {
    row={...stored,...mismatch};
    assert.equal(await verify(),false);
  }
  row=null;
  assert.equal(await verify(),false);
  const total=lookedUp;
  for(const invalid of [0,-1,NaN,1.5]) assert.equal(await verify(invalid),false);
  assert.equal(lookedUp,total);
});
