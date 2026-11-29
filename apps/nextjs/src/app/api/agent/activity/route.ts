import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { isAgent, type ActingUser } from '@/lib/acting';
import { activity } from '@/lib/agentLog';
import { runTool } from '@/lib/agent';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** The activity page is read, and a change undone, by a person signed in on the site. */
async function person() {
  if (isAgent()) throw new InputError('Not available to agents.', 403);
  return getAuthenticatedUser();
}

/** GET /api/agent/activity?before=<ISO time>: what this account's agents did, newest first, 50 at a time. */
export async function GET(req: Request) {
  try {
    const u = await person();
    const b = new URL(req.url).searchParams.get('before');
    const before = b && !Number.isNaN(Date.parse(b)) ? new Date(b) : undefined;
    const rows = await activity(u.id, 50, before);
    return Response.json({ rows, more: rows.length === 50 });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/agent/activity { undo: id }: puts back one change an agent made (a description, hours, or a post). */
export async function POST(req: Request) {
  try {
    const u = await person();
    const id = ((await req.json().catch(() => ({}))) as { undo?: unknown }).undo;
    if (typeof id !== 'string') throw new InputError('Say which change to undo.');
    // Through the same door an agent uses, so the listing's own checks and its edit log apply.
    return Response.json(await runTool(u as unknown as ActingUser, 'undo_change', { id }, new URL(req.url).origin));
  } catch (e) {
    return errorResponse(e);
  }
}
