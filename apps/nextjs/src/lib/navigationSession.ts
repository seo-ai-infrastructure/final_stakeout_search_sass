export const NAVIGATION_SESSION_EVENT = 'stakeout:navigation-session';
export const NAVIGATION_SESSION_CHANNEL = 'stakeout-navigation-session';
export type NavigationSessionChange = { kind: 'changed' | 'signed-out'; source: string };
let source: string | undefined;

/** A random document identifier, never an account identifier or a saved session. */
export function navigationSessionSource() {
  return source ??= typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID() : Math.random().toString(36).slice(2);
}

/** Call after a verified login/logout response. It carries no user or credential data. */
export function notifyNavigationSessionChanged(kind: NavigationSessionChange['kind'] = 'changed'): void {
  if (typeof window === 'undefined') return;
  const detail: NavigationSessionChange = { kind, source: navigationSessionSource() };
  window.dispatchEvent(new CustomEvent<NavigationSessionChange>(NAVIGATION_SESSION_EVENT, { detail }));
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(NAVIGATION_SESSION_CHANNEL);
      channel.postMessage(detail);
      channel.close();
    } catch { /* Focus and route changes also revalidate the verified session. */ }
  }
}
