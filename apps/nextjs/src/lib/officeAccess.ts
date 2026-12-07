import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { sameOfficeOrigin } from '@stakeout/core/platformIdentity';

type Account = { id: string; role: string; email: string; emailVerifiedAt: Date | null };
export type OfficeAccess = { canAnalyze: boolean; note: string; source: 'admin' | 'grant' | 'lab' | 'preview' };

/** Office activation reuses the existing account, without changing Search or Fulfillment access. */
export async function officeAccess(user: Account): Promise<OfficeAccess> {
  if (user.role === 'ADMIN') return { canAnalyze: true, source: 'admin', note: 'Office beta · Review existing evidence with no phone-session charge.' };
  const grants = await db.$queryRaw<{ revoked_at: Date | null }[]>`
    SELECT revoked_at FROM platform_product_access WHERE user_id = ${user.id} AND product = 'office'`;
  if (grants[0]) return grants[0].revoked_at
    ? { canAnalyze: false, source: 'preview', note: 'Office access is paused. Your shared clients, scans and saved briefs are still available.' }
    : { canAnalyze: true, source: 'grant', note: 'Office beta · Review existing evidence with no phone-session charge.' };
  if (!user.emailVerifiedAt) return { canAnalyze: false, source: 'preview', note: 'Verify the email on your existing Stakeout account to match your Office beta access.' };
  const paid = await db.$queryRaw<{ eligible: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM lab_seats WHERE lower(email) = lower(${user.email}) AND paid_at IS NOT NULL) AS eligible`;
  return paid[0]?.eligible
    ? { canAnalyze: true, source: 'lab', note: 'Office beta included with your Test Lab enrollment.' }
    : { canAnalyze: false, source: 'preview', note: 'Stakeout Office is in a limited beta. Your existing account and clients are ready when access is enabled.' };
}

export async function officeRequest(req: Request): Promise<Record<string, unknown>> {
  if (!sameOfficeOrigin(req)) throw new InputError('This request must come from your Stakeout workspace.', 403);
  const body = await req.text();
  if (body.length > 8192) throw new InputError('Request is too large.', 413);
  const value = JSON.parse(body);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError('Invalid request.');
  return value;
}

export const officeResponse = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});
