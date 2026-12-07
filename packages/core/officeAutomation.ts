/** Opt-in, future-only verified briefs. No phone scans, model requests or external mutations. */
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@stakeout/db';
import { bindPlatformScan } from './platformClients';
import { validateOfficeSnapshot, type OfficeScanSnapshot } from './officeAnalysis';
import { createOfficeWorkOrder, officeAccountAllowed, OfficeRuntimeError } from './officeRuntime';

const database = async () => (await import('@stakeout/db')).db;
export const OFFICE_AUTOMATION_DAILY_CAP = 20;
export const OFFICE_AUTOMATION_SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS "OfficeAssignment" (
    id TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,"actorId" TEXT,
    "sourceScanId" TEXT NOT NULL,"campaignId" TEXT NOT NULL,"clientId" TEXT NOT NULL,"locationId" TEXT,
    "targetBusiness" TEXT NOT NULL,keyword TEXT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,version INTEGER NOT NULL DEFAULT 1,
    "activatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"lastRunAt" TIMESTAMPTZ,
    UNIQUE("userId","campaignId"), FOREIGN KEY("userId","clientId") REFERENCES platform_clients(user_id,id),
    FOREIGN KEY("userId","clientId","locationId") REFERENCES platform_locations(user_id,client_id,id)
  )`,
  `CREATE TABLE IF NOT EXISTS "OfficeScanEvent" (
    id TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,"scanId" TEXT NOT NULL,"campaignId" TEXT NOT NULL,
    revision INTEGER NOT NULL,"resultIdentity" TEXT NOT NULL,"resultStatus" TEXT NOT NULL,
    eligibility TEXT NOT NULL CHECK(eligibility IN ('READY','UNSUPPORTED','FAILED')),
    "snapshotJson" JSONB,"snapshotHash" TEXT,reason TEXT,city TEXT NOT NULL DEFAULT '',"stateCode" TEXT NOT NULL DEFAULT '',
    "sourceCompletedAt" TIMESTAMPTZ NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE("scanId",revision),UNIQUE("scanId","resultIdentity")
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeScanEvent_owner_campaign" ON "OfficeScanEvent"("userId","campaignId","createdAt")`,
  `CREATE TABLE IF NOT EXISTS "OfficeAutoDispatch" (
    id TEXT PRIMARY KEY,"ruleId" TEXT NOT NULL REFERENCES "OfficeAssignment"(id) ON DELETE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,"eventId" TEXT NOT NULL REFERENCES "OfficeScanEvent"(id) ON DELETE CASCADE,
    "ruleVersion" INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('PENDING','DEFERRED','ADMITTED','SKIPPED')),
    "workOrderId" TEXT REFERENCES "OfficeWorkOrder"(id),reason TEXT,"nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("ruleId","eventId")
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeAutoDispatch_due" ON "OfficeAutoDispatch"("nextAttemptAt") WHERE status IN ('PENDING','DEFERRED')`,
] as const;

export type OfficeAssignment = {
  id: string; campaignId: string; sourceScanId: string; clientId: string; locationId: string | null;
  targetBusiness: string; keyword: string; active: boolean; version: number;
  createdAt: string; activatedAt: string; updatedAt: string; lastRunAt: string | null;
  waitingCount: number; lastReason: string | null;
};
type AssignmentRow = Omit<OfficeAssignment,'createdAt'|'activatedAt'|'updatedAt'|'lastRunAt'|'waitingCount'> & {
  createdAt: Date; activatedAt: Date; updatedAt: Date; lastRunAt: Date | null; waitingCount: bigint;
};
const iso = (v: Date | null) => v?.toISOString() ?? null;
const enabled = () => process.env.OFFICE_AUTOMATION_ENABLED === 'true';

