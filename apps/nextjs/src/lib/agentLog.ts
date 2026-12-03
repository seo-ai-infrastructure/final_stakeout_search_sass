import { db } from '@stakeout/db';
import { WRITES, callSummary, undoOf } from '@stakeout/core/agentTools';
import { PROSPECT_WRITES, prospectSummary } from '@/lib/prospectAgent';
import { INSIGHT_WRITES } from '@/lib/insightTools';

/**
 * The record of what an account's AI agents did: one row a call, written after it ends. A read is
 * kept too (briefly worded), so the page can show an agent that only looked. Never throws: a log
 * that cannot be written must not fail the call it describes.
 */
export async function logCall(o: { userId: string; via: string; tool: string; args: Record<string, unknown>; out?: unknown; error?: string; ms: number }) {
  try {
    const a = o.args, ok = o.error === undefined;
    const preview = a.preview === true;
    const result = (o.out && typeof o.out === 'object' ? o.out : {}) as Record<string, unknown>;
    const text = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : null);
    await db.agentCall.create({
      data: {
        userId: o.userId, via: o.via.slice(0, 80), tool: o.tool.slice(0, 60), write: WRITES.has(o.tool) || PROSPECT_WRITES.has(o.tool) || (INSIGHT_WRITES.has(o.tool) && (o.args as { unlock?: unknown } | undefined)?.unlock === true), preview, ok,
        error: ok ? null : String(o.error).slice(0, 400),
        summary: ok ? (preview ? 'Asked what it would do; nothing was changed' : callSummary(o.tool, a, o.out) ?? prospectSummary(o.tool, a, o.out)) : null,
        profileId: text(a.profile, 80), locationId: text(a.location, 120),
        scanId: text(a.scanId, 40) ?? text(result.scanId, 40),
        // The phone sessions a scan took from the account.
        sessions: ok && !preview && o.tool === 'start_scan' ? Math.max(0, Math.round(Number(result.creditsCharged) || 0)) : 0,
        undo: ok && !preview ? (undoOf(o.tool, a, o.out) ?? undefined) : undefined,
        ms: Math.max(0, Math.round(o.ms)),
      },
    });
  } catch (e) {
    console.warn('[agent log] not written:', e instanceof Error ? e.message : e);
  }
}

export type ActivityRow = { id: string; at: Date; through: string; tool: string; change: boolean; preview: boolean; ok: boolean; what: string | null; error: string | null; listing: string | null; scanId: string | null; phoneSessions: number; canUndo: boolean; undoneAt: Date | null };

/** An account's agent activity, newest first, with the listing and the key or app named. */
export async function activity(userId: string, limit = 50, before?: Date): Promise<ActivityRow[]> {
  const rows = await db.agentCall.findMany({ where: { userId, ...(before ? { createdAt: { lt: before } } : {}) }, orderBy: { createdAt: 'desc' }, take: Math.min(200, Math.max(1, limit)) });
  const locations = [...new Set(rows.map((r: { locationId: string | null }) => r.locationId).filter((x: string | null): x is string => Boolean(x)))];
  const [plans, watches, edits, keys, grants] = await Promise.all([
    locations.length ? db.gbpPlan.findMany({ where: { userId, locationId: { in: locations } }, select: { locationId: true, title: true } }) : [],
    locations.length ? db.gbpWatch.findMany({ where: { locationId: { in: locations } }, select: { locationId: true, title: true } }) : [],
    // A listing on no plan and not watched (an admin's own) is still named by the edits made to it.
    locations.length ? db.gbpEdit.findMany({ where: { userId, locationId: { in: locations } }, select: { locationId: true, title: true }, distinct: ['locationId'], orderBy: { createdAt: 'desc' } }) : [],
    db.apiKey.findMany({ where: { userId }, select: { id: true, name: true } }),
    db.oAuthGrant.findMany({ where: { userId }, select: { id: true, clientName: true } }),
  ]);
  const title = new Map<string, string>();
  for (const x of [...edits, ...watches, ...plans] as { locationId: string; title: string | null }[]) if (x.title) title.set(x.locationId, x.title);
  const through = new Map<string, string>([...(keys as { id: string; name: string }[]).map((k) => [k.id, 'Key: ' + k.name] as [string, string]), ...(grants as { id: string; clientName: string }[]).map((g) => ['oauth:' + g.id, g.clientName] as [string, string])]);
  return rows.map((r: { id: string; createdAt: Date; via: string; tool: string; write: boolean; preview: boolean; ok: boolean; summary: string | null; error: string | null; locationId: string | null; scanId: string | null; sessions: number; undo: unknown; undoneAt: Date | null }) => ({
    id: r.id, at: r.createdAt, through: through.get(r.via) ?? (r.via.startsWith('oauth:') ? 'A connected app (since removed)' : r.via === 'site' ? 'On the site' : 'A key (since removed)'),
    tool: r.tool, change: r.write, preview: r.preview, ok: r.ok, what: r.summary, error: r.error,
    listing: r.locationId ? title.get(r.locationId) ?? null : null, scanId: r.scanId, phoneSessions: r.sessions,
    canUndo: Boolean(r.undo) && r.ok && !r.undoneAt, undoneAt: r.undoneAt,
  }));
}
