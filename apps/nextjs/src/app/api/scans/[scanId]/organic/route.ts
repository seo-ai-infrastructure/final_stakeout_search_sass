import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { organicForScan, organicPageFromUrl } from '@/lib/organicReport';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Reads existing website-result receipts. It never starts a search or spends a report credit. */
export async function GET(req: Request, c: { params: Promise<{ scanId: string }> }) {
  try {
    const me = await getAuthenticatedUser();
    const data = await organicForScan((await c.params).scanId, me, organicPageFromUrl(req.url));
    return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { return errorResponse(error); }
}
