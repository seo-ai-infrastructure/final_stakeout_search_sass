/** The verified account context needed to render navigation, without billing or report data. */
export type NavigationUser = {
  email: string;
  name?: string | null;
  creditBalance: number;
  team?: { email: string; owner: string | null; paused: boolean } | null;
};

export type NavigationProps = {
  isAdmin: boolean;
  researchLibrary?: boolean;
  prospecting: boolean;
  profilesOpen: boolean;
  connected: boolean;
  user: NavigationUser;
};

/** Reject an incomplete response rather than rendering a partially trusted account menu. */
export function isNavigationProps(value: unknown): value is NavigationProps {
  if (!value || typeof value !== 'object') return false;
  const n = value as Partial<NavigationProps>;
  return typeof n.isAdmin === 'boolean' && typeof n.prospecting === 'boolean'
    && typeof n.profilesOpen === 'boolean' && typeof n.connected === 'boolean'
    && Boolean(n.user && typeof n.user.email === 'string' && n.user.email
      && typeof n.user.creditBalance === 'number' && Number.isFinite(n.user.creditBalance));
}
