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

import {listingEvidence,rankedAnchor,reconcileListing} from '../apps/nextjs/src/lib/private-reports/listingContinuity';
import type {PremiumScan} from '../apps/nextjs/src/lib/private-reports/premiumModel';

test('Reordered words require unique unpaid listings and a consistent historical distance pattern',()=>{
  const targetBusiness='Example Business North City', name='North City Example Business';
  function fixture(previous:boolean){
    const rows=Array.from({length:9},(_,i)=>({rowIdx:Math.floor(i/3),colIdx:i%3,insights:{finder:[
      {ad:true,name:'Advertising business',pos:0,rating:4.7,reviews:60,miles:i},
      {ad:false,name:previous?targetBusiness:name,pos:2,rating:4.6,reviews:45,miles:i*.5},
    ]}}));
    const scan={targetBusiness,status:'COMPLETED',totalPins:9,pins:rows.map(p=>({
      key:'R'+(p.rowIdx+1)+'C'+(p.colIdx+1),local:previous?2:null,kind:previous?'ranked':'outside',
      competitors:['Unrelated',previous?targetBusiness:name]}))} as PremiumScan;
    return {rows,scan};
  }
  const prev=fixture(true);
  const anchor=rankedAnchor(prev.scan,listingEvidence(targetBusiness,prev.rows));
  const {rows,scan}=fixture(false);
  const apply=()=>reconcileListing(scan,listingEvidence(targetBusiness,rows),anchor);
  const result=apply();
  assert.equal(result?.info.matched,9);
  assert.equal(result?.pins[0].local,2);
  assert.equal(result?.pins[0].above,1);
  assert.equal(result?.pins[0].competitors[1],targetBusiness);
  assert.equal(scan.pins[0].local,null);
  assert.equal(reconcileListing(scan,listingEvidence(targetBusiness,rows),null),null);
  assert.equal(rankedAnchor(scan,listingEvidence(targetBusiness,rows)),null);
  const first=rows[0].insights.finder[1];
  first.miles=7;
  assert.equal(apply(),null);
  first.miles=0;
  first.reviews++;
  assert.equal(apply(),null);
  first.reviews--;
  rows[0].insights.finder.push({...first,pos:3});
  assert.equal(apply(),null);
  rows[0].insights.finder.pop();
  for(const r of rows)r.insights.finder[1].ad=true;
  assert.equal(apply(),null);
});
