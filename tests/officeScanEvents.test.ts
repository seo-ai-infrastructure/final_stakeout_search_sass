import test from 'node:test';
import assert from 'node:assert/strict';
import type { GridScan, Prisma } from '@stakeout/db';
import { buildOfficeScanEventProjection, recordOfficeScanFinalized } from '../packages/core/officeScanEvents';
import { validateOfficeSnapshot, type OfficePinInput, type OfficeScanInput } from '../packages/core/officeAnalysis';

const finalScan = {id:'scan-event',userId:'owner',campaignId:'campaign-exact',keyword:'plumber near me',targetBusiness:'Example Plumbing',targetType:'mobile_chrome',status:'COMPLETED',totalPins:1,completedPins:1,failedPins:0,gridSize:1,spacingKm:1.6,centerLat:28,centerLng:-82,city:'Lakeland',stateCode:'FL',createdAt:new Date('2026-12-06T12:00:00Z'),completedAt:new Date('2026-12-07T12:00:00Z')} satisfies Omit<OfficeScanInput,'pins'>&{campaignId:string;completedPins:number;failedPins:number};
const pin:OfficePinInput={id:'pin-event',scanId:finalScan.id,rowIdx:0,colIdx:0,lat:28,lng:-82,status:'COMPLETED',rankFound:2,hasAiOverview:true,aiOverviewText:'Captured answer.',insights:{ai:{presence:{status:'parsed',named:true,featured:null,listingCitedAsSource:false,websiteCited:false,citedSites:[]}}}};
const frozenAt='2026-12-07T12:00:01Z';

