import { createHash } from 'node:crypto';
import { db, Prisma } from '@stakeout/db';
import { CONVERSATION_SURFACE, conversationRetryKey, exactPrompts, supportedConversationVersion } from './conversationCapture';
import { conversationHold } from './conversationRerunBilling';
import { CONVERSATION_PILOT_COUNTS } from './conversationPilot';
import { InputError } from './grid';
import { CONVERSATION_RERUN_MARKER, CONVERSATION_RERUN_PENDING } from './rerun';
import { requestKeyValid } from './requestKey';
import { creditsPerPoint, getSettings } from './settings';

const selection = {
  id:true, status:true, targetBusiness:true, keyword:true, totalPins:true, failedPins:true, completedPins:true, creditsCharged:true,
  pins:{orderBy:[{rowIdx:'asc'},{colIdx:'asc'}],select:{
    id:true,status:true,lat:true,lng:true,updatedAt:true,startedAt:true,lastError:true,isRefunded:true,insights:true,
  }},
} satisfies Prisma.GridScanSelect;
type Scan = Prisma.GridScanGetPayload<{select:typeof selection}>;
type Db = Pick<Prisma.TransactionClient,'gridScan'|'creditLedger'>;
type Request = { pinIds:string[]; credits:number; quoteKey:string };
type Json = Record<string, Prisma.JsonValue>;
const object = (v:Prisma.JsonValue | undefined):Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {};
const hash = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const openStates = ['QUEUED','RUNNING','SCHEDULED','PENDING'];

async function ownedScan(client:Db, scanId:string, userId:string) {
  const scan = await client.gridScan.findFirst({
    where:{id:scanId,userId,targetType:CONVERSATION_SURFACE,user:{role:'ADMIN'}}, select:selection,
  });
  if (!scan) throw new InputError('Conversation scan unavailable.',404);
  return scan;
}

export function conversationRerunQuote(scan:Scan,perPin:number,selectedPinId?:string) {
  const failed = scan.pins.filter(p=>p.status==='FAILED');
  const candidates = selectedPinId === undefined ? failed :
    scan.pins.filter(p=>p.id===selectedPinId && (p.status==='FAILED' || p.status==='COMPLETED'));
  const version = object(object(candidates[0]?.insights).conversation).templateVersion;
  // Every retried point runs its original four questions in one mobile session.
  const terminal = ['PARTIAL','FAILED'].includes(scan.status) || (selectedPinId !== undefined && scan.status==='COMPLETED');
  const ready = terminal &&
    Number.isSafeInteger(perPin) && perPin>=1 && supportedConversationVersion(version) &&
    CONVERSATION_PILOT_COUNTS.some(n=>n===scan.totalPins) && scan.pins.length===scan.totalPins &&
    scan.completedPins+scan.failedPins===scan.totalPins && scan.failedPins===failed.length &&
    scan.pins.filter(p=>p.status==='COMPLETED').length===scan.completedPins && candidates.length>0 &&
    candidates.every(p=>{
      const c=object(object(p.insights).conversation);
      if (c.templateVersion!==version) return false;
      try { if (exactPrompts(c.prompts)[0]!==scan.keyword) return false; } catch { return false; }
      return true;
    });
  const points = ready ? candidates : [];
  const pinIds = points.map(p=>p.id);
  const credits = points.length * perPin;
  const selectionKey = selectedPinId === undefined ? [] : ['selected',selectedPinId,points[0]?.status];
  const quoteKey = hash([...selectionKey,scan.id,scan.targetBusiness,scan.keyword,version,credits,points.map(p=>{
    const capture=object(object(p.insights).conversation);
    return [p.id,p.lat,p.lng,p.updatedAt,conversationRetryKey(p.insights),capture.prompts,object(capture.progress).attemptId];
  })]);
  return {scanId:scan.id,totalPins:scan.totalPins,templateVersion:ready ? version : null,pinIds,credits,perPin,quoteKey};
}

export async function quoteConversationRerun(scanId:string,userId:string,selectedPinId?:string) {
  const [scan,settings] = await Promise.all([ownedScan(db,scanId,userId),getSettings(true)]);
  return conversationRerunQuote(scan,creditsPerPoint('mobile',settings),selectedPinId);
}

function ledgerIdentity(scanId:string,userId:string,request:Request,idempotencyKey:string,selectedPinId?:string) {
  if (!requestKeyValid(idempotencyKey)) throw new InputError('Invalid rerun request key.');
  const externalEventId='conversation-rerun:'+hash([userId,idempotencyKey]);
  const identity = [scanId,[...request.pinIds].sort(),request.credits,request.quoteKey];
  if (selectedPinId !== undefined) identity.push('selected',selectedPinId);
  const reason='CONVERSATION_RERUN:'+hash(identity);
  return {externalEventId,reason};
}

