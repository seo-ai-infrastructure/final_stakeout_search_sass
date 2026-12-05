import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import { loginDestination } from '../apps/nextjs/src/lib/loginDestination';

const root = join(__dirname, '..');
const nativeRequire = createRequire(join(root, 'package.json'));
const secret = 'login-test-only-secret-00000000000000000000000000';

// Exercise the production page and session verifier with request/database IO replaced.
function moduleWith(path: string, dependencies: Record<string, unknown>): any {
  const filename = join(root, path);
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  const loaded = { exports: {} };
  const isolatedRequire = (id: string) => {
    if (Object.hasOwn(dependencies, id)) return dependencies[id];
    if (['node:crypto', 'node:util', 'react/jsx-runtime'].includes(id)) return nativeRequire(id);
    throw new Error('Unstubbed dependency: ' + id);
  };
  new Function('require', 'module', 'exports', 'process', output)(
    isolatedRequire, loaded, loaded.exports, { env: { AUTH_SECRET: secret } },
  );
  return loaded.exports;
}

class LoginRedirect extends Error {
  constructor(public destination: string) { super('redirect'); }
}

function token(expires: number) {
  const payload = `account-1.${expires}`;
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}

function loginHarness(cookie: string | undefined, options: { role?: string; dbError?: Error } = {}) {
  let reads = 0;
  const auth = moduleWith('apps/nextjs/src/lib/auth.ts', {
    'next/headers': { async cookies() { return { get: () => cookie ? { value: cookie } : undefined }; } },
    '@stakeout/db': { db: { user: { async findUnique() {
      reads++;
      if (options.dbError) throw options.dbError;
      return { id: 'account-1', role: options.role ?? 'AGENCY', teamOf: null };
    } } } },
    './acting': { acting: { getStore: () => null } },
    '@stakeout/core/grid': { InputError },
    '@stakeout/core/gbpPlans': { isAccountPlan: () => false, memberSeats: () => 0 },
  });
  const LoginForm = () => null;
  const page = moduleWith('apps/nextjs/src/app/login/page.tsx', {
    '@/lib/auth': auth,
    '@/lib/loginDestination': { loginDestination },
    './LoginForm': { __esModule: true, default: LoginForm },
    'next/navigation': { redirect(destination: string) { throw new LoginRedirect(destination); } },
  }).default;
  return { page, LoginForm, reads: () => reads };
}

test('login recognizes a valid signed session and redirects to its safe destination', async () => {
  const h = loginHarness(token(Math.floor(Date.now() / 1000) + 3600));
  await assert.rejects(h.page({ searchParams: Promise.resolve({ next: '/prospects?status=contacted' }) }),
    (error: unknown) => error instanceof LoginRedirect && error.destination === '/prospects?status=contacted');
  assert.equal(h.reads(), 1);
});

test('authenticated registration and verification-notice links still redirect without a form', async () => {
  for (const query of [{ mode: 'register' }, { verify: 'expired' }, { next: '//evil.example' }, { next: ['/services', '/prospects'] }]) {
    const h = loginHarness(token(Math.floor(Date.now() / 1000) + 3600));
    await assert.rejects(h.page({ searchParams: Promise.resolve(query) }),
      (error: unknown) => error instanceof LoginRedirect && error.destination === '/scans');
  }
});

test('missing, expired, and invalid sessions keep the guest form and do not query accounts', async () => {
  for (const cookie of [undefined, token(Math.floor(Date.now() / 1000) - 60), 'account-1.invalid.signature', token(Math.floor(Date.now() / 1000) + 3600) + 'x']) {
    const h = loginHarness(cookie);
    const form = await h.page({ searchParams: Promise.resolve({ mode: 'register', verify: 'expired', next: '/services' }) });
    assert.equal(form.type, h.LoginForm);
    assert.equal(h.reads(), 0);
  }
});

test('closed accounts keep the guest form while infrastructure failures remain errors', async () => {
  const cookie = token(Math.floor(Date.now() / 1000) + 3600);
  const closed = loginHarness(cookie, { role: 'BLOCKED' });
  assert.equal((await closed.page({ searchParams: Promise.resolve({}) })).type, closed.LoginForm);

  const dbError = new Error('Database temporarily unavailable');
  const unavailable = loginHarness(cookie, { dbError });
  await assert.rejects(unavailable.page({ searchParams: Promise.resolve({}) }), (error: unknown) => error === dbError);
});
