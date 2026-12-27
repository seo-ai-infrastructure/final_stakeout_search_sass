import { asScanned } from '../packages/core/clientNames';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import * as access from '../apps/nextjs/src/lib/privateReportAccess';
import {historyIdentity} from '../apps/nextjs/src/lib/private-reports/premiumModel';
import * as manifests from '../packages/core/chromeRecording';

const production = {VERCEL_ENV:'production'};
const owner = {id:'account'};
test('Only eligible authenticated workspaces can opt in. The private workspace stays private',()=>{
  const enabled=access.customerStudioEnabled;
  assert.equal(enabled(owner,false,production),true);
  assert.equal(enabled(owner,false,{VERCEL_ENV:'preview'}),false);
  assert.equal(enabled(owner,false,{...production,REPORTING_V2_ENABLED:'false'}),false);
  assert.equal(enabled(owner,false,{...production,REPORTING_V2_OWNER_IDS:'another'}),false);
  assert.equal(enabled(owner,true,production),false);
  assert.equal(enabled({...owner,role:'BLOCKED'},false,production),false);
  assert.equal(enabled({...owner,teamOf:'paused'},false,production),false);
  assert.equal(access.isPrivateReportViewer({ownerId:'different'},'scan',owner,false),false);
  for(const [targetType,status,completedPins,yes] of [
    ['mobile_chrome','COMPLETED',1,true],['mobile_chrome','PARTIAL',1,true],
    ['mobile_chrome','PARTIAL',0,false],['mobile_chrome','RUNNING',2,false],
    ['mobile_apple','COMPLETED',9,false],['mobile_conversation','COMPLETED',1,false],
  ] as const) assert.equal(access.studioScanEligible({targetType,status,completedPins}),yes);
});

test('A missing business ID can only bridge a single known company on a scoped website and campaign',()=>{
  assert.deepEqual(historyIdentity(null,['a'],'campaign','website'),{OR:[{targetKgmid:null},{targetKgmid:'a'}]});
  assert.deepEqual(historyIdentity(null,['a','b'],'campaign','website'),{targetKgmid:null});
  assert.deepEqual(historyIdentity('b',['a'],'campaign','website'),{targetKgmid:'b'});
  assert.deepEqual(historyIdentity(null,['a'],null,'website'),{targetKgmid:null});
  assert.deepEqual(historyIdentity(null,['a'],'campaign',null),{targetKgmid:null});
});

function load(path:string,deps:Record<string,unknown>){
  const source=readFileSync(join(__dirname,'../apps/nextjs/src/',path),'utf8');
  const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const mod={exports:{} as any};
  new Function('require','module','exports',out)((id:string)=>{
    if(!Object.hasOwn(deps,id))throw Error('Unexpected dependency '+id);
    return deps[id];
  },mod,mod.exports);
  return mod.exports;
}

test('The studio gates HTML, video and stills by the active workspace and completed Chrome pins',async()=>{
  for(const who of ['owner','active-team','signed-out','agent','other-admin','paused','blocked']){
    let reads=0;
    const signed=who==='active-team'?{id:'member',teamOf:owner.id}:owner;
    const route=load('app/(dashboard)/scans/[scanId]/report-v2/studio/route.ts',{
      '@/lib/acting':{isAgent:()=>who==='agent'},
      '@/lib/auth':{getSignedInUser:async()=>signed,getAuthenticatedUser:async()=>{
        if(who==='signed-out')throw Error('UNAUTHORIZED');
        if(who==='other-admin')return {id:'another',role:'ADMIN'};
        if(who==='paused')return {id:'member',teamOf:owner.id};
        if(who==='blocked')return {...owner,role:'BLOCKED'};
        return owner;
      }},
      '@/lib/privateReportAccess':{...access,privateReportConfiguration:()=>null,
        customerStudioEnabled:(v:typeof owner,a:boolean)=>access.customerStudioEnabled(v,a,production)},
      '@stakeout/db':{db:{gridScan:{findFirst:async({where}:any)=>{
        assert.deepEqual(where,{id:'scan',userId:who==='other-admin'?'another':owner.id,targetType:'mobile_chrome',
          status:{in:['COMPLETED','PARTIAL']},completedPins:{gt:0}});
        return where.userId===owner.id?{id:'scan'}:null;
      }}}},
      '@/lib/private-reports/premiumBundle':{},
      '@/lib/private-reports/renderAdaptiveStudio':{
        renderAdaptiveStudio:async()=>{reads++;return {body:'studio',type:'text/html'}},
        recordingLocation:async()=>{reads++;return 'https://example.org/'}
      },
      '@/lib/private-reports/recordingIndex':{recordingFrame:async()=>{reads++;return {body:'still',type:'image/webp'}}}
    });
    const allowed=['owner','active-team'].includes(who);
    for(const qs of ['','?asset=chapters/R1C1-1.webp','?recording=R1C1']){
      const r=await route.GET(new Request('https://example.org/'+qs),{params:Promise.resolve({scanId:'scan'})});
      assert.equal(r.status,who==='signed-out'?307:allowed?(qs.startsWith('?recording')?307:200):404,who);
      assert.match(r.headers.get('cache-control'),/no-store/);
      if(who==='signed-out')assert.match(r.headers.get('location'),/^\/login\?next=.*studio$/);
    }
    assert.equal(reads,allowed?3:0);
  }
});

