import 'server-only';
import { db } from '@stakeout/db';
import { getSignedInUser } from './auth';
import { isAgent } from './acting';
import { researchResponse, researchScope } from './researchLibrary';

const session = () => ({ agent: isAgent(), getViewer: getSignedInUser });

export async function hasResearchLibrary(): Promise<boolean> {
  const scope = await researchScope(session());
  if (!scope) return false;
  const rows = await db.$queryRaw<{ available: boolean }[]>
    `SELECT EXISTS(SELECT 1 FROM "Kept" WHERE scope = ${scope} AND key = 'html') AS available`;
  return rows[0]?.available === true;
}

export function serveResearchLibrary(request: Request) {
  return researchResponse(request, session(), async (scope, key) => {
    const rows = await db.$queryRaw<{ value: string }[]>
      `SELECT value FROM "Kept" WHERE scope = ${scope} AND key = ${key} LIMIT 1`;
    return rows[0]?.value ?? null;
  });
}