export async function listOfficeAssignments(userId: string, scope: { id?: string; campaignId?: string } = {}): Promise<OfficeAssignment[]> {
  const rows = await (await database()).$queryRaw<AssignmentRow[]>`
    SELECT a.*,(SELECT COUNT(*) FROM "OfficeAutoDispatch" d WHERE d."ruleId"=a.id AND d."userId"=${userId} AND d.status IN ('PENDING','DEFERRED')) AS "waitingCount",
      (SELECT d.reason FROM "OfficeAutoDispatch" d WHERE d."ruleId"=a.id AND d."userId"=${userId} ORDER BY d."updatedAt" DESC LIMIT 1) AS "lastReason"
    FROM "OfficeAssignment" a WHERE a."userId"=${userId} AND (${scope.id ?? null}::text IS NULL OR a.id=${scope.id ?? null})
      AND (${scope.campaignId ?? null}::text IS NULL OR a."campaignId"=${scope.campaignId ?? null}) ORDER BY a."createdAt" DESC LIMIT 100`;
  return rows.map(({createdAt,activatedAt,updatedAt,lastRunAt,waitingCount,...row}) => ({ ...row,createdAt:iso(createdAt)!,activatedAt:iso(activatedAt)!,updatedAt:iso(updatedAt)!,lastRunAt:iso(lastRunAt),waitingCount:Number(waitingCount) }));
}

export async function createOfficeAssignment(input: { userId: string; actorId?: string; scanId: string }): Promise<OfficeAssignment> {
  if (!enabled()) throw new OfficeRuntimeError('AUTOMATION_DISABLED','Automatic briefs are being enabled. You can still review a saved scan manually.',409);
  const db = await database();
  if (!(await officeAccountAllowed(db,input.userId))) throw new OfficeRuntimeError('ACCESS_PAUSED','Office beta access is not active for this account.',403);
  const scan = await db.gridScan.findFirst({where:{id:input.scanId,userId:input.userId},select:{id:true,campaignId:true,targetBusiness:true,keyword:true}});
  if (!scan) throw new OfficeRuntimeError('SCAN_NOT_FOUND','Choose an existing scan in this account.',404);
  const binding = await bindPlatformScan(input.userId,scan.id);
  await db.$executeRaw`INSERT INTO "OfficeAssignment" (id,"userId","actorId","sourceScanId","campaignId","clientId","locationId","targetBusiness",keyword)
    VALUES (${randomUUID()},${input.userId},${input.actorId ?? input.userId},${scan.id},${scan.campaignId},${binding.clientId},${binding.locationId},${scan.targetBusiness},${scan.keyword})
    ON CONFLICT("userId","campaignId") DO NOTHING`;
  return (await listOfficeAssignments(input.userId,{campaignId:scan.campaignId}))[0];
}

export async function setOfficeAssignmentActive(userId: string,id: string,active: boolean): Promise<OfficeAssignment> {
  const db = await database();
  if (active && (!enabled() || !await officeAccountAllowed(db,userId))) throw new OfficeRuntimeError('ACCESS_PAUSED','Automatic Office briefs are not currently enabled for this account.',403);
  await db.$transaction(async tx => {
    const row=(await tx.$queryRaw<{active:boolean}[]>`SELECT active FROM "OfficeAssignment" WHERE id=${id} AND "userId"=${userId} FOR UPDATE`)[0];
    if(!row)throw new OfficeRuntimeError('ASSIGNMENT_NOT_FOUND','That standing assignment is not available in this account.',404);
    if(row.active===active)return;
    await tx.$executeRaw`UPDATE "OfficeAssignment" SET active=${active},version=version+1,"activatedAt"=CASE WHEN ${active} THEN NOW() ELSE "activatedAt" END,"updatedAt"=NOW() WHERE id=${id} AND "userId"=${userId}`;
    // A resumed rule starts at this moment. Old events are never silently backfilled.
    await tx.$executeRaw`UPDATE "OfficeAutoDispatch" SET status='SKIPPED',reason='The rule changed before this event was admitted. Only future completions use the current rule.',"updatedAt"=NOW()
      WHERE "ruleId"=${id} AND "userId"=${userId} AND status IN ('PENDING','DEFERRED')`;
  });
  return (await listOfficeAssignments(userId,{id}))[0];
}

