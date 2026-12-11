import { db, type Prisma } from '@stakeout/db';

export const LAB_CONVERSATION_SCAN_HOLD = 'LAB_CONVERSATION_SCAN_HOLD';

export function labConversationScanHold(scanId: string, userId: string, credits: number) {
  return {scanId, userId, amount: -credits, reason: LAB_CONVERSATION_SCAN_HOLD,
    externalEventId: 'lab-conversation-launch:' + scanId};
}

/** Only the member launcher creates this debit, in the transaction that creates the scan. */
export async function labConversationScanPaid(scanId: string, userId: string, credits: number,
  client: Pick<Prisma.TransactionClient, 'creditLedger'> = db) {
  if (!Number.isSafeInteger(credits) || credits <= 0) return false;
  const expected = labConversationScanHold(scanId, userId, credits);
  const hold = await client.creditLedger.findUnique({
    where: {externalEventId: expected.externalEventId},
    select: {scanId: true, pinId: true, userId: true, amount: true, reason: true},
  });
  return hold?.scanId === scanId && hold.pinId === null && hold.userId === userId &&
    hold.amount === expected.amount && hold.reason === expected.reason;
}

const holdPrefix = 'CONVERSATION_RETRY_HOLD_';
export const conversationRetryRefundReason = (key:string) => 'CONVERSATION_RETRY_REFUND_'+key;

export function conversationHold(scanId:string,pinId:string,userId:string,key:string,perPin:number) {
  return {scanId,pinId,userId,amount:-perPin,reason:holdPrefix+key,externalEventId:'conversation-hold:'+pinId+':'+key};
}

/** A point's own debit is the source of its refund even if the configured mobile price changes. */
export async function conversationRetryAmount(client:Pick<Prisma.TransactionClient,'creditLedger'>,
  scanId:string,pinId:string,userId:string,key:string) {
  const hold = await client.creditLedger.findUnique({
    where:{externalEventId:'conversation-hold:'+pinId+':'+key},
    select:{scanId:true,pinId:true,userId:true,reason:true,amount:true},
  });
  return hold?.scanId===scanId && hold.pinId===pinId && hold.userId===userId &&
    hold.reason===holdPrefix+key && hold.amount<0 ? -hold.amount : 0;
}

export async function conversationRetryPaid(scanId:string,pinId:string,userId:string,key:string) {
  return (await conversationRetryAmount(db,scanId,pinId,userId,key)) > 0;
}
