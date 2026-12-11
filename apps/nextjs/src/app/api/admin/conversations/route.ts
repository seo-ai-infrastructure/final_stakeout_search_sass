import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { CONVERSATION_SURFACE } from '@stakeout/core/conversationCapture';
import { launchConversationScan } from '@/lib/conversationScanLaunch';
import { conversationWorkerReadiness } from '@/lib/conversationLaunch';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

async function admin() {
  const u = await getAuthenticatedUser();
  if (u.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  return u;
}
export async function GET() {
  try {
    const u = await admin();
    const scans = await db.gridScan.findMany({where:{userId:u.id,targetType:CONVERSATION_SURFACE},
      select:{id:true,keyword:true,status:true,createdAt:true,totalPins:true},orderBy:{createdAt:'desc'},take:30});
    return Response.json({scans,...await conversationWorkerReadiness()},{headers:{'Cache-Control':'no-store'}});
  } catch(e) { return errorResponse(e); }
}
export async function POST(req: Request) {
  try {
    const u = await admin();
    const key = req.headers.get('Idempotency-Key') || randomUUID();
    if (!requestKeyValid(key)) throw new InputError('Invalid request key.');
    const scanId = await launchConversationScan(u.id, key, await req.json(), 'admin');
    return Response.json({scanId}, {status:202});
  } catch(e) {return errorResponse(e);}
}
