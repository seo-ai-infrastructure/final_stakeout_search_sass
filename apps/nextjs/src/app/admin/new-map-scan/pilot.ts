import 'server-only';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { canUse } from './plan';
import { workspace } from './workspace';

export async function pilot() {
  if (isAgent() || !process.env.PRIVATE_MAP_SCAN_PILOT) return null;
  const user = await getSignedInUser().catch(() => null);
  if (!user) return null;
  try {
    const config = JSON.parse(process.env.PRIVATE_MAP_SCAN_PILOT);
    if (canUse(config.owner, user, false)) return workspace();
  } catch {
    /* A missing or invalid owner configuration closes the old shortcut. */
  }
  return null;
}

export async function fromPilot(req: Request, handler: (req: Request) => Promise<Response>) {
  const data = await pilot();
  if (!data) return Response.json({ error: 'Not found' }, { status: 404 });
  const headers = new Headers(req.headers);
  headers.set('X-Scan-Workspace', data.key);
  return handler(new Request(req, { headers }));
}