test('finalization freezes a valid receipt snapshot; terminal time is never a verified capture time',()=>{
  const result=buildOfficeScanEventProjection(finalScan,[pin],frozenAt);
  assert.equal(result.eligibility,'READY');assert.ok(result.snapshotJson);assert.equal(validateOfficeSnapshot(result.snapshotJson!),true);
  assert.equal(result.snapshotHash,result.snapshotJson!.hash);
  assert.equal(result.sourceCompletedAt.toISOString(),'2026-12-07T12:00:00.000Z');
  assert.equal(result.snapshotJson!.pins[0].capturedAt,null);assert.equal(result.snapshotJson!.pins[0].captureTimeSource,null);
  assert.equal(result.snapshotJson!.pins[0].rank,2);
});
test('duplicate finalization has the same identity but rerun completion gets a distinct generation',()=>{
  const a=buildOfficeScanEventProjection(finalScan,[pin],frozenAt),duplicate=buildOfficeScanEventProjection(finalScan,[pin],'2026-12-07T12:02:00Z');
  assert.equal(a.resultIdentity,duplicate.resultIdentity);
  const rerun=buildOfficeScanEventProjection({...finalScan,completedAt:new Date('2026-12-07T12:05:00Z')},[pin],'2026-12-07T12:05:01Z');
  assert.notEqual(rerun.resultIdentity,a.resultIdentity);
  const changed=buildOfficeScanEventProjection(finalScan,[{...pin,rankFound:5}],frozenAt);assert.notEqual(changed.resultIdentity,a.resultIdentity);
});
test('all-failed and unsupported results remain explicit gaps, never successful visibility evidence',()=>{
  const failed=buildOfficeScanEventProjection({...finalScan,status:'FAILED',completedPins:0,failedPins:1},[],frozenAt);
  assert.equal(failed.resultStatus,'FAILED');assert.equal(failed.eligibility,'FAILED');assert.equal(failed.snapshotJson,null);
  const tooMany=buildOfficeScanEventProjection({...finalScan,totalPins:226,completedPins:226},[],frozenAt);
  assert.equal(tooMany.resultStatus,'COMPLETED');assert.equal(tooMany.eligibility,'UNSUPPORTED');assert.match(tooMany.reason!,/225/);
  const invalid=buildOfficeScanEventProjection(finalScan,[{...pin,lat:999}],frozenAt);
  assert.equal(invalid.eligibility,'UNSUPPORTED');assert.equal(invalid.snapshotJson,null);
});
test('oversized evidence is recorded as unsupported without throwing through paid scan settlement',()=>{
  const pins=Array.from({length:225},(_,i):OfficePinInput=>({...pin,id:`pin-${i}`,rowIdx:Math.floor(i/15),colIdx:i%15,
    aiOverviewText:'x'.repeat(1800),topCompetitors:Array.from({length:10},(_,j)=>String(j)+'t'.repeat(238)),
    videoUrl:`scans/${finalScan.id}/`+'v'.repeat(1990),dumpsTarUrl:`scans/${finalScan.id}/`+'r'.repeat(1990),metaJsonUrl:`scans/${finalScan.id}/`+'m'.repeat(1990),
    insights:{ai:{presence:{status:'parsed',named:true,featured:null,listingCitedAsSource:false,websiteCited:false,citedSites:Array.from({length:10},(_,j)=>String(j)+'c'.repeat(238))}}}}));
  const result=buildOfficeScanEventProjection({...finalScan,totalPins:225,completedPins:225,gridSize:15},pins,frozenAt);
  assert.equal(result.eligibility,'UNSUPPORTED');assert.equal(result.snapshotJson,null);assert.match(result.reason!,/size limit/);
});
test('the rollout gate leaves settlement untouched before migration activation',async()=>{
  const prior=process.env.OFFICE_AUTOMATION_ENABLED;delete process.env.OFFICE_AUTOMATION_ENABLED;
  try{const tx=new Proxy({},{get(){throw new Error('No database operation should occur');}})as Prisma.TransactionClient;
    assert.equal(await recordOfficeScanFinalized(tx,finalScan as GridScan),null);
  }finally{if(prior===undefined)delete process.env.OFFICE_AUTOMATION_ENABLED;else process.env.OFFICE_AUTOMATION_ENABLED=prior;}
});
test('enabled hook reuses its enclosing transaction and writes internal event/dispatch scope only',async()=>{
  const prior=process.env.OFFICE_AUTOMATION_ENABLED;process.env.OFFICE_AUTOMATION_ENABLED='true';const queries:{sql:string;values:unknown[]}[]=[];
  const tx={
    $queryRaw:async(strings:TemplateStringsArray,...values:unknown[])=>{const sql=strings.join('?');queries.push({sql,values});
      if(sql.includes('FROM "GridScan"'))return[{id:finalScan.id}];
      if(sql.includes('FROM "GridPin"'))return[pin];
      if(sql.includes('INSERT INTO "OfficeScanEvent"'))return[{id:'event-new'}];
      if(sql.includes('FROM "OfficeAssignment"'))return[{id:'rule',version:2}];
      throw new Error('Unexpected SQL');},
    $executeRaw:async(strings:TemplateStringsArray,...values:unknown[])=>{queries.push({sql:strings.join('?'),values});return 1;},
  }as unknown as Prisma.TransactionClient;
  try{
    assert.equal(await recordOfficeScanFinalized(tx,finalScan as GridScan),'event-new');
    const ruleQuery=queries.find(q=>q.sql.includes('FROM "OfficeAssignment"'))!;
    assert.deepEqual(ruleQuery.values.slice(0,2),[finalScan.userId,finalScan.campaignId]);
    assert.match(ruleQuery.sql,/"activatedAt"<=/);
    const dispatch=queries.find(q=>q.sql.includes('INSERT INTO "OfficeAutoDispatch"'))!;
    assert.deepEqual(dispatch.values.slice(1),['rule',finalScan.userId,'event-new',2]);
    assert.ok(queries.every(q=>!q.sql.includes('CreditLedger')&&!q.sql.includes('OfficeWorkOrder')&&!q.sql.includes('UPDATE "GridScan"')));
  }finally{if(prior===undefined)delete process.env.OFFICE_AUTOMATION_ENABLED;else process.env.OFFICE_AUTOMATION_ENABLED=prior;}
});
