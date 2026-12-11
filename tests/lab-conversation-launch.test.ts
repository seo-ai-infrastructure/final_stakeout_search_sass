import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as grid from '../packages/core/grid';
import * as conversation from '../packages/core/conversationCapture';
import * as pilot from '../packages/core/conversationPilot';
import { scanCost } from '../packages/core/network';
import { speedFactor } from '../packages/core/speed';
import { requestKeyValid } from '../packages/core/requestKey';
import { sameOfficeOrigin } from '../packages/core/platformIdentity';

function load<T>(file:string, dependencies:Record<string, unknown>, optional: string[] = []):T {
  const js=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  new Function('require','exports',js)((id:string)=>{
    if (Object.hasOwn(dependencies,id)) return dependencies[id];
    if (optional.includes(id)) return {};
    throw Error('Unexpected import: '+id);
  },exports);
  return exports as T;
}

const url='https://example.test/api/intelligence-lab/conversations';
const input={pointCount:16,credits:32,prompts:['Plumbers','Water heaters','Which offer same-day service?','Who can I call?'],targetBusiness:'Example Plumbing',centerLat:28.04,centerLng:-81.94};
type Scan={id:string;userId:string;status:string;targetType:string;requestKey:string;creditsCharged:number;totalPins:number;pins:{create:unknown[]}};
function setup() {
  let scans:Scan[]=[],ledger:unknown[]=[];
  const state={balance:40,price:2,member:true,worker:true,owner:'example-owner',wakes:0};
  const collection={
    findUnique:async({where}:{where:{requestKey:string}})=>scans.find(s=>s.requestKey===where.requestKey),
    findFirst:async({where}:{where:{userId:string;targetType:string;requestKey:{startsWith:string}}})=>scans.find(s=>s.userId===where.userId&&s.targetType===where.targetType&&s.requestKey.startsWith(where.requestKey.startsWith)),
    findMany:async({where}:{where:{userId:string;targetType:string}})=>scans.filter(s=>s.userId===where.userId&&s.targetType===where.targetType),
    count:async({where}:{where:{userId:string;targetType:string;status:{in:string[]}}})=>scans.filter(s=>s.userId===where.userId&&s.targetType===where.targetType&&where.status.in.includes(s.status)).length,
    create:async({data}:{data:Scan})=>{const s={...data,id:'scan-'+(scans.length+1),status:'QUEUED'};scans.push(s);return s;},
  };
  const tx={gridScan:collection,$queryRaw:async()=>[],
    user:{updateMany:async({data}:{data:{creditBalance:{decrement:number}}})=>{const cost=data.creditBalance.decrement;if(state.balance<cost)return {count:0};state.balance-=cost;return {count:1};}},
    creditLedger:{create:async({data}:{data:unknown})=>{ledger.push(data);}},
  };
  const db={...tx,$transaction:async(run:(client:typeof tx)=>Promise<unknown>)=>{
    const initial={scans:scans.slice(),ledger:ledger.slice(),balance:state.balance};
    try { return await run(tx); } catch(error) {scans=initial.scans;ledger=initial.ledger;state.balance=initial.balance;throw error;}
  }};
  const settings={getSettings:async()=>({mobileCreditsPerPoint:state.price}),creditsPerPoint:(_:string,s:{mobileCreditsPerPoint:number})=>s.mobileCreditsPerPoint};
  const billing=load<typeof import('../packages/core/conversationRerunBilling')>('packages/core/conversationRerunBilling.ts',{'@stakeout/db':{db}});
  const core=load<typeof import('../packages/core/scans')>('packages/core/scans.ts',{
    'node:crypto':crypto,'./conversationCapture':conversation,'./conversationPilot':pilot,'./conversationRerunBilling':billing,
    '@stakeout/db':{db,Prisma:{PrismaClientKnownRequestError:class extends Error {}}},'./grid':grid,
    './settings':settings,'./network':{scanCost},'./speed':{speedFactor},'./proxyGeo':{ispForPin:()=>null},
  },['./localRank','./rerun','./alerts','./networkChoice','./webhooks','./overflowTown','./officeScanEvents','./forecastQueue']);
  const readiness={
    conversationWorkerReadiness:async()=>({ready:true,version:conversation.FINAL_XML_VERSION,supportedPointCounts:[1,9,16],labMemberScans:state.worker}),
    withConversationLaunchLock:async(_:string,run:()=>Promise<unknown>)=>run(),
  };
  const service=load<typeof import('../apps/nextjs/src/lib/conversationScanLaunch')>('apps/nextjs/src/lib/conversationScanLaunch.ts',{
    'node:crypto':crypto,'@stakeout/db':{db},'@stakeout/core/grid':grid,'@stakeout/core/conversationPilot':pilot,
    '@stakeout/core/conversationCapture':conversation,'@stakeout/core/proxyLists':{listsEnabled:()=>false},
    '@stakeout/core/scans':core,'@stakeout/core/wake':{wakeWorker:async()=>{state.wakes++;}},'./conversationLaunch':readiness,
  });
  const route=load<typeof import('../apps/nextjs/src/app/api/intelligence-lab/conversations/route')>('apps/nextjs/src/app/api/intelligence-lab/conversations/route.ts',{
    '@stakeout/db':{db},'@stakeout/core/grid':grid,'@stakeout/core/conversationCapture':conversation,
    '@stakeout/core/requestKey':{requestKeyValid},'@stakeout/core/platformIdentity':{sameOfficeOrigin},
    '@stakeout/core/settings':settings,'@/lib/conversationScanLaunch':service,'@/lib/conversationLaunch':readiness,
    '@/lib/api':{errorResponse:(err:Error & {status?:number})=>Response.json({error:err.message},{status:err.status||500})},
    '@/lib/labConversationAccess':{requireLabConversationWorkspace:async()=>{if(!state.member)throw new grid.InputError('Members only.',403);return {id:state.owner,creditBalance:state.balance};}},
  });
  const post=(body:Record<string,unknown>=input,key='example-request-1',headers:Record<string,string>={})=>route.POST(new Request(url,{
    method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key,...headers},body:JSON.stringify(body),
  }));
  return {state,post,route,scans:()=>scans,ledger:()=>ledger};
}

