import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import { sameOfficeOrigin } from '../packages/core/platformIdentity';
import { CONVERSATION_SURFACE, FINAL_XML_VERSION, SAFE_ID } from '../packages/core/conversationCapture';
import { usesFinalXml } from '../apps/nextjs/src/lib/conversationCurrentObservation';

const root = 'apps/nextjs/src/';
const url = 'https://stakeout.test/api/admin/conversations/scan-1/share';
const context = { params: Promise.resolve({scanId:'scan-1'}) };

function moduleWith<T>(file: string, modules: Record<string, unknown>): T {
  const source = readFileSync(root + file, 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const result = {};
  new Function('require', 'exports', code)((id: string) => {
    assert.ok(Object.hasOwn(modules, id), 'Unexpected dependency ' + id);
    return modules[id];
  }, result);
  return result as T;
}

function setup() {
  const flags = {changedDuringRead:false, scanStatus:'COMPLETED', version:FINAL_XML_VERSION as string, readFailures:0, role:'ADMIN', user:'owner', signedIn:true, rank:2};
  const snapshots = new Map<string, {token: string; data: string}>();
  const sql: string[] = [];
  let evidenceReads = 0;
  const db = {
    gridScan: { findFirst: async ({where}: {where: {id:string; userId:string; targetType:string}}) => {
      assert.equal(where.targetType, CONVERSATION_SURFACE);
      if (where.id !== 'scan-1' || where.userId !== 'owner') return null;
      return {id:where.id, userId:where.userId, status:flags.scanStatus, createdAt:new Date(0),
        pins:[{id:'p-1',status:'COMPLETED',insights:{conversation:{templateVersion:flags.version}}}]};
    } },
    $queryRaw: async (template: TemplateStringsArray, ...args: string[]) => {
      const query = template.join('?'); sql.push(query);
      if (query.includes('INSERT INTO')) {
        assert.match(query, /ON CONFLICT \("scanId", "snapshotHash"\) DO UPDATE/);
        assert.match(query,/scan\."userId" = \?/);
        assert.match(query,/scan\."status" = 'COMPLETED' AND owner\."role" = 'ADMIN'/);
        const [token, hash, data, id, owner, surface] = args;
        assert.equal(owner,'owner'); assert.equal(surface,CONVERSATION_SURFACE);
        if (flags.changedDuringRead) return [];
        assert.equal(id, 'scan-1'); assert.equal(crypto.createHash('sha256').update(data).digest('hex'), hash);
        assert.doesNotMatch(data, /private-evidence|secret-video|scan-1/);
        if (!snapshots.has(hash)) snapshots.set(hash, {token, data});
        return [{token:snapshots.get(hash)!.token}];
      }
      assert.match(query, /^\s*SELECT "snapshot" FROM "ConversationReportShare" WHERE "token" = \?\s*$/);
      const stored = [...snapshots.values()].find(s=>s.token===args[0]);
      return stored ? [{snapshot:JSON.parse(stored.data)}] : [];
    },
  };
  const access = moduleWith<typeof import('../apps/nextjs/src/lib/conversationScanAccess')>('lib/conversationScanAccess.ts', {
    '@stakeout/db':{db}, '@stakeout/core/conversationCapture':{CONVERSATION_SURFACE, SAFE_ID}, '@stakeout/core/grid':{InputError},
    './auth':{getSignedInUser:async()=>{if(!flags.signedIn)throw Error('UNAUTHORIZED');return {id:flags.user, role:flags.role};}},
    './conversationReport':{conversationReportPinStatus:(s:string)=>s},
  });
  const store = moduleWith<typeof import('../apps/nextjs/src/lib/conversationShareStore')>('lib/conversationShareStore.ts', {
    'server-only':{}, 'node:crypto':crypto, '@stakeout/db':{db}, '@stakeout/core/grid':{InputError},
    '@stakeout/core/conversationCapture':{CONVERSATION_SURFACE}, './conversationScanAccess':access, './conversationCurrentObservation':{usesFinalXml},
    './conversationEvidence':{readConversationObservations:async()=>{evidenceReads++;return {internal:'private-evidence/secret-video.mp4', readFailureCount:flags.readFailures};}},
    './conversationShareSnapshot':{buildConversationShareSnapshot:()=>({version:1,points:[{rank:flags.rank}]})},
  });
  const route = moduleWith<typeof import('../apps/nextjs/src/app/api/admin/conversations/[scanId]/share/route')>('app/api/admin/conversations/[scanId]/share/route.ts', {
    '@stakeout/core/grid':{InputError}, '@stakeout/core/platformIdentity':{sameOfficeOrigin},
    '@/lib/conversationShareStore':store, '@/lib/api':{errorResponse:(e: Error&{status?:number})=>Response.json({}, {status:e.status??401})},
  });
  const post = (headers?: HeadersInit)=>route.POST(new Request(url, {method:'POST',headers}),context);
  return { flags, snapshots, sql, post, store, get evidenceReads(){return evidenceReads;} };
}

test('a share can only be published by its signed-in admin owner; cross-site requests cannot issue links', async()=>{
  const s = setup();
  s.flags.signedIn=false; assert.equal((await s.post()).status, 401);
  s.flags.signedIn=true; s.flags.role='AGENCY'; assert.equal((await s.post()).status, 403);
  s.flags.role='ADMIN'; s.flags.user='another-admin'; assert.equal((await s.post()).status, 404);
  s.flags.user='owner'; assert.equal((await s.post({ origin:'https://other.test' })).status,403);
  assert.equal((await s.post({ 'sec-fetch-site':'cross-site' })).status,403);
  assert.equal(s.evidenceReads,0); assert.equal(s.sql.length,0);
});

test('same results share one unguessable URL while changed results preserve previous snapshots',async()=>{
  const s = setup();
  const [a,b] = await Promise.all([s.post(),s.post()]);
  assert.equal(a.status,200); assert.match(a.headers.get('Cache-Control')??'',/no-store/);
  const first = await a.json(); assert.deepEqual(await b.json(),first);
  assert.deepEqual(Object.keys(first),['url']); assert.match(first.url,/^\/share\/conversation\/[a-f0-9]{64}$/);
  const firstToken = first.url.split('/').pop()!;
  s.flags.rank=4; const second=await (await s.post()).json(); const secondToken=second.url.split('/').pop()!;
  assert.notEqual(firstToken,secondToken); assert.equal(s.snapshots.size,2);
  s.flags.signedIn=false;
  assert.deepEqual(await s.store.loadSharedConversation(firstToken),{version:1,points:[{rank:2}]});
  assert.deepEqual(await s.store.loadSharedConversation(secondToken),{version:1,points:[{rank:4}]});
  assert.equal(s.evidenceReads,3);
});

test('a scan id, ordinary scan share token, and malformed tokens never reach storage; unknown links return null',async()=>{
  const s=setup();
  for(const token of ['scan-1','a'.repeat(48),'a'.repeat(63)+'\n','A'.repeat(64),'a'.repeat(65),'']) {
    assert.equal(await s.store.loadSharedConversation(token),null);
  }
  assert.equal(s.sql.length,0);
  assert.equal(await s.store.loadSharedConversation('a'.repeat(64)),null);
  assert.equal(s.sql.length,1); assert.equal(s.evidenceReads,0);
});

test('sharing waits for completion and successful observation reads; legacy captures remain private',async()=>{
  const s=setup();
  s.flags.scanStatus='RUNNING'; assert.equal((await s.post()).status,409);
  s.flags.scanStatus='COMPLETED'; s.flags.version='legacy'; assert.equal((await s.post()).status,409);
  assert.equal(s.evidenceReads,0);
  s.flags.version=FINAL_XML_VERSION; s.flags.readFailures=1; assert.equal((await s.post()).status,503);
  assert.equal(s.evidenceReads,1); assert.equal(s.sql.length,0);
});

test('a scan that no longer qualifies at insertion time cannot receive a share URL', async()=>{
  const s=setup(); s.flags.changedDuringRead=true;
  assert.equal((await s.post()).status,409); assert.equal(s.snapshots.size,0);
});
