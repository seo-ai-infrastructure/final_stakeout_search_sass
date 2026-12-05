'use client';

import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useNavigationSnapshot, useNavigationStore } from './NavigationProvider';

// Guest pages do not download the workspace's account menus and tools until they are needed.
const WorkspaceHeader = lazy(() => import('./DashboardHeader').then((module) => ({ default: module.DashboardHeader })));

/** Replace the supplied guest header in place, including headers preserved from static articles. */
export function SessionAwareHeader({ children }: { children: ReactNode }) {
  const store = useNavigationStore();
  const navigation = useNavigationSnapshot();
  useEffect(() => { void store.refresh(); }, [store]);
  if (!navigation) return <>{children}</>;
  const accountKey = [navigation.user.email, navigation.user.team?.email, navigation.isAdmin].join(':');
  return <Suspense fallback={children}><WorkspaceHeader key={accountKey} {...navigation} publicNavigation /></Suspense>;
}
