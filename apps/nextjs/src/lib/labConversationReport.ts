import 'server-only';

import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE, SAFE_ID } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';
import { requireLabConversationWorkspace } from './labConversationAccess';
import { loadWorkspaceConversationScan } from './conversationScanAccess';
import { readConversationObservations } from './conversationEvidence';
import { buildConversationShareSnapshot } from './conversationShareSnapshot';
import { reportOpen } from './conversationReport';

async function progressForWorkspace(scanId: string, workspaceId: string) {
  if (!SAFE_ID.test(scanId)) throw new InputError('Conversation scan unavailable.', 404);
  const progress = await db.gridScan.findFirst({
    where: { id: scanId, userId: workspaceId, targetType: CONVERSATION_SURFACE, totalPins: { lte: 16 } },
    select: { targetBusiness: true, keyword: true, status: true, totalPins: true, completedPins: true, failedPins: true },
  });
  if (!progress) throw new InputError('Conversation scan unavailable.', 404);
  return progress;
}

export type LabConversationProgressData = Awaited<ReturnType<typeof progressForWorkspace>>;

export async function labConversationStatus(scanId: string) {
  const workspace = await requireLabConversationWorkspace();
  return progressForWorkspace(scanId, workspace.id);
}

export async function labConversationReport(scanId: string) {
  const workspace = await requireLabConversationWorkspace();
  const progress = await progressForWorkspace(scanId, workspace.id);
  if (reportOpen(progress.status) || !progress.completedPins) return { progress, snapshot: null };

  const scan = await loadWorkspaceConversationScan(scanId, workspace.id);
  // An administrator may have reopened the scan between the progress read and the full report read.
  if (reportOpen(scan.status)) return { progress: { ...progress, status: scan.status }, snapshot: null };
  const data = await readConversationObservations(scan, []);
  return { progress, snapshot: buildConversationShareSnapshot(scan, data), readFailures: data.readFailureCount };
}
