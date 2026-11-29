import { db } from '@stakeout/db';

/**
 * Who prospecting is open to. The admin account always; everyone once it is switched on, which is a
 * stored flag ("Kept": scope prospect-live, key all, value 1), so opening it needs no deploy.
 */
let seen: { at: number; live: boolean } | null = null;
export async function prospectingLive(): Promise<boolean> {
  if (seen && Date.now() - seen.at < 30000) return seen.live;
  const live = await db.$queryRaw<{ value: string }[]>`SELECT value FROM "Kept" WHERE scope = 'prospect-live' AND key = 'all'`.then((r) => r[0]?.value === '1').catch(() => false);
  seen = { at: Date.now(), live };
  return live;
}
export const canProspect = async (u: { role: string }) => u.role === 'ADMIN' || (await prospectingLive());
