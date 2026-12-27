import { keptHash } from './kept';
import { db } from '@stakeout/db';
import { addMerge, asScanned, clientKey, reportNames, type NamedListing, type ReportNames } from './clientNames';

/** Each account's merged client names: key of the name → name it joins. The lasting copy is in Postgres; Redis is the one that is read (see kept.ts). */
const kept = (userId: string) => keptHash('client-merges:' + userId, 'stakeout:client-merges:' + userId);

export async function clientMerges(userId: string): Promise<Record<string, string>> {
  return kept(userId).all().catch(() => ({}) as Record<string, string>);
}

export async function mergeClients(userId: string, from: string, into: string): Promise<boolean> {
  const next = addMerge(await clientMerges(userId), from, into);
  if (!next) return false;
  await kept(userId).set({ [clientKey(from)]: next[clientKey(from)] });
  return true;
}

export async function separateClient(userId: string, from: string): Promise<void> {
  await kept(userId).del(clientKey(from));
}

/** Every business name and Google ID on an account's scans: what its branches are told apart by. */
export function accountListings(userId: string): Promise<NamedListing[]> {
  return db.gridScan.findMany({ where: { userId }, distinct: ['targetBusiness', 'targetKgmid'], orderBy: { createdAt: 'desc' }, select: { targetBusiness: true, targetKgmid: true } });
}

/** How this account's reports name its businesses. Without the merges, a report still opens, under the names as scanned. */
export async function accountNames(userId: string): Promise<ReportNames> {
  try {
    const merges = await clientMerges(userId);
    return Object.keys(merges).length ? reportNames(await accountListings(userId), merges) : asScanned;
  } catch {
    return asScanned;
  }
}
