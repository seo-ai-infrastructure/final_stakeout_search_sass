import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import ts from 'typescript';
import {footageFor,planReels,project} from '../apps/nextjs/private-studio/reelStory.mjs';
import {mp4} from '../apps/nextjs/private-studio/reelExport.mjs';
import {listScore} from '../apps/nextjs/private-studio/reelMedia.mjs';
import * as manifests from '../packages/core/chromeRecording';

function scan(day:number,values:number[]){
 return {keyword:'night watch',targetBusiness:'New Example',city:'Tampa',stateCode:'FL',
   targetType:'mobile_chrome',trackAiOverviews:true,status:'COMPLETED',createdAt:new Date(Date.UTC(2026,11,day)).toISOString(),
   completedPins:values.length,totalPins:values.length,failedPins:0,gridSize:values.length,
   pins:values.map((local,i)=>({key:'R1C'+(i+1),row:0,col:i,lat:26,lng:-81+i/100,x:.3+.1*i,y:.4,
     status:'COMPLETED',kind:'ranked',local,video:'/api/proof/test'+day+'-pin'+i+'?kind=video'}))};
}
const brand={name:'Agency',logo:'private-image',color:'#ce3311'};
const old={...scan(3,[4,8,2]),recordedBusiness:'Former Example'};
const now=scan(13,[1,2,2]);

test('automatic reel selection uses only completed, geographically matched searches and real wins',()=>{
 const {best}=planReels(now,[scan(5,[1,2,2]),old]);
 assert.equal(best.choices[0].mode,'market');
 const win=best.choices[0];
 assert.equal(win.wins[0].p.key,'R1C1');
 const result=project(best.c,win,win.wins[0],{},brand);
 assert.deepEqual(result.display,['33.3%','100%']);
 assert.equal(result.wins,2);
 for(const other of [{...old,keyword:'other'},{...old,failedPins:1},{...old,targetBusiness:'Other'},
   {...old,pins:old.pins.map(p=>({...p,lng:p.lng+1}))},scan(14,[6,7,8])]){
    assert.equal(planReels(now,[other]).list.length,0);
 }
 assert.equal(planReels(now,[scan(5,[1,2,2])]).best.choices.length,0);
});
test('each privacy combination applies to every output model and disables identifying images and raw clips',()=>{
 const {best}=planReels(now,[old]);
 for(const mode of best.choices)for(const hideName of [true,false])for(const hideKeyword of [true,false]){
   const options={hideName,hideKeyword},hero=mode.wins[0];
   const model=project(best.c,mode,hero,options,brand);
   const serialized=JSON.stringify(model);
   assert.equal(serialized.includes('New Example'),!hideName);
   assert.equal(serialized.includes('night watch'),!hideKeyword);
   assert.equal(model.caption.includes('New Example'),!hideName);
   assert.equal(model.caption.includes('night watch'),!hideKeyword);
   assert.doesNotMatch(serialized,/Former Example|api\/proof|share=|recordedBusiness/);
   assert.equal(!!model.logo,!hideName&&!hideKeyword);
   assert.equal(!!footageFor(hero,false,options),!hideName&&!hideKeyword);
   assert.equal(footageFor(hero,true,options),null);
   assert.equal(footageFor({...hero,p:{video:hero.p.video+'&share=secret'}},false,{}),null);
 }
});
test('overlapping labels and old aliases cannot reintroduce a hidden field',()=>{
 const {best}=planReels(now,[old]),mode=best.choices[0];
 const c={...best.c,now:{...best.c.now,keyword:'Former Example near me'}};
 const m=project(c,mode,mode.wins[0],{hideName:true},{...brand,name:'NEW EXAMPLE'});
 assert.doesNotMatch(JSON.stringify(m),/example/i);
});
test('one-box and readable AI gains are separate from numeric gains, including on a mixed grid',()=>{
 const one={...old,pins:old.pins.map(p=>({...p,kind:'other_onebox',shown:true,ai:false}))};
 const two={...now,pins:now.pins.map(p=>({...p,kind:'own_onebox',shown:true,ai:true}))};
 const {best}=planReels(two,[one]);
 assert.deepEqual(best.choices.map((x:any)=>x.mode),['box','ai']);
 const flagged={...two,pins:two.pins.map(p=>({...p,review:{time:1}}))};
 assert.equal(planReels(flagged,[one]).best.choices.length,0);
 const absent={...two,pins:two.pins.map(p=>({...p,shown:false}))};
 assert.deepEqual(planReels(absent,[one]).best.choices.map((x:any)=>x.mode),['box']);
 const mixed={...now,pins:[two.pins[0],...now.pins.slice(1)]};
 const rank=planReels(mixed,[old]).best.choices.find((x:any)=>x.mode==='rank');
 assert.equal(rank.matched.length,2);
});
test('AVC muxer produces one fast-start track, requires all 540 frames and never includes a recording reference',async()=>{
 const samples=Array.from({length:540},(_,i)=>({key:i%60===0,data:Uint8Array.of(0,1)}));
 const cfg=Uint8Array.of(1,66,0,40);
 assert.throws(()=>mp4(cfg,samples.slice(1)));
 const blob=mp4(cfg,samples),buf=Buffer.from(await blob.arrayBuffer());
 assert.equal(blob.type,'video/mp4');
 assert.equal(buf.indexOf('ftyp'),4);
 assert.ok(buf.indexOf('moov')<buf.indexOf('mdat'));
 assert.equal(buf.readUInt32BE(buf.indexOf('stco')+12),buf.indexOf('mdat')+4);
 assert.equal(buf.indexOf('soun'),-1);
 assert.equal(buf.indexOf('api/proof'),-1);
});
test('unindexed local footage needs three evenly spaced review rows to auto-select a list',()=>{
 const sample=(rows:number[])=>{
  const data=new Uint8Array(270*480*4).fill(255);
  for(const y of rows)for(let x=10;x<22;x++)data.set(x<16?[0,0,0,255]:[240,175,15,255],(y*270+x)*4);
  return listScore({width:270,height:480,data});
 };
 assert.equal(sample([65,350]),0);assert.equal(sample([68,276,329]),0);
 assert.ok(sample([80,188,296])>0);
});