test('A recording replacement or stale marker cannot fetch a frame from a previous attempt',async()=>{
  const source='scans/scan/pin_0_1/attempt1/video.mp4';
  const mark={time:1.125,type:'local',label:'Local results',opening:true};
  const recording={version:1,phase:'ready',source,manifest:{duration:3,times:[1125000],chapters:[mark],journey:{automatic:true}}};
  const row={recording,videoUrl:source,hasAiOverview:false};
  let reads=0;
  const mod=load('lib/private-reports/recordingIndex.ts',{
    'server-only':{},'@stakeout/core/chromeRecording':manifests,
    '@stakeout/db':{db:{gridPin:{findFirst:async({where}:any)=>{
      assert.deepEqual(where,{status:'COMPLETED',rowIdx:0,colIdx:1,scan:{id:'scan',userId:'account',targetType:'mobile_chrome'}});
      return row;
    }}}},
    '@aws-sdk/client-s3':{GetObjectCommand:class {constructor({Key}:any){assert.equal(Key,'scans/scan/pin_0_1/attempt1/journey-v1/1125000.webp')}}},
    '@stakeout/core/r2':{bucket:'sample',r2:()=>({send:async()=>{reads++;return {ContentLength:1,ContentType:'image/webp',Body:{transformToByteArray:async()=>[1]}}}})}
  });
  const frame=(path:string)=>mod.recordingFrame({scanId:'scan',ownerId:'account'},path);
  assert.equal(await frame('chapters/../other.webp'),null);
  assert.equal(await frame('chapters/R1C2-1.webp'),null);
  assert.equal((await frame('chapters/R1C2-1.125.webp')).type,'image/webp');
  row.videoUrl=source.replace('attempt1','attempt2');
  assert.equal(await frame('chapters/R1C2-1.125.webp'),null);
  assert.equal(reads,1);
});


import {approvedChange,historicalName} from '../apps/nextjs/src/lib/private-reports/listingContinuity';
import type {PremiumScan} from '../apps/nextjs/src/lib/private-reports/premiumModel';
test('Name changes bind a single approved prior campaign and retain the original label and rank',()=>{
  const name='North City Service',former='Service North City',priorCampaign='a'.repeat(64),current='b'.repeat(64);
  const json=JSON.stringify({name,former,priorCampaign});
  const matching=approvedChange(json,name,current);
  const past={targetBusiness:former,pins:[{local:3,competitors:[former,'Rival']}]} as PremiumScan;
  assert.equal(approvedChange(undefined,name,current),null);
  assert.equal(approvedChange(json,'Other',current),null);
  assert.equal(approvedChange(json,name,priorCampaign),null);
  assert.equal(approvedChange('{x',name,current),null);
  assert.equal(historicalName(past,'other',matching).targetBusiness,former);
  assert.equal(historicalName(past,priorCampaign,null).targetBusiness,former);
  const result=historicalName(past,priorCampaign,matching);
  assert.equal(result.recordedBusiness,former);
  assert.equal(result.targetBusiness,name);
  assert.deepEqual(result.pins[0],{local:3,competitors:[name,'Rival']});
  assert.equal(past.pins[0].competitors[0],former);
});

