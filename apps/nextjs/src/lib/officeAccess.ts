import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { isOfficeSubActive, planIncludesOffice } from '@stakeout/core/officePlan';
import { sameOfficeOrigin } from '@stakeout/core/platformIdentity';

type Account = { id: string; role: string; email: string; emailVerifiedAt: Date | null };
export type OfficeAccess = {
  canAnalyze: boolean;
  note: string;
  source: 'admin' | 'subscription' | 'plan' | 'grant' | 'lab' | 'preview';
};

/** Office activation reuses the existing account, without changing Search or Fulfillment access. */
export async function officeAccess(user: Account): Promise<OfficeAccess> {
  if (user.role === 'BLOCKED') {
    return { canAnalyze: false, source: 'preview', note: 'Office access is paused on this account.' };
  }
  if (user.role === 'ADMIN') {
    return { canAnalyze: true, source: 'admin', note: 'Stakeout Office · Review saved evidence with zero extra phone sessions.' };
  }

  const [officeSub, gbpSub] = await Promise.all([
    db.officeSubscription.findUnique({ where: { userId: user.id }, select: { status: true } }).catch(() => null),
    db.gbpSub.findUnique({ where: { userId: user.id }, select: { accountPlan: true, status: true } }).catch(() => null),
  ]);

  if (officeSub && isOfficeSubActive(officeSub.status)) {
    return {
      canAnalyze: true,
      source: 'subscription',
      note: 'Stakeout Office active · All seven specialist desks enabled with zero extra phone sessions.',
    };
  }

  if (gbpSub && isOfficeSubActive(gbpSub.status) && planIncludesOffice(gbpSub.accountPlan)) {
    return {
      canAnalyze: true,
      source: 'plan',
      note: 'Stakeout Office included with your Agency Max plan · Zero extra phone sessions.',
    };
  }

  const grants = await db.$queryRaw<{ revoked_at: Date | null }[]>`
    SELECT revoked_at FROM platform_product_access WHERE user_id = ${user.id} AND product = 'office'`;
  if (grants[0]) {
    return grants[0].revoked_at
      ? { canAnalyze: false, source: 'preview', note: 'Office access is paused. Your shared clients, scans and saved briefs are still available.' }
      : { canAnalyze: true, source: 'grant', note: 'Stakeout Office · Review saved evidence with zero extra phone sessions.' };
  }

  if (!user.emailVerifiedAt) {
    return { canAnalyze: false, source: 'preview', note: 'Verify your email or activate Stakeout Office to run assignments across all seven specialist desks.' };
  }

  const paid = await db.$queryRaw<{ eligible: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM lab_seats WHERE lower(email) = lower(${user.email}) AND paid_at IS NOT NULL) AS eligible`;
  return paid[0]?.eligible
    ? { canAnalyze: true, source: 'lab', note: 'Stakeout Office included with your Test Lab enrollment.' }
    : { canAnalyze: false, source: 'preview', note: 'Unlock Stakeout Office to assign work across all seven specialist desks with zero extra phone sessions.' };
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
