import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from './grid';
import type { OfficeActionState } from './officeSpecialistTypes';

type ActionRow = { id:string;draftId:string;status:OfficeActionState['status'];inputHash:string;resultJson:{message?:string}|null;errorMessage:string|null;updatedAt:Date };
const publicAction=(row:ActionRow):OfficeActionState=>({id:row.id,draftId:row.draftId,status:row.status,updatedAt:new Date(row.updatedAt).toISOString(),message:row.resultJson?.message??row.errorMessage??(row.status==='RUNNING'?'The approved action is being submitted. Check its status before trying again.':'The action outcome needs review in Google profiles.')});

export async function listOfficeActions(userId:string,workOrderId:string):Promise<OfficeActionState[]> {
  const rows=await db.$queryRaw<ActionRow[]>`SELECT a.* FROM "OfficeActionExecution" a JOIN "OfficeWorkOrder" w ON w.id=a."workOrderId" WHERE a."userId"=${userId} AND w."userId"=${userId} AND w.id=${workOrderId} ORDER BY a."createdAt"`;
  return rows.map(publicAction);
}
export async function findOfficeAction(userId:string,workOrderId:string,draftId:string):Promise<{action:OfficeActionState;inputHash:string}|null> {
  const row=(await db.$queryRaw<ActionRow[]>`SELECT a.* FROM "OfficeActionExecution" a JOIN "OfficeWorkOrder" w ON w.id=a."workOrderId" WHERE a."userId"=${userId} AND w."userId"=${userId} AND w.id=${workOrderId} AND a."draftId"=${draftId}`)[0];
  return row?{action:publicAction(row),inputHash:row.inputHash}:null;
}

/** One approved draft can be submitted only once. Unknown external outcomes never auto-retry. */
export async function claimOfficeAction(input:{userId:string;workOrderId:string;draftId:string;requestKey:string;inputHash:string}):Promise<{created:boolean;action:OfficeActionState}> {
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('office-action'),hashtext(${input.userId}))`;
    const order=(await tx.$queryRaw<{id:string}[]>`SELECT id FROM "OfficeWorkOrder" WHERE id=${input.workOrderId} AND "userId"=${input.userId} AND "workflowVersion"='gbp_specialist.v1' AND status IN ('COMPLETED','COMPLETED_WITH_GAPS') AND EXISTS (SELECT 1 FROM jsonb_array_elements("reportJson"->'drafts') d WHERE d->>'id'=${input.draftId}) FOR UPDATE`)[0];
    if (!order) throw new InputError('That saved draft is unavailable.',404);
    const existing=(await tx.$queryRaw<ActionRow[]>`SELECT * FROM "OfficeActionExecution" WHERE "userId"=${input.userId} AND ("requestKey"=${input.requestKey} OR ("workOrderId"=${input.workOrderId} AND "draftId"=${input.draftId})) FOR UPDATE`)[0];
    if (existing) {
      if(existing.inputHash!==input.inputHash) throw new InputError('This draft already has a submitted action. Open Google profiles to review its current state before making another change.',409);
      return {created:false,action:publicAction(existing)};
    }
    const row=(await tx.$queryRaw<ActionRow[]>`INSERT INTO "OfficeActionExecution" (id,"userId","workOrderId","draftId","requestKey","inputHash",status) VALUES (${randomUUID()},${input.userId},${input.workOrderId},${input.draftId},${input.requestKey},${input.inputHash},'RUNNING') RETURNING *`)[0];
    return {created:true,action:publicAction(row)};
  });
}

export async function finishOfficeAction(userId:string,id:string,status:'SUCCEEDED'|'FAILED'|'UNKNOWN',message:string):Promise<OfficeActionState> {
  const rows=await db.$queryRaw<ActionRow[]>`UPDATE "OfficeActionExecution" SET status=${status},"resultJson"=${JSON.stringify({message:message.slice(0,600)})}::jsonb,"updatedAt"=NOW() WHERE id=${id} AND "userId"=${userId} AND status='RUNNING' RETURNING *`;
  if(!rows[0]) throw new InputError('The action outcome could not be saved. Check Google profiles before submitting again.',409);
  return publicAction(rows[0]);
}
