import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { CONVERSATION_SURFACE } from '@stakeout/core/conversationCapture';
import { usesFinalXml } from './conversationCurrentObservation';
import { loadOwnedConversationScan } from './conversationScanAccess';
import { readConversationObservations } from './conversationEvidence';
import { buildConversationShareSnapshot, type ConversationShareSnapshot } from './conversationShareSnapshot';

export async function issueConversationShare(scanId: string, signal?: AbortSignal): Promise<string> {
  const scan = await loadOwnedConversationScan(scanId, { reviewAsIndividual: true });
  if (scan.status !== 'COMPLETED' || !scan.pins.some(usesFinalXml)) {
    throw new InputError('Guest links are available for completed four-turn reports.', 409);
  }
  const evidence = await readConversationObservations(scan, [], signal);
  if (evidence.readFailureCount > 0) {
    throw new InputError('Some turn results could not be read. Try sharing again.', 503);
  }
  const snapshot = JSON.stringify(buildConversationShareSnapshot(scan, evidence));
  const hash = createHash('sha256').update(snapshot).digest('hex');
  const token = randomBytes(32).toString('hex');

  // Concurrent requests for the same content must return the winning token.
  // A changed snapshot gets a separate link; previously shared results stay intact.
  const [share] = await db.$queryRaw<{token: string}[]>`
    INSERT INTO "ConversationReportShare" ("token", "scanId", "snapshotHash", "snapshot")
    SELECT ${token}, scan."id", ${hash}, ${snapshot}::jsonb FROM "GridScan" scan
    JOIN "User" owner ON owner."id" = scan."userId"
    WHERE scan."id" = ${scan.id} AND scan."userId" = ${scan.userId}
      AND scan."targetType" = ${CONVERSATION_SURFACE} AND scan."status" = 'COMPLETED' AND owner."role" = 'ADMIN'
    ON CONFLICT ("scanId", "snapshotHash") DO UPDATE
      SET "snapshotHash" = EXCLUDED."snapshotHash"
    RETURNING "token"
  `;
  if (!share) throw new InputError('The scan changed while sharing. Refresh the report and try again.', 409);
  return share.token;
}

export async function loadSharedConversation(token: string): Promise<ConversationShareSnapshot | null> {
  if (token.length !== 64 || !/^[a-f0-9]+$/.test(token)) return null;
  const [share] = await db.$queryRaw<{ snapshot: ConversationShareSnapshot | null }[]>`
    SELECT "snapshot" FROM "ConversationReportShare" WHERE "token" = ${token}
  `;
  const snapshot = share?.snapshot;
  return snapshot?.version === 1 && Array.isArray(snapshot.points) ? snapshot : null;
}