export function officeAutomaticEligible(rule:{active:boolean;version:number;activatedAt:Date|string},event:{ruleVersion:number;sourceCompletedAt:Date|string}):boolean {
  return rule.active && rule.version===event.ruleVersion && new Date(event.sourceCompletedAt).getTime()>=new Date(rule.activatedAt).getTime();
}

/** Called only inside the account admission transaction. It reads the frozen event, never live pins. */
export async function loadOfficeAutomationInput(tx: Prisma.TransactionClient,input:{userId:string;scanId:string;clientId:string|null;locationId:string|null;ruleId:string;eventId:string;ruleVersion:number}):Promise<{
  snapshot:OfficeScanSnapshot;revision:number;city:string;stateCode:string;dispatchId:string;
}> {
  if(!enabled())throw new OfficeRuntimeError('AUTOMATION_DISABLED','Automatic briefs are temporarily paused. This event remains saved.',409);
  // Rule changes lock the rule before its dispatch rows. Keep the same order to avoid a
  // pause/admission deadlock; scan finalization never takes the account admission lock.
  await tx.$queryRaw`SELECT id FROM "OfficeAssignment" WHERE id=${input.ruleId} AND "userId"=${input.userId} FOR UPDATE`;
  const row=(await tx.$queryRaw<{
    active:boolean;version:number;activatedAt:Date;ruleVersion:number;sourceCompletedAt:Date;clientId:string;locationId:string|null;
    snapshotJson:OfficeScanSnapshot|null;snapshotHash:string|null;revision:number;city:string;stateCode:string;dispatchId:string;eligibility:string;reason:string|null;
  }[]>`SELECT a.active,a.version,a."activatedAt",a."clientId",a."locationId",d."ruleVersion",d.id AS "dispatchId",
    e."sourceCompletedAt",e."snapshotJson",e."snapshotHash",e.revision,e.city,e."stateCode",e.eligibility,e.reason
    FROM "OfficeAutoDispatch" d JOIN "OfficeAssignment" a ON a.id=d."ruleId" AND a."userId"=d."userId"
    JOIN "OfficeScanEvent" e ON e.id=d."eventId" AND e."userId"=d."userId" AND e."campaignId"=a."campaignId"
    WHERE d."userId"=${input.userId} AND d."ruleId"=${input.ruleId} AND d."eventId"=${input.eventId} AND e."scanId"=${input.scanId}
      AND d.status IN ('PENDING','DEFERRED') FOR UPDATE OF d`)[0];
  if(!row||input.ruleVersion!==row.ruleVersion||!officeAutomaticEligible(row,row))throw new OfficeRuntimeError('AUTOMATION_RULE_CHANGED','The rule was paused or changed before this completion could be analyzed.',409);
  if(row.clientId!==input.clientId||row.locationId!==input.locationId)throw new OfficeRuntimeError('INVALID_SCOPE','The saved event has a different client or location mapping.',403);
  if(row.eligibility!=='READY'||!row.snapshotJson)throw new OfficeRuntimeError('AUTOMATION_SOURCE_UNAVAILABLE',row.reason ?? 'This completion has no eligible saved evidence.',409);
  if(row.snapshotJson.userId!==input.userId||row.snapshotJson.scanId!==input.scanId||row.snapshotJson.hash!==row.snapshotHash||!validateOfficeSnapshot(row.snapshotJson))
    throw new OfficeRuntimeError('EVIDENCE_INTEGRITY','The frozen completion evidence could not be verified.',409);
  const used=(await tx.$queryRaw<{n:bigint}[]>`SELECT COUNT(*) AS n FROM "OfficeWorkOrder" WHERE "userId"=${input.userId}
    AND "inputJson"->'automation' IS NOT NULL AND "createdAt">=(date_trunc('day',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`)[0]?.n ?? 0n;
  if(Number(used)>=OFFICE_AUTOMATION_DAILY_CAP)throw new OfficeRuntimeError('AUTOMATION_DAILY_LIMIT','The account has reached twenty automatic briefs today. This completion will wait for the next daily allowance.',409);
  // Extend the shared mapping from the approved campaign rule, without creating another client.
  await tx.$executeRaw`INSERT INTO platform_resource_bindings(user_id,source_type,source_id,client_id,location_id)
    VALUES (${input.userId},'scan',${input.scanId},${row.clientId},${row.locationId}) ON CONFLICT(user_id,source_type,source_id) DO NOTHING`;
  const binding=(await tx.$queryRaw<{client_id:string;location_id:string|null}[]>`SELECT client_id,location_id FROM platform_resource_bindings WHERE user_id=${input.userId} AND source_type='scan' AND source_id=${input.scanId}`)[0];
  if(!binding||binding.client_id!==row.clientId||binding.location_id!==row.locationId)throw new OfficeRuntimeError('INVALID_SCOPE','This scan already has a different shared client mapping. Review the mapping before automatic analysis.',409);
  return {snapshot:row.snapshotJson,revision:row.revision,city:row.city,stateCode:row.stateCode,dispatchId:row.dispatchId};
}