async function replay(client:Db,scanId:string,userId:string,request:Request,idempotencyKey:string,selectedPinId?:string) {
  const {externalEventId,reason}=ledgerIdentity(scanId,userId,request,idempotencyKey,selectedPinId);
  const entry=await client.creditLedger.findUnique({where:{externalEventId},select:{scanId:true,userId:true,amount:true,reason:true}});
  if (!entry) return null;
  if (entry.scanId!==scanId || entry.userId!==userId || entry.reason!==reason || entry.amount!==0)
    throw new InputError('That request key was already used for a different rerun.',409);
  return {scanId,rerunCount:request.pinIds.length,credits:request.credits};
}

/** A committed request can be safely retried even after the worker or scan state changes. */
export async function lookupConversationRerun(scanId:string,userId:string,request:Request,idempotencyKey:string,selectedPinId?:string) {
  const owned=await db.gridScan.count({where:{id:scanId,userId,targetType:CONVERSATION_SURFACE,user:{role:'ADMIN'}}});
  if (!owned) throw new InputError('Conversation scan unavailable.',404);
  return replay(db,scanId,userId,request,idempotencyKey,selectedPinId);
}

function reopenInsights(pin:Scan['pins'][number],quoteKey:string,archivedAt:string):Prisma.InputJsonObject {
  const {conversation,conversationAbsenceReviews,conversationReruns,...other}=object(pin.insights);
  const {progress,...setup}=object(conversation);
  return {
    ...other,
    conversation:{...setup,retryKey:quoteKey},
    conversationReruns:{...object(conversationReruns),[quoteKey]:{
      archivedAt,startedAt:pin.startedAt?.toISOString()??null,lastError:pin.lastError,progress:progress??null,
      status:pin.status,...(conversationAbsenceReviews ? {conversationAbsenceReviews} : {}),
    }},
  };
}

export async function requestConversationRerun(scanId:string,userId:string,request:Request,idempotencyKey:string,selectedPinId?:string) {
  return db.$transaction(async tx=>{
    // Also serialize requests from different tabs/keys and recheck the actual account role.
    const lock=await tx.$queryRaw<{id:string}[]>`
      SELECT s.id FROM "GridScan" s JOIN "User" u ON u.id=s."userId"
      WHERE s.id=${scanId} AND u.id=${userId} AND u.role='ADMIN' AND s."targetType"=${CONVERSATION_SURFACE}
      FOR UPDATE OF u,s`;
    if (!lock.length) throw new InputError('Conversation scan unavailable.',404);
    const accepted = await replay(tx,scanId,userId,request,idempotencyKey,selectedPinId);
    if (accepted) return accepted;
    if (await tx.gridScan.count({where:{userId,targetType:CONVERSATION_SURFACE,status:{in:openStates}}}))
      throw new InputError('A conversation scan is already running.',409);
    const scope = selectedPinId === undefined ? Prisma.sql`status='FAILED'` : Prisma.sql`id=${selectedPinId}`;
    await tx.$queryRaw`SELECT id FROM "GridPin" WHERE "scanId"=${scanId} AND ${scope} ORDER BY id FOR UPDATE`;
    const scan = await ownedScan(tx,scanId,userId);
    const quote = conversationRerunQuote(scan,creditsPerPoint('mobile',await getSettings(true)),selectedPinId);
    if (!quote.pinIds.length || quote.quoteKey!==request.quoteKey || quote.credits!==request.credits ||
      JSON.stringify([...quote.pinIds].sort())!==JSON.stringify([...request.pinIds].sort()))
      throw new InputError('The points or their price changed. Refresh the quote before rerunning.',409);

    const debit = await tx.user.updateMany({where:{id:userId,creditBalance:{gte:quote.credits}},
      data:{creditBalance:{decrement:quote.credits}}});
    if (debit.count!==1) throw new InputError('Rerunning these pins requires '+quote.credits+' credits.',402);
    await tx.creditLedger.createMany({data:quote.pinIds.map(id=>conversationHold(scanId,id,userId,quote.quoteKey,quote.perPin))});
    const archivedAt = new Date().toISOString();
    const reopened = scan.pins.filter(p=>quote.pinIds.includes(p.id));
    for (const pin of reopened) {
      await tx.gridPin.update({where:{id:pin.id},data:{
        insights:reopenInsights(pin,quote.quoteKey,archivedAt),status:CONVERSATION_RERUN_PENDING,lastError:CONVERSATION_RERUN_MARKER,
        startedAt:null,assignedDeviceId:null,isRefunded:false,videoUrl:null,dumpsTarUrl:null,metaJsonUrl:null,evidenceSha256:null,
      }});
    }
    const completed = reopened.filter(p=>p.status==='COMPLETED').length;
    await tx.gridScan.update({where:{id:scanId},data:{creditsCharged:{increment:quote.credits},
      completedPins:{decrement:completed},failedPins:{decrement:reopened.length-completed},status:'RUNNING',completedAt:null}});
    // Per-pin holds carry the money; this zero-amount receipt identifies the entire accepted request.
    await tx.creditLedger.create({data:{scanId,userId,amount:0,...ledgerIdentity(scanId,userId,request,idempotencyKey,selectedPinId)}});
    return {scanId,rerunCount:quote.pinIds.length,credits:quote.credits};
  },{timeout:20000});
}