import * as continuity from '../apps/nextjs/src/lib/private-reports/listingContinuity';
test('Business history links verified older grids only, and unlink leaves the scans alone',async()=>{
  const target='a'.repeat(64),prior='b'.repeat(64);
  const pins=[{rowIdx:0,colIdx:0,lat:27,lng:-82,status:'COMPLETED'}];
  const current={id:'current',campaignId:target,targetBusiness:'New name',pins,totalPins:1,
    targetKgmid:'one',targetPlaceId:'place',network:'mobile',keyword:'test',createdAt:new Date('2026-01-02')};
  const old={...current,id:'previous',campaignId:prior,targetBusiness:'Old name',createdAt:new Date('2026-01-01')};
  let record:any=null,agent=false,user:any={id:'account'};
  const db={gridScan:{
    findFirst:async({where}:any)=>where.userId==='account'&&where.id==='current'?current:null,
    findMany:async({where}:any)=>{
      assert.equal(where.userId,'account');assert.equal(where.targetPlaceId,'place');
      assert.equal(where.keyword,'test');assert.equal(where.targetKgmid,'one');
      assert.equal(where.network,'mobile');assert.equal(where.createdAt.lt,current.createdAt);
      if(where.id==='moved')return [{...old,pins:[{...pins[0],lat:27.000001}]}];
      return !where.id||where.id===old.id?[old]:[];
    }
  },kept:{
    findUnique:async({where}:any)=>where.scope_key.key===record?.key?record:null,
    createMany:async({data}:any)=>{assert.ok(!record);record=data[0];return {count:1}},
    deleteMany:async({where}:any)=>{assert.deepEqual(where,record);record=null;return {count:1}}
  }};
  const route=load('app/api/scans/[scanId]/business-history/route.ts',{
    '@stakeout/db':{db},'@/lib/auth':{getSignedInUser:async()=>user},'@/lib/acting':{isAgent:()=>agent},
    '@/lib/privateReportAccess':{...access,customerStudioEnabled:()=>true},'@stakeout/core/clients':{accountNames:async()=>asScanned},
    '@/lib/private-reports/listingContinuity':continuity
  });
  const origin='https://fixture.test';
  const invoke=(body?:object,from=origin)=>{
    const method=body?'POST':'GET';
    return route[method](new Request(origin+'/api/scans/current/business-history',{
      method,headers:{'Content-Type':'application/json',Origin:from},body:JSON.stringify(body)
    }),{params:Promise.resolve({scanId:'current'})});
  };
  const attach={previousId:'previous'};
  for(user of [null,{id:'other'},{id:'account',teamOf:'parent'},{id:'account',role:'BLOCKED'}])
    assert.equal((await invoke(attach)).status,404);
  user=owner;agent=true;assert.equal((await invoke(attach)).status,404);agent=false;
  assert.equal((await invoke(attach,'https://foreign.test')).status,404);
  for(const previousId of ['moved','foreign','unknown'])assert.equal((await invoke({previousId})).status,404);
  assert.equal(record,null);
  const options=await (await invoke()).json();
  assert.equal(options.options[0].name,'Old name');
  assert.equal((await invoke(attach)).status,200);
  assert.equal(record.scope,'chrome-name-history:account');assert.equal(record.key,target);
  assert.deepEqual(JSON.parse(record.value),{name:'New name',former:'Old name',priorCampaign:prior});
  assert.equal((await invoke(attach)).status,409);
  assert.equal((await invoke({previousId:null,former:'wrong'})).status,409);
  assert.equal((await invoke({previousId:null,former:'Old name'})).status,200);
  assert.equal(record,null);assert.equal(old.targetBusiness,'Old name');
});
test('Successive approved renames keep historical labels and stop at a cycle',async()=>{
  const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
  const links:any={[a]:{name:'Now',former:'Middle',priorCampaign:b},[b]:{name:'Middle',former:'First',priorCampaign:c},[c]:{name:'First',former:'Now',priorCampaign:a}};
  const chain=await continuity.nameChain({campaignId:a,targetBusiness:'Now'},async id=>JSON.stringify(links[id]));
  assert.deepEqual(chain.map(v=>v.former),['Middle','First']);
});
