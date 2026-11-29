import { errorResponse } from '@/lib/api';
import { getProspect, prospector, updateProspect } from '@/lib/prospects';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** GET /api/prospects/<id>: one unlocked prospect, in full. */
export async function GET(_req: Request, c: { params: Promise<{ id: string }> }) {
  try {
    return Response.json(await getProspect(await prospector(), (await c.params).id));
  } catch (e) {
    return errorResponse(e);
  }
}

/** PATCH /api/prospects/<id> { status, notes, website, assumptions, recheck }: all free once unlocked. */
export async function PATCH(req: Request, c: { params: Promise<{ id: string }> }) {
  try {
    return Response.json(await updateProspect(await prospector(), (await c.params).id, (await req.json().catch(() => ({}))) as Record<string, unknown>));
  } catch (e) {
    return errorResponse(e);
  }
}
