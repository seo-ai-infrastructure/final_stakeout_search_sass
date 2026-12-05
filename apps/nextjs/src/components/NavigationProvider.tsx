'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { createNavigationStore } from '@/lib/navigationClient';
import { NAVIGATION_SESSION_CHANNEL, NAVIGATION_SESSION_EVENT, navigationSessionSource, type NavigationSessionChange } from '@/lib/navigationSession';

type Store = ReturnType<typeof createNavigationStore>;
const NavigationContext = createContext<Store | null>(null);

/** Persistent client state only; adding this provider does not make public content dynamic. */
export function NavigationProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createNavigationStore());
  const pathname = usePathname();
  const previousPath = useRef(pathname);

  useEffect(() => {
    if (previousPath.current !== pathname && store.getSnapshot() !== undefined) void store.refresh(true);
    previousPath.current = pathname;
  }, [pathname, store]);

  useEffect(() => {
    const refresh = () => {
      if (store.getSnapshot() !== undefined) void store.refresh(true);
    };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    const sessionChanged = (change?: NavigationSessionChange) => {
      store.invalidate();
      if (change?.kind !== 'signed-out') void store.refresh(true);
    };
    const localChange = (event: Event) => sessionChanged((event as CustomEvent<NavigationSessionChange>).detail);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && store.getSnapshot() !== undefined) void store.refresh();
    }, 60_000);
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(NAVIGATION_SESSION_CHANNEL);
        channel.onmessage = (event: MessageEvent<NavigationSessionChange>) => {
          if (event.data?.source === navigationSessionSource()) return;
          if (event.data?.kind === 'changed' || event.data?.kind === 'signed-out') sessionChanged(event.data);
        };
      } catch { /* Route, focus and visibility checks remain available. */ }
    }
    window.addEventListener(NAVIGATION_SESSION_EVENT, localChange);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('balance-change', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(timer);
      channel?.close();
      window.removeEventListener(NAVIGATION_SESSION_EVENT, localChange);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('balance-change', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [store]);

  return <NavigationContext.Provider value={store}>{children}</NavigationContext.Provider>;
}

export function useNavigationStore() {
  const store = useContext(NavigationContext);
  if (!store) throw new Error('NavigationProvider is required.');
  return store;
}

export function useNavigationSnapshot() {
  const store = useNavigationStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}
