import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import * as access from '../apps/nextjs/src/lib/privateReportAccess';
import { clientScan, type PremiumScan } from '../apps/nextjs/src/lib/private-reports/premiumModel';

function load(path:string, deps:Record<string,unknown>) {
  const source=readFileSync(join(__dirname,'../apps/nextjs/src/',path),'utf8');
  const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const mod={exports:{} as any};
  new Function('require','module','exports',out.outputText)((id:string)=>{
    if(!Object.hasOwn(deps,id)) throw Error('Unexpected dependency '+id);
    return deps[id];
  },mod,mod.exports);
  return mod.exports;
}

const token='ab'.repeat(24);
const scope={ownerId:'owner',scanId:'scan'};

test('Only an active, opted-in Chrome grant that this host may show enters the studio, with or without a brand',async()=>{
  const scan={id:'scan',userId:'owner',status:'PARTIAL',targetType:'mobile_chrome',completedPins:1};
  let value='on',allowed=true,branded=false;
  const host='example.org',own='reports.example.com';
  const {chromeShare}=load('lib/chromeShare.ts',{
    'server-only':{},'./privateReportAccess':access,'./brandShare':{brandForShare:async(_t:string,h:string)=>({allowed:allowed&&(h===host||(h===own&&branded)),brand:branded?{}:null})},'./shareView':{SHARE_VIEW_SCOPE:'share-chrome-v2'},
    '@stakeout/db':{db:{
      gridScan:{findFirst:async({where}:any)=>where.shareToken===token?scan:null},
      kept:{findUnique:async({where}:any)=>{
        assert.deepEqual(where.scope_key,{scope:'share-chrome-v2',key:scan.id});
        return {value};
      }},
    }},
  });
  assert.deepEqual(await chromeShare(token,host),scope);
  for (const invalid of ['scan','',token+'0','1'.repeat(48)]) assert.equal(await chromeShare(invalid,host),null);
  assert.equal(await chromeShare(token,'other.example'),null);
  allowed=false; assert.equal(await chromeShare(token,host),null);
  allowed=true; branded=true; assert.deepEqual(await chromeShare(token,host),scope); assert.deepEqual(await chromeShare(token,own),scope);
  // Without a white label in force, the account's own domain shows nothing.
  branded=false; assert.equal(await chromeShare(token,own),null);
  value='off'; assert.equal(await chromeShare(token,host),null);
  value='on'; scan.completedPins=0; assert.equal(await chromeShare(token,host),null);
  scan.completedPins=1; scan.targetType='mobile_maps'; assert.equal(await chromeShare(token,host),null);
});

test('The client model replaces owner links and only accepts local video proofs',()=>{
  const video='/api/proof/p1?kind=video';
  const scan={share:'/scans/secret',pins:[video,'https://other.example'+video,'/api/proof/p2?kind=meta',video+'&share=other',null]
    .map(video=>({video,receipt:'/scans/secret?tab=evidence'}))} as PremiumScan;
  const client=clientScan(scan,token);
  assert.equal(client.pins[0].video,video+'&share='+token);
  assert.equal(client.pins[0].receipt,client.pins[0].video);
  assert.ok(client.pins.slice(1).every(p=>!p.video&&!p.receipt));
  assert.doesNotMatch(JSON.stringify(client),/secret|other|\/scans\//);
  assert.equal(scan.pins[0].video,video);
});

test('Signed-out studio guards HTML and chapters and never serves private assets or stale grants',async()=>{
  let enabled=false,revoke=false,live=false,reads=0;
  const route=load('app/share/[scanId]/report-v2/route.ts',{
    'node:crypto':{randomBytes:()=>Buffer.from('nonce')},
    '@stakeout/core/brandHost':{hostOf:()=> 'example.org'},
    '@/lib/privateReportAccess':access,
    '@/lib/chromeShare':{chromeShare:async(t:string)=>enabled&&t===token?scope:null,linkIsLive:async()=>live},
    '@/lib/private-reports/recordingIndex':{recordingFrame:async(s:any,asset:string)=>{
      assert.deepEqual(s,scope); reads++;
      return asset==='chapters/R1C1-1.webp'?{body:new Uint8Array([1]),type:'image/webp'}:null;
    }},
    '@/lib/private-reports/renderAdaptiveStudio':{renderAdaptiveStudio:async(s:any,n:string,t:string)=>{
      assert.deepEqual(s,scope); assert.equal(t,token); assert.ok(n); reads++;
      if(revoke)enabled=false;
      return {body:'studio'};
    }},
  });
  const get=(qs='')=>route.GET(new Request('https://example.org/share/'+token+'/report-v2'+qs),{params:Promise.resolve({scanId:token})});
  const frame='?asset=chapters/R1C1-1.webp';
  for (const q of ['',frame])assert.equal((await get(q)).status,404);
  assert.equal(reads,0);
  // Switched to the classic report: a saved 2.0 address follows the link, its files do not.
  live=true;
  const moved=await get();
  assert.equal(moved.status,307);
  assert.equal(moved.headers.get('location'),'/share/'+token);
  assert.equal((await get(frame)).status,404);
  assert.equal(reads,0);
  live=false;
  enabled=true;
  for (const q of ['?asset=report.pdf','?asset=frames/R1C1.webp','?recording=R1C1',frame+'&asset=bad'])assert.equal((await get(q)).status,404);
  assert.equal(reads,0);
  const html=await get();
  assert.equal(await html.text(),'studio');
  assert.match(html.headers.get('cache-control')!,/no-store/);
  assert.match(html.headers.get('x-robots-tag')!,/noindex/);
  assert.match(html.headers.get('content-security-policy')!,/script-src 'nonce-/);
  assert.equal(html.headers.get('referrer-policy'),'no-referrer');
  assert.equal((await get(frame)).headers.get('content-type'),'image/webp');
  assert.equal((await get('?asset=chapters/R8C8-5.webp')).status,404);
  revoke=true;
  assert.equal((await get()).status,404);
  assert.equal((await get(frame)).status,404);
});