test('a member can launch sixteen real server-planned points on the first scan, confirming one charge per pin',async()=>{
  const s=setup(),get=await s.route.GET();
  assert.equal(get.status,200); assert.deepEqual(await get.json(),{
    scans:[],ready:true,supportedPointCounts:[1,9,16],reason:null,creditsPerPin:2,creditBalance:40,
  });
  const r=await s.post({...input,free:true,totalPins:99,pins:Array(25).fill({lat:0,lng:0})});
  assert.equal(r.status,202); assert.deepEqual(await r.json(),{scanId:'scan-1'});
  assert.equal(s.state.balance,8);assert.equal(s.state.wakes,1);
  const [scan]=s.scans();assert.equal(scan.totalPins,16);assert.equal(scan.pins.create.length,16);assert.equal(scan.creditsCharged,32);
  assert.deepEqual(s.ledger(),[{scanId:'scan-1',userId:'example-owner',amount:-32,reason:'LAB_CONVERSATION_SCAN_HOLD',externalEventId:'lab-conversation-launch:scan-1'}]);
  for(const eligible of [1,9]){
    const x=setup();assert.equal((await x.post({...input,pointCount:eligible,credits:eligible*2})).status,202);
    assert.equal(x.scans()[0].totalPins,eligible);
  }
});

test('duplicates reuse the original receipt without another charge, and an active scan blocks another launch',async()=>{
  const s=setup();assert.equal((await s.post()).status,202);
  s.state.worker=false;
  assert.deepEqual(await (await s.post()).json(),{scanId:'scan-1'});
  s.state.worker=true;
  assert.equal((await s.post(input,'example-request-2')).status,409);
  s.scans()[0].status='COMPLETED';
  assert.equal((await s.post({...input,prompts:['Other query',...input.prompts.slice(1)]})).status,409);
  assert.equal(s.ledger().length,1);assert.equal(s.state.balance,8);assert.equal(s.state.wakes,1);
  s.state.owner='another-workspace';assert.deepEqual((await (await s.route.GET()).json()).scans,[]);
});

test('unsupported point counts, bad prompts, stale pricing and insufficient balances never occupy the fleet',async()=>{
  const s=setup();
  for(const pointCount of [0,2,17,25,64,'16',null]){
    assert.equal((await s.post({...input,pointCount})).status,400);
  }
  assert.equal((await s.post({...input,prompts:['a',' A ','b','c']})).status,400);
  assert.equal((await s.post({...input,credits:16})).status,409);
  s.state.balance=2; assert.equal((await s.post()).status,402);
  s.state.member=false;assert.equal((await s.route.GET()).status,403);assert.equal((await s.post()).status,403);
  s.state.member=true;s.state.worker=false;assert.equal((await s.post()).status,503);
  assert.deepEqual((await (await s.route.GET()).json()).supportedPointCounts,[]);
  assert.equal((await s.post(input,'example-other-key',{Origin:'https://elsewhere.test'})).status,403);
  assert.equal(s.ledger().length,0);assert.equal(s.scans().length,0);assert.equal(s.state.wakes,0);
});
