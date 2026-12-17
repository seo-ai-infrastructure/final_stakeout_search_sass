import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import { CONVERSATION_SURFACE, SAFE_ID } from '../packages/core/conversationCapture';
import { reportOpen } from '../apps/nextjs/src/lib/conversationReport';

function withDependencies<T>(path: string, dependencies: Record<string, unknown>): T {
  const source = readFileSync('apps/nextjs/src/' + path, 'utf8');
  const script = ts.transpileModule(source, {compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const result = {};
  new Function('require','exports',script)((name:string) => {
    assert.ok(Object.hasOwn(dependencies, name), 'Unexpected dependency ' + name);
    return dependencies[name];
  }, result);
  return result as T;
}

function setup() {
  const flags = { agent:false,blocked:false, signedIn: true, workspaceId: 'workspace-a', status: 'RUNNING', completed: 0, failures: 0, reopened: false };
  const calls = {workspace: 0, progress: 0, manifests: 0, evidence: 0};
  const access = withDependencies<typeof import('../apps/nextjs/src/lib/labConversationAccess')>('lib/labConversationAccess.ts', {
    'server-only':{}, '@stakeout/core/grid':{InputError},
    './acting':{isAgent:()=>flags.agent},
    './auth':{getAuthenticatedUser:async () => {
      if(!flags.signedIn)throw new Error('UNAUTHORIZED');
      calls.workspace++; return {id:flags.workspaceId,role:flags.blocked?'BLOCKED':'CUSTOMER'};
    }},
  });
  const report = withDependencies<typeof import('../apps/nextjs/src/lib/labConversationReport')>('lib/labConversationReport.ts', {
    'server-only':{}, '@stakeout/core/grid':{InputError}, '@stakeout/core/conversationCapture':{CONVERSATION_SURFACE,SAFE_ID},
    './labConversationAccess':access, './conversationReport':{reportOpen},
    '@stakeout/db':{db:{gridScan:{findFirst:async (args:{where:{id:string;userId:string;targetType:string;totalPins:{lte:number}}; select:Record<string,boolean>}) => {
      calls.progress++;
      assert.equal(args.where.targetType,CONVERSATION_SURFACE); assert.equal(args.where.totalPins.lte,16);
      assert.deepEqual(Object.keys(args.select).sort(),['completedPins','failedPins','keyword','status','targetBusiness','totalPins']);
      return args.where.userId==='workspace-a' && args.where.id==='scan-a'
        ? {targetBusiness:'Example',keyword:'service',status:flags.status,totalPins:16,completedPins:flags.completed,failedPins:0}
        : null;
    }}}},
    './conversationScanAccess':{loadWorkspaceConversationScan:async (scanId:string,owner:string) => {
      assert.equal(scanId,'scan-a'); assert.equal(owner,'workspace-a'); calls.manifests++;
      return { id:scanId, userId:owner, status:flags.reopened?'RUNNING':flags.status, device:'private-device', receipt:'private-object.mp4' };
    }},
    './conversationEvidence':{readConversationObservations:async () => {calls.evidence++; return {readFailureCount:flags.failures,privateKey:'private-key'};}},
    './conversationShareSnapshot':{buildConversationShareSnapshot:() => ({version:1,points:[{id:'point-1'}]})},
  });
  return { flags, calls, ...report };
}

test('Conversation reports reject agents, blocked and unsigned users before data access', async () => {
  const app=setup();
  app.flags.agent=true;
  await assert.rejects(app.labConversationStatus('scan-a'),{status:403});
  await assert.rejects(app.labConversationReport('scan-a'),{status:403});
  app.flags.agent=false;app.flags.blocked=true;
  await assert.rejects(app.labConversationReport('scan-a'),{status:403});
  app.flags.signedIn=false;
  await assert.rejects(app.labConversationReport('scan-a'),{message:'UNAUTHORIZED'});
  assert.deepEqual(app.calls,{workspace:1,progress:0,manifests:0,evidence:0});
});

test('member scan reads reject other workspaces and invalid identifiers', async () => {
  const app=setup();
  await assert.rejects(app.labConversationReport('../bad'),{status:404});
  assert.equal(app.calls.progress,0);
  app.flags.workspaceId='workspace-b';
  await assert.rejects(app.labConversationStatus('scan-a'),{status:404});
  await assert.rejects(app.labConversationReport('scan-a'),{status:404});
  assert.equal(app.calls.manifests,0); assert.equal(app.calls.evidence,0);
});

test('progress polling and unfinished scans do not load phone evidence', async () => {
  const app=setup();
  app.flags.completed=1;
  const view=await app.labConversationReport('scan-a');
  assert.equal(view.progress.completedPins,1); assert.equal(view.snapshot,null);
  app.flags.status='COMPLETED';
  await app.labConversationStatus('scan-a');
  assert.equal(app.calls.manifests,0); assert.equal(app.calls.evidence,0);
  app.flags.reopened=true;
  assert.equal((await app.labConversationReport('scan-a')).progress.status,'RUNNING');
  assert.equal(app.calls.evidence,0);
});

test('completed and partial reports expose only the sanitized projection and progress', async () => {
  const app=setup();
  for(const status of ['COMPLETED','PARTIAL']) {
    app.flags.status=status; app.flags.completed=7; app.flags.failures=1;
    const view=await app.labConversationReport('scan-a');
    assert.deepEqual(view.snapshot,{version:1,points:[{id:'point-1'}]});
    assert.equal(view.readFailures,1); assert.doesNotMatch(JSON.stringify(view),/private-|\.mp4/);
  }
  app.flags.status='FAILED'; app.flags.completed=0;
  assert.equal((await app.labConversationReport('scan-a')).snapshot,null);
  assert.equal(app.calls.evidence,2);
});