export function officeAutomationDisposition(error:unknown,now=new Date()):{status:'DEFERRED'|'SKIPPED';reason:string;nextAttemptAt:Date} {
  const code=error instanceof OfficeRuntimeError?error.code:'UNAVAILABLE';
  const reason=error instanceof OfficeRuntimeError?error.message:'Office could not admit this saved completion yet. It will retry without running a new scan.';
  if(['AUTOMATION_RULE_CHANGED','AUTOMATION_SOURCE_UNAVAILABLE','INVALID_SCOPE','EVIDENCE_INTEGRITY','SCAN_NOT_FOUND','REQUEST_CONFLICT','INPUT_LIMIT','SCAN_NOT_READY','AUTOMATION_MODE','INVALID_INPUT'].includes(code))return{status:'SKIPPED',reason,nextAttemptAt:now};
  const next=code==='AUTOMATION_DAILY_LIMIT'?new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1,0,1))
    :new Date(now.getTime()+(code==='ACCESS_PAUSED'?15*60_000:code==='ACTIVE_LIMIT'?30_000:60_000));
  return{status:'DEFERRED',reason,nextAttemptAt:next};
}

/** Bounded event matcher. The real worker owns step execution after the admission transaction. */
export async function processOfficeAutomations(limit=4):Promise<number> {
  if(!enabled())return 0;
  const db=await database();
  const rows=await db.$queryRaw<{id:string;userId:string;ruleId:string;eventId:string;ruleVersion:number;scanId:string;clientId:string;locationId:string|null}[]>`
    SELECT d.id,d."userId",d."ruleId",d."eventId",d."ruleVersion",e."scanId",a."clientId",a."locationId"
    FROM "OfficeAutoDispatch" d JOIN "OfficeScanEvent" e ON e.id=d."eventId" AND e."userId"=d."userId"
    JOIN "OfficeAssignment" a ON a.id=d."ruleId" AND a."userId"=d."userId"
    WHERE d.status IN ('PENDING','DEFERRED') AND d."nextAttemptAt"<=NOW() ORDER BY d."nextAttemptAt",d."createdAt" LIMIT ${Math.max(1,Math.min(10,Math.floor(limit)))}`;
  let admitted=0;
  for(const row of rows){
    try{
      await createOfficeWorkOrder({userId:row.userId,scanId:row.scanId,clientId:row.clientId,locationId:row.locationId,
        requestKey:`auto:${row.ruleId}:${row.eventId}`,analysisMode:'verified',internalAutomation:{ruleId:row.ruleId,eventId:row.eventId,ruleVersion:row.ruleVersion}});
      admitted++;
    }catch(error){
      const result=officeAutomationDisposition(error);
      await db.$executeRaw`UPDATE "OfficeAutoDispatch" SET status=${result.status},reason=${result.reason},"nextAttemptAt"=${result.nextAttemptAt},"updatedAt"=NOW()
        WHERE id=${row.id} AND "userId"=${row.userId} AND status IN ('PENDING','DEFERRED')`;
    }
  }
  return admitted;
}
