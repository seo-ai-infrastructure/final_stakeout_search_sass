import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigationStore, fetchNavigation } from '../apps/nextjs/src/lib/navigationClient';
import type { NavigationProps } from '../apps/nextjs/src/lib/navigation';

const account = (email: string): NavigationProps => ({
  isAdmin: false, prospecting: true, profilesOpen: true, connected: false,
  user: { email, name: email, creditBalance: 25 },
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('concurrent headers share one read and fresh account state remains in memory', async () => {
  const response = deferred<NavigationProps | null>();
  let calls = 0, clock = 1_000;
  const store = createNavigationStore(() => { calls++; return response.promise; }, () => clock);
  assert.equal(store.getServerSnapshot(), undefined);
  assert.equal(store.getSnapshot(), undefined);
  const first = store.refresh();
  assert.equal(store.refresh(true), first);
  assert.equal(calls, 1);
  response.resolve(account('first@example.com'));
  await first;
  await store.refresh();
  assert.equal(calls, 1);
  assert.equal(store.getSnapshot()?.user.email, 'first@example.com');
  assert.equal(store.getServerSnapshot(), undefined, 'server rendering never serializes browser state');
  clock += 60_001;
  await store.refresh();
  assert.equal(calls, 2);
});

test('logout immediately clears navigation and a late account response cannot restore it', async () => {
  const response = deferred<NavigationProps | null>();
  let signal: AbortSignal | undefined;
  const store = createNavigationStore((s) => { signal = s; return response.promise; });
  store.seed(account('old@example.com'));
  const request = store.refresh(true);
  store.invalidate();
  assert.equal(store.getSnapshot(), null);
  assert.equal(signal?.aborted, true);
  response.resolve(account('old@example.com'));
  await request;
  assert.equal(store.getSnapshot(), null);
});

test('logging into another account cannot inherit the previous account response or permissions', async () => {
  const old = deferred<NavigationProps | null>();
  const newer = deferred<NavigationProps | null>();
  let calls = 0;
  const store = createNavigationStore(() => ++calls === 1 ? old.promise : newer.promise);
  const before = store.refresh();
  store.invalidate();
  const after = store.refresh(true);
  newer.resolve(account('new@example.com'));
  await after;
  old.resolve({ ...account('old-admin@example.com'), isAdmin: true });
  await before;
  assert.equal(store.getSnapshot()?.user.email, 'new@example.com');
  assert.equal(store.getSnapshot()?.isAdmin, false);
});

test('a protected layout seed supersedes an anonymous request already in flight', async () => {
  const response = deferred<NavigationProps | null>();
  const store = createNavigationStore(() => response.promise);
  const request = store.refresh();
  store.seed(account('verified@example.com'));
  response.resolve(null);
  await request;
  assert.equal(store.getSnapshot()?.user.email, 'verified@example.com');
});

test('explicit session expiry clears navigation while transient revalidation failures retain it', async () => {
  let fail = false;
  const store = createNavigationStore(async () => {
    if (fail) throw new Error('offline');
    return null;
  });
  store.seed(account('expired@example.com'));
  await store.refresh(true);
  assert.equal(store.getSnapshot(), null);
  store.seed(account('previous@example.com'));
  fail = true;
  await store.refresh(true);
  assert.equal(store.getSnapshot()?.user.email, 'previous@example.com');
  store.invalidate();
  await store.refresh(true);
  assert.equal(store.getSnapshot(), null, 'an unavailable response never resurrects a signed-out account');
});

test('the public navigation request uses only its read-only endpoint and bypasses HTTP caching', async (t) => {
  const seen: { input: unknown; options?: RequestInit }[] = [];
  const stub = t.mock.method(globalThis, 'fetch', async (input: unknown, options?: RequestInit) => {
    seen.push({ input, options });
    return Response.json({ navigation: account('verified@example.com') });
  });
  const signal = new AbortController().signal;
  assert.equal((await fetchNavigation(signal))?.user.email, 'verified@example.com');
  assert.equal(seen[0].input, '/api/navigation');
  assert.equal(seen[0].options?.cache, 'no-store');
  assert.equal(seen[0].options?.credentials, 'same-origin');
  assert.equal(seen[0].options?.signal, signal);
  stub.mock.mockImplementation(async () => Response.json({ navigation: { isAdmin: true } }));
  await assert.rejects(fetchNavigation(signal), /Invalid navigation response/);
  stub.mock.mockImplementation(async () => Response.json({ navigation: null }, { status: 503 }));
  await assert.rejects(fetchNavigation(signal), /Navigation unavailable/);
  const store = createNavigationStore(fetchNavigation);
  store.seed(account('still-verified@example.com'));
  await store.refresh(true);
  assert.equal(store.getSnapshot()?.user.email, 'still-verified@example.com');
  stub.mock.mockImplementation(async () => Response.json({ navigation: null }));
  await store.refresh(true);
  assert.equal(store.getSnapshot(), null);
});
