import { isNavigationProps, type NavigationProps } from './navigation';

export type NavigationSnapshot = NavigationProps | null | undefined;
type LoadNavigation = (signal: AbortSignal) => Promise<NavigationProps | null>;
const FRESH_FOR = 60_000;

export async function fetchNavigation(signal: AbortSignal): Promise<NavigationProps | null> {
  const response = await fetch('/api/navigation', { credentials: 'same-origin', cache: 'no-store', signal });
  if (!response.ok) throw new Error('Navigation unavailable');
  const data: { navigation?: unknown } = await response.json();
  if (data.navigation === null) return null;
  if (!isNavigationProps(data.navigation)) throw new Error('Invalid navigation response');
  return data.navigation;
}

/** Per-provider, memory-only state. A late request can never restore a prior signed-in account. */
export function createNavigationStore(load: LoadNavigation = fetchNavigation, now: () => number = Date.now) {
  let value: NavigationSnapshot;
  let checkedAt = 0;
  let revision = 0;
  let pending: Promise<NavigationProps | null> | null = null;
  let controller: AbortController | null = null;
  const listeners = new Set<() => void>();
  const emit = (next: NavigationSnapshot) => {
    value = next;
    listeners.forEach((listener) => listener());
  };
  const cancel = () => {
    revision++;
    controller?.abort();
    controller = null;
    pending = null;
  };
  return {
    getSnapshot: () => value,
    // Static HTML never contains an account from another request or browser.
    getServerSnapshot: (): NavigationSnapshot => undefined,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    seed(next: NavigationProps) {
      cancel();
      checkedAt = now();
      emit(next);
    },
    invalidate() {
      cancel();
      checkedAt = 0;
      emit(null);
    },
    refresh(force = false): Promise<NavigationProps | null> {
      if (pending) return pending;
      if (!force && value !== undefined && checkedAt > 0 && now() - checkedAt < FRESH_FOR) return Promise.resolve(value);
      const requestRevision = revision;
      const requestController = new AbortController();
      controller = requestController;
      const request = load(requestController.signal).then((next) => {
        if (requestRevision === revision) { checkedAt = now(); emit(next); }
        return next;
      }).catch(() => {
        if (requestRevision === revision) {
          checkedAt = now();
          // Network failures do not mean the verified cookie was revoked. Explicit anonymous
          // responses and session-change events clear the account; transient errors retain it.
          if (value === undefined) emit(null);
        }
        return value ?? null;
      }).finally(() => {
        if (requestRevision === revision) { pending = null; controller = null; }
      });
      pending = request;
      return request;
    },
  };
}
