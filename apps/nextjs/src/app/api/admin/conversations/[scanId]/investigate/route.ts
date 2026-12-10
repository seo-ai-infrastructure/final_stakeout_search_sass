import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { evidenceWatchlist, readConversationObservations } from '@/lib/conversationEvidence';
import { investigateConversation } from '@/lib/conversationInvestigator';
import { conversationFinished } from '@/lib/conversationInvestigatorStatus';
import { readConversationReceipt } from '@/lib/conversationReceipt';
import { collectConversationUiEvidence } from '@/lib/conversationUiEvidence';
import { loadOwnedConversationScan } from '@/lib/conversationScanAccess';

export const dynamic = 'force-dynamic';
export const maxDuration = 150;
export async function POST(req: Request, c: { params: Promise<{ scanId: string }> }) {
  try {
    const report = await loadOwnedConversationScan((await c.params).scanId);
    if (!conversationFinished(report.status))
      throw new InputError('This conversation is still running. Investigate it once capture finishes.', 409);
    const watchlist = evidenceWatchlist(await req.json());
    const observations = await readConversationObservations(report, watchlist, req.signal);
    let screenReadFailures=0;
    const screens = await collectConversationUiEvidence(report, observations.observations,
      (scanId,pinId,attemptId,file,{maxBytes})=>readConversationReceipt(scanId,pinId,attemptId,file,maxBytes), req.signal, ()=>{screenReadFailures++;});
    const investigation = investigateConversation(report, {...observations,readFailureCount:observations.readFailureCount+screenReadFailures}, screens);
    return Response.json(investigation, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' } });
  } catch (error) { return errorResponse(error); }
}
