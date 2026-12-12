import 'server-only';
import { db } from '@stakeout/db';
import type { PrivateReportConfig } from '@/lib/privateReportAccess';
import { parseExecutiveReceipt } from './executiveReceipt';

/** Small private derivatives are read only after the individual-owner and scan gate. */
export async function loadExecutiveReceipt(scope: PrivateReportConfig, pin: { id: string; videoUrl: string | null }) {
  if (!pin.videoUrl || !/^[a-zA-Z0-9_-]+$/.test(pin.id)) return null;
  try {
    // This scope is separate from public settings, with no Redis or response caching.
    const receipt = await db.kept.findUnique({
      where: { scope_key: { scope: `private-executive-receipts:${scope.ownerId}:${scope.scanId}`, key: pin.id } },
      select: { value: true },
    });
    return receipt ? parseExecutiveReceipt(receipt.value, scope.scanId, pin.id, pin.videoUrl) : null;
  } catch {
    // Keep the original capture link available if a derivative cannot be read. Never fabricate a thumbnail.
    return null;
  }
}
