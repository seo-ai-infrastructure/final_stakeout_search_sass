import { requireServiceAccount, serviceErrorResponse, serviceResponse } from '@/lib/serviceAccess';
import { clientContext } from '@/lib/services';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** GET /api/services/context?client=…: the client's Google listing and its latest scan, for the order forms. */
export async function GET(req: Request) {
  try {
    const u = await requireServiceAccount();
    return serviceResponse(await clientContext(u, new URL(req.url).searchParams.get('client') ?? ''));
  } catch (e) {
    return serviceErrorResponse(e);
  }
}
