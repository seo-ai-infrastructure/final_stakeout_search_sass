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
import * as ukPlaces from '../packages/core/ukPlaces';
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
  const state={balance:40,price:2,allowed:true,worker:true,owner:'example-owner',wakes:0};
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
    './settings':settings,'./network':{scanCost},'./speed':{speedFactor},'./proxyGeo':{ispForPin:()=>null},'./ukPlaces':ukPlaces,
  },['./scanNumbers','./googleListing','./rerun','./alerts','./networkChoice','./webhooks','./overflowTown','./officeScanEvents','./forecastQueue']);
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
    'node:crypto':crypto,'@stakeout/db':{db},'@stakeout/core/grid':grid,'@stakeout/core/conversationCapture':conversation,
    '@stakeout/core/requestKey':{requestKeyValid},'@stakeout/core/platformIdentity':{sameOfficeOrigin},
    '@stakeout/core/settings':settings,'@/lib/conversationScanLaunch':service,'@/lib/conversationLaunch':readiness,
    '@/lib/api':{errorResponse:(err:Error & {status?:number})=>Response.json({error:err.message},{status:err.status||500})},
    '@/lib/labConversationAccess':{requireLabConversationWorkspace:async()=>{if(!state.allowed)throw new grid.InputError('Workspace access required.',403);return {id:state.owner,creditBalance:state.balance};}},
  });
  const post=(body:Record<string,unknown>=input,key='example-request-1',headers:Record<string,string>={})=>route.POST(new Request(url,{
    method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key,...headers},body:JSON.stringify(body),
  }));
  return {state,post,route,service,readiness,scans:()=>scans,ledger:()=>ledger};
}

test('a member can launch sixteen real server-planned points on the first scan, confirming one charge per pin',async()=>{
  const s=setup(),get=await s.route.GET(new Request(url));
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
  const key=crypto.createHash('sha256').update('map-workspace:'+s.state.owner).digest('hex');
  const poll=()=>s.route.GET(new Request(url,{headers:{'x-scan-workspace':key}}));
  assert.equal((await poll()).status,200);
  s.state.owner='another-workspace';
  assert.equal((await poll()).status,409);
  assert.deepEqual((await (await s.route.GET(new Request(url))).json()).scans,[]);
});

test('unsupported point counts, bad prompts, stale pricing and insufficient balances never occupy the fleet',async()=>{
  const s=setup();
  for(const pointCount of [0,2,17,25,64,'16',null]){
    assert.equal((await s.post({...input,pointCount})).status,400);
  }
  assert.equal((await s.post({...input,prompts:['a',' A ','b','c']})).status,400);
  assert.equal((await s.post({...input,credits:16})).status,409);
  s.state.balance=2; assert.equal((await s.post()).status,402);
  s.state.allowed=false;assert.equal((await s.route.GET(new Request(url))).status,403);assert.equal((await s.post()).status,403);
  s.state.allowed=true;s.state.worker=false;assert.equal((await s.post()).status,503);
  assert.deepEqual((await (await s.route.GET(new Request(url))).json()).supportedPointCounts,[]);
  assert.equal((await s.post(input,'example-other-key',{Origin:'https://elsewhere.test'})).status,403);
  assert.equal(s.ledger().length,0);assert.equal(s.scans().length,0);assert.equal(s.state.wakes,0);
});