function proofRoute(){
 const code=readFileSync(join(__dirname,'../apps/nextjs/src/app/api/proof/[pinId]/reel/route.ts'),'utf8');
 const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 let viewer:any={id:'owner'},key='scans/scan/pin_0_1/attempt1/video.mp4';
 const reads:any[]=[],objects:any[]=[];
 const deps:Record<string,unknown>={
   '@/lib/auth':{getAuthenticatedUser:async()=>viewer,readScope:(v:any)=>({userId:v.id})},
   '@stakeout/db':{db:{gridPin:{findFirst:async(q:any)=>{
     reads.push(q.where);
     if(q.where.id!=='ok')return null;
     return {scanId:'scan',rowIdx:0,colIdx:1,videoUrl:key,recording:{phase:'ready',version:1,source:'stale'}};
   }}}},
   '@aws-sdk/client-s3':{GetObjectCommand:class{constructor(args:any){objects.push(args)}}},
   '@stakeout/core/r2':{bucket:'bucket',r2:()=>({send:async()=>({ContentRange:'bytes 0-1/4',ContentLength:2,
      Body:{transformToWebStream:()=>new Blob(['ok']).stream()}})})},
   '@stakeout/core/chromeRecording':manifests,'@/lib/api':{errorResponse:(e:any)=>{throw e}}
 };
 const mod={exports:{} as any};
 new Function('require','module','exports',js)((id:string)=>deps[id],mod,mod.exports);
 return {reads,objects,logout:()=>{viewer=null},change:()=>{key='scans/different/pin_0_1/video.mp4'},
   request:(query='',pinId='ok',range='bytes=0-1')=>mod.exports.GET(new Request('https://localhost/test'+query,{headers:{range}}),{params:Promise.resolve({pinId})})};
}
test('clip seeks remain signed-in, scoped, private and bound to the stored scan and pin',async()=>{
 const r=proofRoute();
 assert.equal((await r.request('?share=token')).status,404);
 assert.equal((await r.request('','other')).status,404);
 assert.equal((await r.request('','ok','bytes=1-2,4-6')).status,416);
 assert.deepEqual(await (await r.request('?marks=1')).json(),[]);
 assert.equal(r.objects.length,0);
 const result=await r.request();
 assert.equal(result.status,206);assert.equal(await result.text(),'ok');
 assert.equal(result.headers.get('cache-control'),'private, no-store');
 assert.equal(result.headers.get('content-range'),'bytes 0-1/4');
 assert.deepEqual(r.reads.at(-1).scan,{userId:'owner',targetType:'mobile_chrome',status:'COMPLETED'});
 assert.equal(r.objects[0].Range,'bytes=0-1');
 r.change();assert.equal((await r.request()).status,404);
 r.logout();assert.equal((await r.request()).status,404);
 assert.equal(r.objects.length,1);
});
