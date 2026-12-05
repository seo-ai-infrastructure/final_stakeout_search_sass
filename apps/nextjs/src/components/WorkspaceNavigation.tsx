'use client';

import { useEffect } from 'react';
import type { NavigationProps } from '@/lib/navigation';
import { DashboardHeader } from './DashboardHeader';
import { useNavigationSnapshot, useNavigationStore } from './NavigationProvider';
import GlobalHeader from './marketing/GlobalHeader';

/** Seed the persistent header with the account already verified by the protected layout. */
export function WorkspaceNavigation({ initialNavigation }: { initialNavigation: NavigationProps }) {
  const store = useNavigationStore();
  const snapshot = useNavigationSnapshot();
  useEffect(() => { store.seed(initialNavigation); }, [initialNavigation, store]);
  const navigation = snapshot === undefined ? initialNavigation : snapshot;
  return navigation
    ? <DashboardHeader key={[navigation.user.email, navigation.user.team?.email, navigation.isAdmin].join(':')} {...navigation} />
    : <GlobalHeader />;
}