import * as layout from '../apps/nextjs/src/components/conversation/layout';
import * as geometry from '../apps/nextjs/src/app/admin/new-map-scan/geometry';
const business={id:'location',centerLat:28.04,centerLng:-81.94,name:'Example Plumbing',domain:'plumbing.example',kgmid:null,centerLabel:'Lakeland',keywords:['plumber']};
const choice={pattern:'spokes',miles:4,duration:15,selection:null};
function studio() {
  const s=setup();
  s.readiness.conversationWorkerReadiness=async()=>({ready:true,version:conversation.FINAL_XML_VERSION,supportedPointCounts:pilot.PAID_CONVERSATION_COUNTS,labMemberScans:s.state.worker});
  const route=load<typeof import('../apps/nextjs/src/app/api/map-builder/conversation/route')>('apps/nextjs/src/app/api/map-builder/conversation/route.ts',{
    '@stakeout/core/grid':grid,'@stakeout/core/requestKey':{requestKeyValid},
    '@/app/admin/new-map-scan/workspace':{
      workspace:async()=>({owner:s.state.owner,key:'workspace'}),
      savedSite:async(_:unknown,id:string)=>id===business.id?business:null,
    },
    '@/app/admin/new-map-scan/cache':{resolveCoverage:async()=>{throw new geometry.CoverageError('expired')}},
    '@/app/admin/new-map-scan/geometry':geometry,'@/components/conversation/layout':layout,
    '@/lib/conversationScanLaunch':s.service,
    '@/lib/api':{errorResponse:(err:Error & {status?:number})=>Response.json({error:err.message},{status:err.status||500})},
  });
  const post=(data:Record<string,unknown>,key='workspace')=>route.POST(new Request(url,{method:'POST',headers:{
    'Idempotency-Key':'test-request-key','Host':'example.test','Origin':'https://example.test','Content-Type':'application/json','X-Scan-Workspace':key,
  },body:JSON.stringify({siteId:business.id,business:business.name,prompts:input.prompts,choice,skip:[],...data})}));
  return {...s,submit:post};
}
test('studio uses only reviewed workspace pins and charges exactly once for all four turns',async()=>{
  for(const pattern of Object.keys(layout.patterns)){
    const config={...choice,pattern};
    const map=layout.loopLayout(business,config,null);
    assert.equal(map.pins.length,layout.patterns[pattern].points.length);
    assert.equal(map.pins.some(pin=>pin.center),pattern!=='square');
    const coordinates=layout.reviewed(map,[]);
    const s=studio(),data={choice:config,coordinates,sessions:coordinates.length};
    assert.equal((await s.submit(data)).status,202);
    assert.equal((await s.submit(data)).status,202);
    assert.equal(s.state.balance,40-coordinates.length);
    assert.equal(s.ledger().length,1);
    const pins=s.scans()[0].pins.create as {lat:number;lng:number;insights:{conversation:{prompts:string[]}}}[];
    assert.deepEqual(pins.map(p=>[p.lat,p.lng]),coordinates);
    for(const p of pins)assert.deepEqual(p.insights.conversation.prompts,input.prompts);
  }
});
test('studio rejects invalid workspace, coordinates, price, expired masks, and overdrafts',async()=>{
 const s=studio();
 const coordinates=layout.reviewed(layout.loopLayout(business,choice,null),['0']);
 const data={coordinates,sessions:4,skip:['0']};
 assert.equal((await s.submit(data,'other')).status,409);
 assert.equal((await s.submit({...data,siteId:'other'})).status,400);
 assert.equal((await s.submit({...data,choice:{...choice,selection:{mode:'drive'}}})).status,422);
 assert.equal((await s.submit({...data,coordinates:coordinates.slice(1)})).status,409);
 assert.equal((await s.submit({...data,sessions:3})).status,409);
 assert.equal((await s.submit({...data,skip:['2']})).status,422);
 s.state.balance=3;
 assert.equal((await s.submit(data)).status,402);
 assert.equal(s.ledger().length,0);
 s.state.balance=4;
 assert.equal((await s.submit(data)).status,202);
 assert.equal(s.state.balance,0);
 assert.equal(s.scans()[0].totalPins,4);
});
test('advanced layouts clip the real snapshot lattice, skip water and cap the nearest sixteen',()=>{
 const origin={lat:28.04,lng:-81.94,label:'Lakeland'};
 const snap=geometry.sample(origin,'drive',[5,10,15].map(()=>({polys:[[[[27.9,-82.1],[28.18,-82.1],[28.18,-81.78],[27.9,-81.78]]]]})));
 const water=snap.dots.find(([x,y])=>x===6&&y===0)!;
 water[2]=-1;
 const map=layout.loopLayout(business,{...choice,miles:3,selection:{mode:'drive'}},snap);
 assert.equal(map.pins.length,16);assert.ok(map.limited>0);
 assert.ok(!map.pins.some(x=>x.key==='6_0'));assert.equal(map.water.length,1);
 assert.equal(layout.reviewed(map,[map.pins.find(p=>!p.center)!.key]).length,15);
});
