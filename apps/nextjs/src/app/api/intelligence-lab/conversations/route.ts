import { createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';
import { sameOfficeOrigin } from '@stakeout/core/platformIdentity';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { creditsPerPoint, getSettings } from '@stakeout/core/settings';
import { errorResponse } from '@/lib/api';
import { conversationWorkerReadiness } from '@/lib/conversationLaunch';
import { launchConversationScan, memberWorkerState } from '@/lib/conversationScanLaunch';
import { requireLabConversationWorkspace } from '@/lib/labConversationAccess';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' };

export async function GET(req: Request) {
  try {
    const owner = await requireLabConversationWorkspace();
    const key = req.headers.get('x-scan-workspace');
    if (key !== null && key !== createHash('sha256').update('map-workspace:' + owner.id).digest('hex'))
      throw new InputError('Workspace changed. Reload before scanning.', 409);
    const [worker, settings, scans] = await Promise.all([
      conversationWorkerReadiness(), getSettings(true),
      db.gridScan.findMany({
        where: {userId: owner.id, targetType: CONVERSATION_SURFACE},
        orderBy: {createdAt: 'desc'}, take: 30,
        select: {id: true, keyword: true, targetBusiness: true, totalPins: true, completedPins: true, failedPins: true, status: true, createdAt: true},
      }),
    ]);
    return Response.json({...memberWorkerState(worker), scans, creditsPerPin: creditsPerPoint('mobile', settings), creditBalance: owner.creditBalance}, {headers});
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    if (!sameOfficeOrigin(req)) throw new InputError('Start the scan from your signed-in workspace.', 403);
    const owner = await requireLabConversationWorkspace();
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      throw new InputError('Send JSON scan settings.', 415);
    const key = req.headers.get('Idempotency-Key');
    if (!key || !requestKeyValid(key)) throw new InputError('A valid launch request key is required.');
    const scanId = await launchConversationScan(owner.id, key, await req.json(), 'lab');
    return Response.json({scanId}, {status: 202, headers});
  } catch (error) { return errorResponse(error); }
}
