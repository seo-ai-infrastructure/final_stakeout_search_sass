import 'server-only';
import { db } from '@stakeout/db';
import { getAuthenticatedUser, teamSession } from './auth';
import { hasResearchLibrary } from './researchLibraryStore';
import { gbpOpen } from './gbpAccess';
import { canProspect } from './prospectAccess';
import type { NavigationProps } from './navigation';

type Account = Awaited<ReturnType<typeof getAuthenticatedUser>>;

/** Shared by the authenticated layout and the public header's read-only endpoint. */
export async function navigationForUser(user: Account): Promise<NavigationProps> {
  const profilesOpen = gbpOpen(user);
  const [prospecting, connected, team, researchLibrary] = await Promise.all([
    canProspect(user),
    profilesOpen && user.role !== 'ADMIN'
      ? Promise.all([
        db.googleConnection.count({ where: { userId: user.id } }),
        db.gbpAccount.count({ where: { userId: user.id } }),
      ]).then((counts) => counts.some((n) => n > 0)).catch(() => true)
      : Promise.resolve(true),
    teamSession().then((t) => t ? {
      email: t.member.email,
      owner: t.owner ? t.owner.name || t.owner.email : null,
      paused: t.paused,
    } : null).catch(() => null),
    user.role === 'ADMIN' ? hasResearchLibrary().catch(() => false) : Promise.resolve(false),
  ]);
  return {
    ...(researchLibrary ? { researchLibrary: true } : {}),
    isAdmin: user.role === 'ADMIN', prospecting, profilesOpen, connected,
    user: { email: user.email, name: user.name, creditBalance: user.creditBalance, team },
  };
}

/** Authentication and permission reads only: no subscription settlement or balance catch-up. */
export async function readNavigation(): Promise<NavigationProps | null> {
  try {
    return await navigationForUser(await getAuthenticatedUser());
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHORIZED') return null;
    throw error;
  }
}
