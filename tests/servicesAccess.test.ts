import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import * as catalog from '../apps/nextjs/src/lib/serviceCatalog';
import * as serviceDetails from '../apps/nextjs/src/lib/serviceDetails';
import * as conversationScanPath from '../apps/nextjs/src/lib/conversationScanPath';
import * as brandHost from '../packages/core/brandHost';

// Run the production code with all database, account and payment IO replaced.
const root = join(__dirname, '..');
const nativeRequire = createRequire(join(root, 'package.json'));
function moduleWith<T = any>(path: string, dependencies: Record<string, unknown>): T {
  const filename = join(root, path);
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  const loaded = { exports: {} };
  const isolatedRequire = (id: string) => {
    if (Object.prototype.hasOwnProperty.call(dependencies, id)) return dependencies[id];
    if (id === 'node:crypto' || id === 'crypto') return nativeRequire(id);
    throw new Error('Unstubbed dependency: ' + id);
  };
  new Function('require', 'module', 'exports', output)(isolatedRequire, loaded, loaded.exports);
  return loaded.exports as T;
}

function catalogWithRestored(restored: catalog.ServiceType[] = []) {
  // Restoration tests use the real availability helper with an isolated copy of its flags.
  const localCatalog = restored.length ? moduleWith<typeof catalog>('apps/nextjs/src/lib/serviceCatalog.ts', { '@stakeout/core/grid': { InputError } }) : catalog;
  for (const type of restored) localCatalog.SERVICE_AVAILABILITY[type] = true;
  return localCatalog;
}

const account = { id: 'agency-owner', email: 'owner@example.com', role: 'AGENCY', creditBalance: 0 };
const admin = { ...account, id: 'admin', role: 'ADMIN' };
const origin = 'https://www.stakeoutsearch.com';
const apiErrors = {
  errorResponse(e: any) {
    return Response.json({ error: e.message === 'UNAUTHORIZED' ? 'Sign in required.' : e.message }, { status: e.message === 'UNAUTHORIZED' ? 401 : e.status ?? 503 });
  },
};
const isStatus = (status: number) => (e: unknown) => e instanceof InputError && e.status === status;

function routeHarness(user: typeof account | null = account, authError?: Error, team: 'none' | 'active' | 'paused' = 'none') {
  const calls: { name: string; args: any[] }[] = [];
  let authCalls = 0;
  let ownerChecks = 0;
  const access = moduleWith('apps/nextjs/src/lib/serviceAccess.ts', {
    './auth': { async getAuthenticatedUser() { authCalls++; if (authError) throw authError; if (!user) throw new Error('UNAUTHORIZED'); return user; } },
    './api': apiErrors,
    './serviceCatalog': catalog,
  });
  const record = (name: string, result: unknown) => async (...args: any[]) => { calls.push({ name, args }); return result; };
  const services = {
    SERVICES: catalog.SERVICES,
    clientsFor: record('clients', [{ id: 'own-client', name: 'Account client' }]),
    ordersFor: record('orders', [{ id: 'own-order', client: 'Account client', canManageBilling: true }]),
    startService: record('checkout', { url: 'https://checkout.example/session' }),
    clientContext: record('context', { client: { id: 'own-client', name: 'Account client' } }),
    updateOrder: record('update', undefined),
    serviceBillingAction: record('billing', { ok: true }),
    confirmService: record('confirm', { status: 'intake_submitted', clientName: 'Account client', bookingUrl: catalog.CONSULT_BOOKING_URL }),
  };
  const deps = {
    '@/lib/serviceAccess': access,
    '@/lib/services': services,
    '@/lib/serviceCatalog': catalog,
    '@/lib/auth': {
      async teamSession() { return team === 'none' ? null : { member: { id: 'member' }, owner: team === 'active' ? account : null, paused: team === 'paused' }; },
      async assertAccountOwner() { ownerChecks++; if (team === 'active') throw new InputError('Only the account owner can do that. Ask them to make the change.', 403); },
    },
    '@/lib/stripe': { stripeConfigured: () => true },
    '@/lib/metaCapi': { metaCheckoutContext: () => ({}) },
    '@stakeout/core/grid': { InputError },
  };
  return {
    access, calls, authCalls: () => authCalls, ownerChecks: () => ownerChecks,
    catalog: moduleWith('apps/nextjs/src/app/api/services/route.ts', deps),
    context: moduleWith('apps/nextjs/src/app/api/services/context/route.ts', deps),
    orders: moduleWith('apps/nextjs/src/app/api/services/orders/[id]/route.ts', deps),
    confirm: moduleWith('apps/nextjs/src/app/api/services/confirm/route.ts', deps),
    billing: moduleWith('apps/nextjs/src/app/api/services/orders/[id]/billing/route.ts', deps),
  };
}

const request = (path: string, method = 'GET', body?: unknown) => new Request(origin + path, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
const privateResponse = (response: Response) => {
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('vary'), 'Cookie, Authorization');
};

test('services APIs: every catalog, context, checkout, update and confirmation route rejects anonymous access before IO', async () => {
  const h = routeHarness(null);
  const responses: Response[] = [
    await h.catalog.GET(),
    await h.catalog.POST(request('/api/services?preview=true', 'POST', { client: 'manual:apple_maps', service: 'apple_maps', intake: { business: 'New Plumbing', address: '123 Main Street', phone: '8635550100', category: 'Plumber' } })),
    await h.context.GET(request('/api/services/context?client=foreign-client&preview=true')),
    await h.orders.PATCH(request('/api/services/orders/foreign-order', 'PATCH', { status: 'completed' }), { params: Promise.resolve({ id: 'foreign-order' }) }),
    await h.confirm.POST(request('/api/services/confirm', 'POST', { session: 'cs_others_checkout' })),
    await h.billing.POST(request('/api/services/orders/foreign-order/billing', 'POST', { action: 'cancel' }), { params: Promise.resolve({ id: 'foreign-order' }) }),
  ];
  assert.equal(h.authCalls(), responses.length);
  for (const response of responses) {
    assert.equal(response.status, 401);
    privateResponse(response);
    const text = await response.text();
    assert.doesNotMatch(text, /Account client|own-order|consultation|29700|checkout\.example/);
  }
  assert.deepEqual(h.calls, []);
});

test('services access: free signed-in accounts are allowed and keep the existing agency/agent account scope', async () => {
  const h = routeHarness(account);
  const response = await h.catalog.GET();
  assert.equal(response.status, 200);
  privateResponse(response);
  const data = await response.json();
  assert.deepEqual(data.services.map((s: any) => s.type), ['traffic_boost', 'aio_package', 'consultation']);
  assert.equal(data.admin, false);
  assert.deepEqual(h.calls.map((c) => c.name).sort(), ['clients', 'orders']);
  assert.ok(h.calls.every((c) => c.args[0] === account), 'do not substitute a new identity or demand an active subscription');
  assert.equal(await h.access.requireServiceAccount(), account);
  const blocked = routeHarness({ ...account, role: 'BLOCKED' });
  assert.equal((await blocked.catalog.GET()).status, 403);
  assert.equal(blocked.calls.length, 0);
});

test('services APIs: authentication failures do not leak a catalog and successful mutations remain private', async () => {
  const unavailable = routeHarness(account, new Error('authentication unavailable'));
  const failed = await unavailable.catalog.GET();
  assert.equal(failed.status, 503);
  privateResponse(failed);
  assert.equal(unavailable.calls.length, 0);
  const h = routeHarness();
  const checkout = await h.catalog.POST(request('/api/services', 'POST', { client: 'own-client', items: [] }));
  assert.equal(checkout.status, 200);
  privateResponse(checkout);
  assert.equal(h.calls[0].args[0], account);
  const context = await h.context.GET(request('/api/services/context?client=own-client'));
  privateResponse(context);
  assert.equal(h.calls.find((c) => c.name === 'context')!.args[1], 'own-client');
  const confirmation = await h.confirm.POST(request('/api/services/confirm', 'POST', { session: 'cs_test_123' }));
  privateResponse(confirmation);
  assert.equal((await confirmation.json()).bookingUrl, catalog.CONSULT_BOOKING_URL);
  assert.deepEqual(h.calls.find((c) => c.name === 'confirm')!.args, ['cs_test_123', account.id]);
  privateResponse(await h.billing.POST(request('/api/services/orders/own-order/billing', 'POST', { action: 'cancel' }), { params: Promise.resolve({ id: 'own-order' }) }));
  assert.deepEqual(h.calls.find((c) => c.name === 'billing')!.args, [account, 'own-order', 'cancel', origin]);
  const staff = routeHarness(admin);
  privateResponse(await staff.orders.PATCH(request('/api/services/orders/own-order', 'PATCH', { status: 'live' }), { params: Promise.resolve({ id: 'own-order' }) }));
  assert.equal(staff.calls[0].args[0], admin);
});

test('partner billing permissions: active team members cannot start or manage the owner’s recurring billing', async () => {
  const member = routeHarness(account, undefined, 'active');
  const response = await member.catalog.GET();
  const data = await response.json();
  assert.equal(data.canManageBilling, false);
  assert.ok(data.orders.every((order: any) => order.canManageBilling === false));
  for (const body of [{ service: 'traffic_boost', option: 'local_pack', billing: 'monthly' }, { items: [{ service: 'aio_package', option: 'full_stack', billing: 'monthly' }] }]) {
    const denied = await member.catalog.POST(request('/api/services', 'POST', body));
    assert.equal(denied.status, 403); privateResponse(denied);
  }
  for (const action of ['cancel', 'portal']) {
    const denied = await member.billing.POST(request('/api/services/orders/own-order/billing', 'POST', { action }), { params: Promise.resolve({ id: 'own-order' }) });
    assert.equal(denied.status, 403); privateResponse(denied);
  }
  assert.equal(member.calls.some(call => call.name === 'checkout' || call.name === 'billing'), false);
  assert.equal(member.ownerChecks(), 4);
  const allowed = routeHarness(account, undefined, 'active');
  assert.equal((await allowed.catalog.POST(request('/api/services', 'POST', { service: 'traffic_boost', option: 'local_pack', billing: 'one_time' }))).status, 200);
  assert.equal((await allowed.billing.POST(request('/api/services/orders/own-order/billing', 'POST', { action: 'cancel_checkout' }), { params: Promise.resolve({ id: 'own-order' }) })).status, 200);
  assert.equal(allowed.ownerChecks(), 0, 'existing one-time purchasing and unpaid-checkout cleanup permissions stay intact');
  for (const team of ['none', 'paused'] as const) {
    const owner = routeHarness(account, undefined, team);
    assert.equal((await (await owner.catalog.GET()).json()).canManageBilling, true);
    assert.equal((await owner.catalog.POST(request('/api/services', 'POST', { service: 'traffic_boost', option: 'local_pack', billing: 'monthly' }))).status, 200);
    assert.equal(owner.ownerChecks(), 1);
  }
});

test('services layout: the catalog and all detail pages require authentication with an internal return route', async () => {
  const h = routeHarness(null);
  const children = { catalogOrDetailPage: true };
  const redirect = (url: string): never => { throw Object.assign(new Error('redirect'), { url }); };
  const layout = moduleWith('apps/nextjs/src/app/(dashboard)/services/layout.tsx', {
    '@/lib/serviceAccess': h.access,
    'next/navigation': { redirect },
  });
  await assert.rejects(layout.default({ children }), (e: any) => e.url === '/login?next=%2Fservices');
  assert.equal(h.authCalls(), 1);
  assert.equal(layout.dynamic, 'force-dynamic');
  assert.equal(layout.metadata.robots.index, false);
  const outage = moduleWith('apps/nextjs/src/app/(dashboard)/services/layout.tsx', {
    '@/lib/serviceAccess': routeHarness(account, new Error('auth outage')).access,
    'next/navigation': { redirect },
  });
  await assert.rejects(outage.default({ children }), /auth outage/);
  const signedIn = moduleWith('apps/nextjs/src/app/(dashboard)/services/layout.tsx', {
    '@/lib/serviceAccess': routeHarness(account).access,
    'next/navigation': { redirect },
  });
  assert.equal(await signedIn.default({ children }), children, 'a free account can read every service page');
});

function detailRouteHarness(user: typeof account | null = account, restored: catalog.ServiceType[] = [], authError?: Error) {
  const access = routeHarness(user, authError);
  const localCatalog = catalogWithRestored(restored);
  const actions: string[] = [];
  const Detail = () => null;
  const route = moduleWith('apps/nextjs/src/app/(dashboard)/services/[slug]/page.tsx', {
    'react/jsx-runtime': { jsx: (type: unknown, props: unknown) => ({ type, props }) },
    'next/navigation': {
      redirect: (url: string): never => { throw Object.assign(new Error('redirect'), { url }); },
      notFound: (): never => { throw Object.assign(new Error('not found'), { kind: 'not-found' }); },
    },
    '@/components/WhiteLabelServiceDetail': Detail,
    '@/lib/serviceAccess': { async requireServiceAccount() { actions.push('auth'); return access.access.requireServiceAccount(); } },
    '@/lib/serviceCatalog': { ...localCatalog, isServiceAvailable(type: catalog.ServiceType) { actions.push('availability'); return localCatalog.isServiceAvailable(type); } },
    '@/lib/serviceDetails': { ...serviceDetails, serviceDetailBySlug(slug: string) { actions.push('detail'); return serviceDetails.serviceDetailBySlug(slug); } },
  });
  return { actions, access, Detail, render: (slug: string) => route.default({ params: Promise.resolve({ slug }) }) };
}

const hiddenDetailSlugs = ['apple-maps-listing', 'local-authority-citations'];
const legacyDetailSlugs = ['google-ads-ctr', 'multi-platform-ai-recommendation-sprint', 'ai-search-visibility'];

test('services detail routes: current and legacy hidden links return signed-in buyers to the catalog', async () => {
  for (const slug of hiddenDetailSlugs) {
    const h = detailRouteHarness();
    await assert.rejects(h.render(slug), (e: any) => e.url === '/services');
    assert.equal(h.actions[0], 'auth');
    assert.equal(h.access.authCalls(), 1);
  }
});

test('services detail routes: authenticate before inspecting hidden, legacy, or unknown products', async () => {
  for (const slug of [...hiddenDetailSlugs, ...legacyDetailSlugs, 'unknown-service']) {
    const h = detailRouteHarness(null);
    await assert.rejects(h.render(slug), (e: any) => e.url === '/login?next=' + encodeURIComponent('/services/' + slug));
    assert.deepEqual(h.actions, ['auth'], 'anonymous users never reach service lookup or availability checks');
  }
  const blocked = detailRouteHarness({ ...account, role: 'BLOCKED' });
  await assert.rejects(blocked.render('apple-maps-listing'), isStatus(403));
  assert.deepEqual(blocked.actions, ['auth']);
  const outage = detailRouteHarness(account, [], new Error('auth outage'));
  await assert.rejects(outage.render('ai-search-visibility'), /auth outage/);
  assert.deepEqual(outage.actions, ['auth'], 'auth failures must not become a public availability redirect');
});

test('services detail routes: partner pages render, old links redirect, and unknown products stay notFound', async () => {
  for (const slug of ['local-pack-demand-engine', 'full-stack-ai-visibility', 'consultation']) {
    const h = detailRouteHarness();
    const rendered = await h.render(slug);
    assert.equal(rendered.type, h.Detail);
    assert.equal(rendered.props.detail, serviceDetails.serviceDetailBySlug(slug));
    assert.equal(h.actions[0], 'auth');
  }
  const unknown = detailRouteHarness();
  await assert.rejects(unknown.render('unknown-service'), (e: any) => e.kind === 'not-found');
  assert.equal(unknown.actions[0], 'auth');
  for (const slug of legacyDetailSlugs) {
    const legacy = detailRouteHarness();
    await assert.rejects(legacy.render(slug), (e: any) => e.url === '/services/' + (slug === 'google-ads-ctr' ? 'local-pack-demand-engine' : 'full-stack-ai-visibility'));
  }
  const restored = detailRouteHarness(account, ['apple_maps']);
  assert.equal((await restored.render('apple-maps-listing')).props.detail.service, 'apple_maps');
  assert.equal(catalog.isServiceAvailable('apple_maps'), false, 'the test keeps production availability unchanged');
});

test('services middleware: anonymous page and private preview requests go to login without an external return URL', () => {
  const next = { kind: 'next' };
  const middleware = moduleWith('apps/nextjs/src/middleware.ts', {
    'next/server': { NextResponse: Object.assign(class extends Response {}, { next: () => next, redirect: (url: URL) => ({ kind: 'redirect', url: url.toString() }) }) },
    '@stakeout/core/brandHost': brandHost,
    './lib/conversationScanPath': conversationScanPath,
  });
  const req = (path: string, cookie?: string) => ({ url: origin + path, nextUrl: new URL(origin + path), headers: new Headers({ host: 'www.stakeoutsearch.com' }), cookies: { get: () => cookie ? { value: cookie } : undefined } });
  for (const path of ['/services', '/services?preview=true', '/services?next=https://other.example', '/services/google-ads-ctr?preview=true', ...hiddenDetailSlugs.map((slug) => '/services/' + slug)]) {
    const response = middleware.middleware(req(path));
    assert.equal(response.kind, 'redirect');
    const destination = new URL(response.url);
    assert.equal(destination.origin, origin);
    assert.equal(destination.pathname, '/login');
    assert.equal(destination.searchParams.get('next'), new URL(origin + path).pathname);
  }
  assert.equal(middleware.middleware(req('/services', 'signed.session.cookie')), next, 'real session validation still happens on the server');
  assert.equal(middleware.middleware(req('/api/services')), next, 'APIs retain their JSON 401 response');
  assert.equal(middleware.middleware(req('/api/webhooks/stripe')), next, 'provider callbacks retain their signature-based authentication');
});

function serviceHarness(notify = false, restored: catalog.ServiceType[] = []) {
  const serviceCatalog = catalogWithRestored(restored);
  const queries: { name: string; args: any }[] = [], payments: any[][] = [], emails: any[][] = [];
  const paymentOverrides: Record<string, unknown> = {};
  const ownerOrder: any = { id: 'order-a', userId: account.id, locationId: 'scan:Own Plumbing', checkoutId: 'cs_test_owner', stripeRef: 'cs_test_owner', status: 'awaiting_payment', cents: 19700, clientName: 'Own Plumbing', serviceType: 'citation_sync', intake: {}, createdAt: new Date(), updatedAt: new Date(), deliverableUrl: null };
  const foreignOrder = { ...ownerOrder, id: 'order-b', userId: 'other-agency', checkoutId: 'cs_test_other', clientName: 'Other Plumbing', status: 'completed' };
  const rows: any[] = [ownerOrder, foreignOrder];
  const sessions = new Map<string, any>(), subscriptions = new Map<string, any>(), invoices = new Map<string, any>(), idempotency = new Map<string, any>();
  const provider: { autoPay: boolean; failBeforeCreate?: boolean; failAfterCreate?: boolean; beforeCheckoutReturn?: (session: any) => Promise<void>; beforeSubscriptionReturn?: (sub: any) => Promise<void> } = { autoPay: true };
  let sequence = 0, revision = 0, transaction = Promise.resolve();
  const copy = <T,>(value: T): T => structuredClone(value);
  function matches(row: any, where: any): boolean {
    if (where.OR && !where.OR.some((choice: any) => matches(row, choice))) return false;
    return Object.entries(where).every(([key, value]: [string, any]) => {
      if (key === 'OR' || value === undefined) return true;
      if (key === 'intake' && value.path) return JSON.stringify(value.path.reduce((v: any, field: string) => v?.[field], row.intake)) === JSON.stringify(value.equals);
      if (value instanceof Date) return row[key]?.getTime() === value.getTime();
      if (value && typeof value === 'object') {
        if ('equals' in value) return JSON.stringify(row[key]) === JSON.stringify(value.equals);
        if (value.in) return value.in.includes(row[key]);
        if (value.not !== undefined) return row[key] !== value.not;
        if (value.startsWith !== undefined) return row[key]?.startsWith(value.startsWith);
      }
      return row[key] === value;
    });
  }
  function created(data: any) {
    assert.equal(rows.some(r => r.checkoutId === data.checkoutId), false, 'unique checkout IDs are enforced');
    const row = { ...copy(data), status: 'awaiting_payment', createdAt: new Date(), updatedAt: new Date(Date.now() + ++revision), deliverableUrl: null };
    rows.push(row); return copy(row);
  }
  function paySession(id: string, creditFunded = false) {
    const session = sessions.get(id)!;
    session.status = 'complete'; session.payment_status = creditFunded ? 'no_payment_required' : 'paid';
    if (session.mode === 'subscription') {
      const subId = 'sub_' + id, itemId = 'si_' + id, end = Math.floor(Date.now() / 1000) + 30 * 86400;
      const invoice = { id: 'in_' + id, status: 'paid', currency: 'usd', amount_paid: creditFunded ? 0 : session.amount_subtotal, lines: { data: [{ subscription_item: itemId, period: { end } }] } };
      invoices.set(invoice.id, invoice);
      subscriptions.set(subId, { id: subId, status: 'active', customer: session.customer, metadata: copy(session.metadata), cancel_at_period_end: false, latest_invoice: invoice, items: { data: [{ id: itemId, quantity: 1, current_period_start: end - 30 * 86400, current_period_end: end, price: { unit_amount: session.amount_subtotal, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } } }] } });
      session.subscription = subId;
    }
    return session;
  }
  const db: any = {
    async $queryRaw(parts: TemplateStringsArray) { assert.match(parts.join(''), /pg_advisory_xact_lock/); queries.push({ name: 'lock', args: parts }); return [{ locked: 1 }]; },
    async $transaction(work: (tx: any) => Promise<unknown>) {
      const before = transaction; let release!: () => void;
      transaction = new Promise<void>(resolve => { release = resolve; });
      await before;
      try { return await work(db); } finally { release(); }
    },
    gridScan: {
      async findMany(args: any) { queries.push({ name: 'scans', args }); return [{ targetBusiness: 'Own Plumbing', targetPlaceId: 'own-place' }]; },
      async findFirst(args: any) { queries.push({ name: 'latest', args }); return null; },
    },
    gbpSub: { async findUnique() { return null; } }, creditSub: { async findUnique() { return null; } },
    serviceOrder: {
      async findUnique(args: any) { queries.push({ name: 'order', args }); return copy(rows.find(r => matches(r, args.where)) ?? null); },
      async findUniqueOrThrow(args: any) { return copy(rows.find(r => matches(r, args.where))!); },
      async findFirst(args: any) { return copy(rows.find(r => matches(r, args.where)) ?? null); },
      async findMany(args: any) {
        queries.push({ name: 'orders', args });
        return copy(rows.filter(r => matches(r, args.where)));
      },
      async updateMany(args: any) { queries.push({ name: 'move', args: copy(args) }); const row = rows.find(r => matches(r, args.where)); if (!row) return { count: 0 }; Object.assign(row, copy(args.data), { updatedAt: new Date(Date.now() + ++revision) }); return { count: 1 }; },
      async update(args: any) { queries.push({ name: 'update', args: copy(args) }); const row = rows.find(r => matches(r, args.where))!; Object.assign(row, copy(args.data), { updatedAt: new Date(Date.now() + ++revision) }); return copy(row); },
      async create(args: any) { queries.push({ name: 'create', args: { data: [copy(args.data)] } }); return created(args.data); },
      async createMany(args: any) { queries.push({ name: 'create', args: copy(args) }); args.data.forEach(created); return { count: args.data.length }; },
    },
    user: { async findMany() { return [{ id: account.id, email: account.email }, { id: 'other-agency', email: 'other@example.com' }]; }, async findUnique() { return { email: account.email }; } },
  };
  const services = moduleWith('apps/nextjs/src/lib/services.ts', {
    '@stakeout/db': { db }, '@stakeout/core/grid': { InputError },
    '@stakeout/core/citeSites': { getListed: () => ({ act: [], others: [] }) },
    '@stakeout/core/gbp': { weekOf: () => [] },
    './postproxy': { postproxyConfigured: () => false },
    './gbpAdmin': { readLocation: async () => { throw new Error('No external listing access expected.'); } },
    './gbpExtras': { get: async () => { throw new Error('No external listing access expected.'); } },
    './stripe': { async stripe(...args: any[]) {
      payments.push(args);
      const [path, method = 'GET', body, key] = args;
      const parsed = new URL(path, 'https://stripe.example');
      if (path === '/checkout/sessions' && method === 'POST') {
        if (provider.failBeforeCreate) { provider.failBeforeCreate = false; throw new Error('network before creation'); }
        if (key && idempotency.has(key)) return copy(idempotency.get(key));
        const id = ++sequence === 1 ? 'cs_test_new' : 'cs_test_new_' + sequence;
        const made = { id, url: 'https://checkout.example/new', created: Math.floor(Date.now() / 1000), status: 'open', payment_status: 'unpaid', mode: body.mode, amount_subtotal: body.line_items.reduce((sum: number, item: any) => sum + item.quantity * item.price_data.unit_amount, 0), currency: 'usd', customer: body.customer ?? 'cus_partner', client_reference_id: body.client_reference_id, metadata: copy(body.metadata), subscription: null };
        sessions.set(id, made);
        if (provider.autoPay) paySession(id);
        if (key) idempotency.set(key, copy(made));
        if (provider.failAfterCreate) { provider.failAfterCreate = false; throw new Error('network after creation'); }
        if (provider.beforeCheckoutReturn) { const hook = provider.beforeCheckoutReturn; provider.beforeCheckoutReturn = undefined; await hook(copy(made)); }
        return copy(made);
      }
      if (parsed.pathname === '/checkout/sessions' && method === 'GET') return { data: [...sessions.values()].filter(s => s.created >= Number(parsed.searchParams.get('created[gte]') ?? 0) && s.created <= Number(parsed.searchParams.get('created[lte]') ?? Infinity)).map(copy), has_more: false };
      if (parsed.pathname.startsWith('/checkout/sessions/') && parsed.pathname.endsWith('/expire')) {
        const session = sessions.get(parsed.pathname.split('/')[3])!;
        if (session.status !== 'open') throw new InputError('Checkout is not open.', 409);
        session.status = 'expired'; return copy(session);
      }
      if (parsed.pathname.startsWith('/subscriptions/')) {
        const sub = subscriptions.get(parsed.pathname.split('/').pop()!)!;
        assert.ok(sub, 'subscription fixture exists');
        if (method === 'POST') Object.assign(sub, copy(body));
        const read = copy(sub);
        if (provider.beforeSubscriptionReturn) { const hook = provider.beforeSubscriptionReturn; provider.beforeSubscriptionReturn = undefined; await hook(read); }
        return read;
      }
      if (parsed.pathname.startsWith('/invoices/')) return copy(invoices.get(parsed.pathname.split('/').pop()!));
      if (path === '/billing_portal/sessions') return { url: 'https://billing.stripe.com/p/session/example' };
      const id = parsed.pathname.split('/').pop()!;
      if (sessions.has(id)) return { ...copy(sessions.get(id)), ...paymentOverrides };
      const order = rows.find((r) => r.checkoutId === id)!;
      const total = rows.filter((r) => r.checkoutId === id || r.checkoutId.startsWith(id + '#')).reduce((sum, r) => sum + r.cents, 0);
      return { id, status: 'complete', payment_status: 'paid', currency: 'usd', amount_subtotal: total, client_reference_id: order.userId, metadata: { kind: 'service', orderId: order.id, userId: order.userId }, ...paymentOverrides };
    } },
    './pocket': { pocketCustomer: async () => null },
    './mailer': { mailerConfigured: () => notify, appUrl: (path: string) => origin + path, sendNoticeEmail: async (...args: any[]) => { emails.push(args); } },
    './billing': { paymentAlertRecipients: async () => ['fulfillment@example.com'] },
    './pricing': { usd: (cents: number) => '$' + cents / 100 },
    './serviceCatalog': serviceCatalog,
  });
  return { services, serviceCatalog, queries, payments, ownerOrder, foreignOrder, rows, emails, paymentOverrides, provider, sessions, subscriptions, invoices, paySession, db };
}

test('services ownership: client context and checkout cannot select a different agency client', async () => {
  const h = serviceHarness(false, ['citation_sync']);
  await assert.rejects(h.services.clientContext(account, 'scan:Other Plumbing'), isStatus(404));
  await assert.rejects(h.services.startService(account, { client: 'scan:Other Plumbing', service: 'citation_sync', intake: {} }, origin), /Pick a client/);
  assert.equal(h.payments.length, 0);
  assert.ok(h.queries.filter((q) => q.name === 'scans').every((q) => q.args.where.userId === account.id));
  assert.equal(h.queries.some((q) => q.name === 'latest' || q.name === 'create'), false);
});

const appleIntake = { business: 'New Plumbing', address: '123 Example Street, Lakeland, FL 33801', phone: '8635550100', category: 'Plumber' };

test('Apple Maps checkout when restored: new businesses can pay $97 once without a Google profile or scan', async () => {
  const h = serviceHarness(true, ['apple_maps']);
  const result = await h.services.startService(account, {
    client: 'manual:apple_maps',
    items: [{ service: 'apple_maps', cents: 1, monthly: true, intake: appleIntake }],
  }, origin);
  assert.equal(result.url, 'https://checkout.example/new');
  assert.equal(h.queries.some((q) => q.name === 'scans' || q.name === 'latest'), false, 'a Google listing or scan is not a prerequisite');
  const payload = h.payments[0][2];
  assert.equal(payload.mode, 'payment');
  assert.equal(payload.client_reference_id, account.id);
  assert.deepEqual(payload.line_items.map((l: any) => [l.quantity, l.price_data.currency, l.price_data.unit_amount]), [[1, 'usd', 9700]], 'the catalog owns price and quantity');
  assert.equal(payload.line_items[0].price_data.recurring, undefined);
  const order = h.rows.find((r) => r.checkoutId === 'cs_test_new')! as any;
  assert.equal(order.userId, account.id);
  assert.equal(order.locationId, 'manual:apple_maps:' + order.id, 'manual locations are unique to the new order');
  assert.equal(order.clientName, appleIntake.business);
  assert.equal(order.cents, 9700);
  assert.equal(order.intake.orderTerms.billing, 'one_time');
  assert.equal(order.intake.orderTerms.monthly, false);
  assert.equal(order.status, 'awaiting_payment');
  await assert.rejects(h.services.confirmService('cs_test_new', 'another-account'), isStatus(404));
  assert.equal(h.payments.length, 1, 'foreign confirmation is rejected before a provider request');
  const confirmation = await h.services.confirmService('cs_test_new', account.id);
  assert.equal(confirmation.status, 'intake_submitted');
  assert.equal(confirmation.bookingUrl, null);
  assert.equal(h.emails.length, 1);
  const notice = h.emails[0][2].join('\n');
  assert.match(notice, /Apple Maps Listing Setup.*\$97 paid once/);
  assert.match(notice, /Primary category: Plumber/);
  assert.match(notice, /Live Apple Maps listing URL/);
  await h.services.confirmService('cs_test_new', account.id);
  assert.equal(h.emails.length, 1, 'repeated confirmation does not trigger duplicate fulfillment');
});

test('Apple Maps checkout when restored: only the explicit manual sentinel can bypass existing client selection', async () => {
  for (const client of [undefined, 'scan:Other Plumbing', 'manual:apple_maps:foreign-order']) {
    const h = serviceHarness(false, ['apple_maps']);
    await assert.rejects(h.services.startService(account, { client, service: 'apple_maps', intake: appleIntake }, origin), /Pick a client/);
    assert.equal(h.payments.length, 0);
    assert.equal(h.queries.some((q) => q.name === 'create'), false);
    assert.ok(h.queries.filter((q) => q.name === 'scans').every((q) => q.args.where.userId === account.id));
  }
  for (const items of [[{ service: 'citation_sync', intake: appleIntake }], [{ service: 'consultation', intake: {} }], [{ service: 'apple_maps', intake: appleIntake }, { service: 'consultation', intake: {} }]]) {
    const h = serviceHarness();
    await assert.rejects(h.services.startService(account, { client: 'manual:apple_maps', items }, origin), /one Apple Maps listing setup/);
    assert.equal(h.payments.length, 0);
  }
  const invalid = serviceHarness(false, ['apple_maps']);
  await assert.rejects(invalid.services.startService(account, { client: 'manual:apple_maps', service: 'apple_maps', intake: { ...appleIntake, category: '' } }, origin), /business category/);
  assert.equal(invalid.payments.length, 0, 'required intake is validated before checkout');
  const own = serviceHarness(false, ['apple_maps']);
  await own.services.startService(account, { client: 'scan:Own Plumbing', service: 'apple_maps', intake: appleIntake }, origin);
  assert.equal((own.rows.find((r) => r.checkoutId === 'cs_test_new')! as any).locationId, 'scan:Own Plumbing', 'an existing owned client still works');
});

test('services ownership: ordinary accounts only receive their own orders; fulfillment updates require admin', async () => {
  const h = serviceHarness();
  h.ownerOrder.status = 'completed';
  const orders = await h.services.ordersFor(account);
  assert.deepEqual(orders.map((o: any) => o.id), [h.ownerOrder.id]);
  assert.equal(orders[0].buyer, null);
  assert.equal(orders[0].intake, null);
  const query = h.queries.find((q) => q.name === 'orders')!;
  assert.equal(query.args.where.userId, account.id);
  await assert.rejects(h.services.updateOrder(account, h.foreignOrder.id, { status: 'live' }), isStatus(403));
  assert.equal(h.queries.some((q) => q.name === 'update'), false);
  const all = await h.services.ordersFor(admin);
  assert.equal(all.length, 2);
  assert.ok(all.every((o: any) => o.buyer && Array.isArray(o.intake)));
});

test('Apple Maps fulfillment: live and completed orders require and retain the delivery report', async () => {
  const h = serviceHarness();
  Object.assign(h.ownerOrder, { serviceType: 'apple_maps', status: 'intake_submitted', cents: 9700 });
  for (const status of ['live', 'completed']) {
    await assert.rejects(h.services.updateOrder(admin, h.ownerOrder.id, { status }), /delivery report link containing the live Apple Maps listing URL/);
    assert.equal(h.ownerOrder.status, 'intake_submitted');
  }
  assert.equal(h.queries.some((q) => q.name === 'update'), false, 'missing proof cannot advance fulfillment');
  const report = 'https://reports.example.com/apple-maps/new-plumbing';
  await h.services.updateOrder(admin, h.ownerOrder.id, { status: 'live', deliverableUrl: report });
  assert.equal(h.ownerOrder.status, 'live');
  assert.equal(h.ownerOrder.deliverableUrl, report);
  await h.services.updateOrder(admin, h.ownerOrder.id, { status: 'completed' });
  assert.equal(h.ownerOrder.status, 'completed');
  assert.equal(h.ownerOrder.deliverableUrl, report, 'an existing delivery report carries forward');
  const writes = h.queries.filter((q) => q.name === 'update').length;
  for (const deliverableUrl of ['', '   ', null]) {
    await assert.rejects(h.services.updateOrder(admin, h.ownerOrder.id, { deliverableUrl }), /delivery report link containing the live Apple Maps listing URL/);
  }
  assert.equal(h.queries.filter((q) => q.name === 'update').length, writes, 'clearing a completed order report never reaches the database');
  assert.equal(h.ownerOrder.deliverableUrl, report);
  await h.services.updateOrder(admin, h.ownerOrder.id, { status: 'paused', deliverableUrl: '' });
  assert.equal(h.ownerOrder.status, 'paused');
  assert.equal(h.ownerOrder.deliverableUrl, null, 'the report may be removed while delivery is paused');
  await assert.rejects(h.services.updateOrder(admin, h.ownerOrder.id, { status: 'completed' }), /live Apple Maps listing URL/);
});

test('services fulfillment: the Apple report requirement does not change other products', async () => {
  for (const serviceType of ['citation_sync', 'traffic_boost', 'aio_package', 'consultation']) {
    const h = serviceHarness();
    Object.assign(h.ownerOrder, { serviceType, status: 'intake_submitted' });
    await h.services.updateOrder(admin, h.ownerOrder.id, { status: 'completed', deliverableUrl: '' });
    assert.equal(h.ownerOrder.status, 'completed');
    assert.equal(h.ownerOrder.deliverableUrl, null);
  }
});

test('services ownership: a checkout cannot be confirmed for another account, while provider fulfillment remains usable', async () => {
  const h = serviceHarness();
  await assert.rejects(h.services.confirmService('cs_test_other', account.id), isStatus(404));
  assert.equal(h.payments.length, 0);
  assert.equal(h.queries.some((q) => q.name === 'move'), false);
  const confirmed = await h.services.confirmService('cs_test_owner');
  assert.equal(confirmed.status, 'intake_submitted');
  assert.equal(h.payments.length, 1);
  assert.equal(h.payments[0][0], '/checkout/sessions/cs_test_owner');
});

const trafficIntake = { business: 'Own Plumbing', zips: ['33801'], keywords: ['plumber'], destination: 'landing', url: 'https://example.com' };
const fullStackIntake = { ...trafficIntake, website: 'https://example.com', priorityMarkets: ['33801'] };

test('services availability: stale forms and direct checkout cannot buy a hidden product or include it in a bundle', async () => {
  const hidden = [
    { service: 'citation_sync', intake: { business: 'Own Plumbing', address: '123 Main Street', phone: '5551234567' } },
    { service: 'apple_maps', intake: appleIntake },
  ];
  for (const offer of hidden) {
    const requests = [
      { client: offer.service === 'apple_maps' ? 'manual:apple_maps' : 'scan:Own Plumbing', ...offer },
      { client: 'scan:Own Plumbing', items: [{ service: 'traffic_boost', option: 'local_pack', intake: trafficIntake }, offer] },
    ];
    for (const body of requests) {
      const h = serviceHarness();
      await assert.rejects(h.services.startService(account, body, origin), (e: unknown) => isStatus(409)(e) && /temporarily unavailable for new orders/.test((e as Error).message));
      assert.equal(h.payments.length, 0, 'no checkout or payment request is created');
      assert.equal(h.queries.some((q) => q.name === 'create'), false, 'no partial bundle or new order is saved');
    }
  }
  const staff = serviceHarness();
  await assert.rejects(staff.services.startService(admin, { client: 'manual:apple_maps', service: 'apple_maps', intake: appleIntake }, origin), isStatus(409));
  assert.equal(staff.payments.length, 0, 'availability applies to admin purchases too');
});

test('services availability: existing hidden-product checkouts can still confirm, appear in history, and be fulfilled', async () => {
  for (const type of ['citation_sync', 'apple_maps'] as const) {
    const h = serviceHarness(true);
    assert.equal(h.serviceCatalog.isServiceAvailable(type), false);
    const service = catalog.SERVICES[type];
    const option = service.options?.[0] ?? null;
    const terms = { ...catalog.newServiceOrderTerms(service, option), name: 'Purchased ' + service.name, scope: ['Previously agreed fulfillment scope'] };
    const originalCents = service.cents + 100;
    Object.assign(h.ownerOrder, { serviceType: type, cents: originalCents, intake: { business: 'Own Plumbing', orderTerms: terms } });
    const confirmed = await h.services.confirmService('cs_test_owner', account.id);
    assert.equal(confirmed.status, 'intake_submitted');
    assert.equal(confirmed.cents, originalCents);
    assert.equal(h.emails.length, 1);
    assert.match(h.emails[0][2].join('\n'), /Previously agreed fulfillment scope/);
    const orders = await h.services.ordersFor(account);
    assert.equal(orders[0].service, type);
    assert.equal(orders[0].serviceName, terms.name);
    assert.equal(orders[0].cents, originalCents);
    await h.services.updateOrder(admin, h.ownerOrder.id, { status: 'completed', deliverableUrl: 'https://reports.example.com/existing-order' });
    assert.equal(h.ownerOrder.status, 'completed');
    await h.services.confirmService('cs_test_owner', account.id);
    assert.equal(h.emails.length, 1, 'repeated confirmation does not restart fulfillment');
  }
});

test('services availability: restoring one central flag reopens only that product', async () => {
  const h = serviceHarness(false, ['apple_maps']);
  assert.deepEqual(h.serviceCatalog.availableServices().map((service) => service.type), ['apple_maps', 'traffic_boost', 'aio_package', 'consultation']);
  assert.equal(h.serviceCatalog.isServiceAvailable('citation_sync'), false);
  assert.equal(h.serviceCatalog.isServiceAvailable('aio_package'), true);
  await h.services.startService(account, { client: 'manual:apple_maps', service: 'apple_maps', intake: appleIntake }, origin);
  assert.equal(h.payments[0][2].line_items[0].price_data.unit_amount, 9700);
  assert.equal(catalog.isServiceAvailable('apple_maps'), false, 'the test does not change production availability');
});

test('services billing: active and explicitly restored offers use server-owned prices and a single payment without recurrence', async () => {
  const offers = [
    { service: 'citation_sync', cents: 19700, intake: { business: 'Own Plumbing', address: '123 Main Street', phone: '5551234567' } },
    { service: 'traffic_boost', option: 'local_pack', cents: 29700, intake: trafficIntake },
    { service: 'aio_package', option: 'full_stack', cents: 79700, intake: fullStackIntake },
    { service: 'consultation', cents: 49700, intake: {} },
  ];
  for (const offer of offers) {
    const h = serviceHarness(false, ['citation_sync', 'aio_package']);
    const result = await h.services.startService(account, { ...offer, cents: 1, client: 'scan:Own Plumbing' }, origin);
    assert.equal(result.url, 'https://checkout.example/new');
    const body = h.payments[0][2];
    assert.equal(body.mode, 'payment');
    assert.equal(body.client_reference_id, account.id);
    assert.equal(body.line_items[0].price_data.unit_amount, offer.cents);
    assert.equal(body.line_items[0].price_data.currency, 'usd');
    assert.equal('recurring' in body.line_items[0].price_data, false);
    assert.match(body.line_items[0].price_data.product_data.description, /paid once.*no automatic renewal/i);
    assert.match(body.success_url, /\/services\?service_paid=/);
    const saved = h.queries.find((q) => q.name === 'create')!.args.data[0];
    assert.equal(saved.cents, offer.cents);
    assert.equal(saved.intake.orderTerms.billing, 'one_time');
  }
});

test('services billing: old traffic tiers and invented options cannot open a new checkout', async () => {
  const h = serviceHarness();
  for (const option of ['starter', 'optimized', 'growth', 'dominate', 'free', undefined]) {
    await assert.rejects(h.services.startService(account, { client: 'scan:Own Plumbing', service: 'traffic_boost', option, intake: trafficIntake }, origin), /Pick a package/);
  }
  assert.equal(h.payments.length, 0);
  assert.equal(h.queries.some((q) => q.name === 'create'), false);
});

test('full-stack billing: retired prices cannot be selected and the $797 month saves its full campaign and AI brief', async () => {
  const h = serviceHarness(true);
  for (const option of ['core', 'monthly', 'sprint', 'consensus', 'takeover', undefined]) {
    await assert.rejects(h.services.startService(account, { client: 'scan:Own Plumbing', service: 'aio_package', option, intake: { business: 'Own Plumbing', keywords: ['plumber'] } }, origin), /Pick a package/);
  }
  assert.equal(h.payments.length, 0);
  assert.equal(h.queries.some((q) => q.name === 'create'), false);
  const intake = {
    zips: ['33801'], destination: 'landing', url: 'https://example.com/local',
    business: 'Own Plumbing', keywords: ['water heater replacement'], website: 'https://example.com', phone: '8635550100', dispatchPhone: '8635550101',
    address: '123 Main Street', priorityMarkets: ['33801', 'Lakeland'], priorityServices: 'Water heater replacements', moneyPages: ['https://example.com/water-heaters'],
    gbpUrl: 'https://maps.google.com/?cid=123', profileLinks: ['https://yelp.com/biz/example'], accessNotes: 'Owner to send manager invitation.', hours: 'Monday–Friday 8–6',
    dispatchModel: 'Staffed during business hours', pricingRules: 'Written estimate before work.', responseCapacity: 'Next business day for planned work.',
    offers: 'Free replacement estimate', differentiators: 'Direct owner contact', exclusions: 'No septic work', assetFolder: 'https://drive.google.com/drive/folders/example', notes: 'Email the agency contact for approvals.',
  };
  await h.services.startService(account, {
    client: 'scan:Own Plumbing', service: 'aio_package', option: 'full_stack', cents: 1,
    intake: { ...intake, orderTerms: { name: 'Forged premium scope', billing: 'recurring' } },
  }, origin);
  const saved = h.queries.find((q) => q.name === 'create')!.args.data[0];
  assert.equal(saved.cents, 79700);
  assert.equal(saved.intake.option, 'full_stack');
  for (const [key, value] of Object.entries(intake)) assert.deepEqual(saved.intake[key], value, `save ${key} for fulfillment`);
  assert.equal(saved.intake.orderTerms.billing, 'one_time');
  assert.equal(saved.intake.orderTerms.monthly, true);
  assert.match(saved.intake.orderTerms.name, /^Full-Stack AI & Multi-Turn Visibility/);
  assert.doesNotMatch(saved.intake.orderTerms.name, /Forged/);
  const checkout = h.payments[0][2];
  assert.equal(checkout.mode, 'payment');
  assert.equal(checkout.line_items[0].price_data.unit_amount, 79700);
  assert.equal('recurring' in checkout.line_items[0].price_data, false);
  assert.match(checkout.line_items[0].price_data.product_data.description, /One month of delivery/);
  await h.services.confirmService('cs_test_new', account.id);
  assert.equal(h.emails.length, 1);
  assert.match(h.emails[0][1], /Full-Stack AI & Multi-Turn Visibility.*\$797 paid once/);
  const fulfillment = h.emails[0][2].join('\n');
  for (const value of Object.values(intake)) assert.ok(fulfillment.includes(Array.isArray(value) ? value.join(', ') : value));
  assert.match(fulfillment, /Live captures on unrooted 5G Android devices every two weeks/);
  assert.match(fulfillment, /Monthly real-device local grid scan/);
  const orders = await h.services.ordersFor(admin);
  const displayed = orders.find((o: any) => o.id === saved.id);
  assert.equal(displayed.cents, 79700);
  assert.equal(displayed.monthly, true);
  assert.ok(displayed.intake.includes('Photos and proof folder: ' + intake.assetFolder));
});

test('services history: a paid $397 optimization order retains its agreed add-on after the ladder replaces new sales', async () => {
  const h = serviceHarness(true);
  const terms = { name: 'CTR Visibility Booster — 30-Day Sprint · Sprint + AI Search Listing Optimization', delivery: '30-day sprint', billing: 'one_time', profileOptimization: true, monthly: true, scope: ['Previously purchased AI Search Listing Optimization'] };
  Object.assign(h.ownerOrder, { serviceType: 'traffic_boost', cents: 39700, intake: { ...trafficIntake, option: 'optimized', orderTerms: terms } });
  await h.services.confirmService('cs_test_owner', account.id);
  const order = (await h.services.ordersFor(admin)).find((o: any) => o.id === h.ownerOrder.id);
  assert.equal(order.cents, 39700);
  assert.equal(order.serviceName, terms.name);
  assert.equal(order.profileOptimization, true);
  assert.equal(order.purchaseTerm, '30-day sprint · paid once');
  assert.ok(order.intake.some((entry: string) => entry.startsWith('Included add-on:')));
  assert.match(h.emails[0][2].join('\n'), /Previously purchased AI Search Listing Optimization/);
});

test('services history: retired packages retain original prices and names without new billing claims', async () => {
  for (const [option, cents] of [['starter', 29700], ['growth', 49700], ['dominate', 99700]] as const) {
    const h = serviceHarness(true);
    Object.assign(h.ownerOrder, { serviceType: 'traffic_boost', cents, intake: { ...trafficIntake, option }, stripeRef: 'sub_legacy' });
    const paid = await h.services.confirmService('cs_test_owner');
    assert.equal(paid.cents, cents, 'match the stored historical payment, not a new catalog price');
    const [order] = await h.services.ordersFor(account);
    assert.equal(order.cents, cents);
    assert.equal(order.serviceName, 'Google Ads CTR Traffic Campaign · ' + option[0].toUpperCase() + option.slice(1));
    assert.equal(order.profileOptimization, false);
    assert.doesNotMatch(order.purchaseTerm, /paid once|no automatic renewal/);
    assert.doesNotMatch(h.emails[0][1] + h.emails[0][2].join('\n'), /paid once|no automatic renewal/);
  }
});

test('AI recommendation history: old $797 and $997 orders keep their purchased price and scope', async () => {
  for (const [option, cents, label] of [['monthly', 79700, 'One-Month Package'], ['sprint', 99700, '30-Day Setup Sprint']] as const) {
    const h = serviceHarness(true);
    Object.assign(h.ownerOrder, { serviceType: 'aio_package', cents, intake: { business: 'Own Plumbing', keywords: ['plumber'], option }, stripeRef: 'sub_legacy' });
    await h.services.confirmService('cs_test_owner');
    const [order] = await h.services.ordersFor(account);
    assert.equal(order.cents, cents);
    assert.equal(order.serviceName, 'AI Overviews Recommendation Package · ' + label);
    assert.doesNotMatch(order.purchaseTerm, /paid once|no automatic renewal/);
    assert.doesNotMatch(h.emails[0][1] + h.emails[0][2].join('\n'), /Multi-Platform AI Recommendation Sprint|1 AI Discovery|30-Day Post-Deploy/);
  }
  const stored = serviceHarness();
  Object.assign(stored.ownerOrder, {
    serviceType: 'aio_package', cents: 99700, status: 'completed',
    intake: { option: 'sprint', orderTerms: { name: 'Original setup purchase', delivery: 'Original delivery promise', billing: 'one_time', profileOptimization: false, monthly: false, scope: ['Original agreed scope'] } },
  });
  const [order] = await stored.services.ordersFor(admin);
  assert.equal(order.cents, 99700);
  assert.equal(order.serviceName, 'Original setup purchase');
  assert.equal(order.purchaseTerm, 'Original delivery promise · paid once');
  assert.ok(order.intake.includes('Included: Original agreed scope'));
});

test('services confirmation: the booking link belongs to this paid checkout, including consultation bundles', async () => {
  const noConsult = serviceHarness();
  noConsult.rows.push({ ...noConsult.ownerOrder, id: 'previous-consult', checkoutId: 'cs_previous', serviceType: 'consultation', status: 'completed' });
  assert.equal((await noConsult.services.confirmService('cs_test_owner', account.id)).bookingUrl, null, 'an unrelated earlier consultation does not add a booking link');
  const bundled = serviceHarness();
  bundled.rows.push({ ...bundled.ownerOrder, id: 'bundle-consult', checkoutId: 'cs_test_owner#1', serviceType: 'consultation', cents: 49700 });
  const result = await bundled.services.confirmService('cs_test_owner', account.id);
  assert.equal(result.serviceType, 'citation_sync');
  assert.equal(result.bookingUrl, catalog.CONSULT_BOOKING_URL);
  assert.ok(bundled.rows.filter((o) => o.checkoutId.startsWith('cs_test_owner')).every((o) => o.status === 'intake_submitted'));
  assert.equal((await bundled.services.confirmService('cs_test_owner', account.id)).bookingUrl, catalog.CONSULT_BOOKING_URL, 'refreshing the confirmation preserves the correct link');
  assert.equal(bundled.payments.length, 1, 'fulfillment is idempotent');
});

test('services confirmation: a mismatched payment never fulfills an optimization order or reveals a booking link', async () => {
  const h = serviceHarness(true);
  Object.assign(h.ownerOrder, { serviceType: 'traffic_boost', cents: 39700, intake: { option: 'optimized', orderTerms: { name: 'Original optimization order', delivery: '30-day sprint', billing: 'one_time', profileOptimization: true, monthly: true } } });
  h.paymentOverrides.amount_subtotal = 29700;
  await assert.rejects(h.services.confirmService('cs_test_owner', account.id), isStatus(409));
  assert.equal(h.ownerOrder.status, 'awaiting_payment');
  assert.equal(h.queries.some((q) => q.name === 'move'), false);
  assert.equal(h.emails.length, 0);
});

const partnerRequest = (service: 'traffic_boost' | 'aio_package' = 'traffic_boost', billing: 'one_time' | 'monthly' = 'monthly') => ({
  client: 'scan:Own Plumbing', service, billing, option: service === 'traffic_boost' ? 'local_pack' : 'full_stack', intake: service === 'traffic_boost' ? trafficIntake : fullStackIntake,
});
const partnerRow = (h: ReturnType<typeof serviceHarness>) => h.rows.find(row => row.intake.orderTerms?.offerVersion === catalog.PARTNER_OFFER_VERSION)!;
async function paidPartner(h: ReturnType<typeof serviceHarness>, service: 'traffic_boost' | 'aio_package' = 'traffic_boost') {
  await h.services.startService(account, partnerRequest(service), origin);
  const row = partnerRow(h);
  await h.services.confirmService(row.checkoutId, account.id);
  return { row, sub: h.subscriptions.get(row.stripeRef)! };
}

test('partner monthly billing: both tiers save approved prices, explicit consent, one location, and paid-period details', async () => {
  for (const [service, cents] of [['traffic_boost', 27700], ['aio_package', 74700]] as const) {
    const h = serviceHarness(true);
    await h.services.startService(account, { ...partnerRequest(service), cents: 1, recurringCents: 1 }, origin);
    const create = h.payments.find(p => p[0] === '/checkout/sessions' && p[1] === 'POST')!;
    assert.equal(create[2].mode, 'subscription');
    assert.equal(create[2].line_items[0].price_data.unit_amount, cents);
    assert.deepEqual(create[2].line_items[0].price_data.recurring, { interval: 'month' });
    assert.equal(create[2].line_items[0].quantity, 1);
    assert.equal(create[2].metadata.billing, 'monthly');
    assert.deepEqual(create[2].subscription_data.metadata, create[2].metadata);
    assert.equal(create[2].payment_intent_data, undefined);
    const row = partnerRow(h);
    assert.equal(row.status, 'awaiting_payment');
    assert.equal(row.intake.orderTerms.unitCents, cents);
    assert.equal((await h.services.ordersFor(account)).some((order: any) => order.id === row.id), false);
    await h.services.confirmService(row.checkoutId, account.id);
    assert.equal(row.status, 'intake_submitted');
    assert.ok(row.stripeRef.startsWith('sub_'));
    assert.equal(row.intake.subscriptionState.status, 'active');
    assert.ok(Date.parse(row.intake.subscriptionState.paidThrough) > Date.now());
    const view = (await h.services.ordersFor(account)).find((order: any) => order.id === row.id);
    assert.equal(view.billing, 'monthly');
    assert.equal(view.canManageBilling, true);
    assert.equal(view.cancelAtPeriodEnd, false);
    assert.match(view.purchaseTerm, /renews monthly until canceled/);
    assert.match(h.emails[0][1], new RegExp('\\$' + cents / 100 + ' per month'));
  }
});

test('partner billing: unsupported modes, incomplete full-stack campaigns, and two tiers at once cannot create checkout', async () => {
  const h = serviceHarness();
  for (const body of [
    { ...partnerRequest(), billing: 'yearly' },
    { service: 'consultation', billing: 'monthly', intake: {} },
    { ...partnerRequest('aio_package'), intake: { business: 'Own Plumbing', keywords: ['plumber'] } },
    { ...partnerRequest('aio_package'), intake: { ...fullStackIntake, url: '' } },
    { client: 'scan:Own Plumbing', items: [partnerRequest(), partnerRequest('aio_package')] },
    { client: 'scan:Own Plumbing', items: [partnerRequest(), { service: 'consultation', intake: {} }] },
  ]) await assert.rejects(h.services.startService(account, body, origin), (error: unknown) => error instanceof InputError);
  assert.equal(h.payments.length, 0);
  assert.equal(h.queries.some(q => q.name === 'create'), false);
});

test('partner confirmation: wrong billing mode, ownership, price, quantity, cadence, or unpaid invoice cannot grant fulfillment', async () => {
  const mutations = [
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { h.sessions.get(row.checkoutId)!.mode = 'payment'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { h.sessions.get(row.checkoutId)!.metadata.billing = 'one_time'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { h.sessions.get(row.checkoutId)!.metadata.userId = 'other-account'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { h.sessions.get(row.checkoutId)!.customer = 'cus_other'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { h.sessions.get(row.checkoutId)!.subscription = null; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { sub.metadata.orderId = 'other-order'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { sub.id = 'sub_other'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { sub.items.data[0].price.unit_amount = 1; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { sub.items.data[0].quantity = 2; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { sub.items.data[0].price.recurring.interval = 'year'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { sub.latest_invoice.status = 'open'; },
    (h: ReturnType<typeof serviceHarness>, row: any, sub: any) => { sub.latest_invoice.lines.data[0].period.end -= 30 * 86400; },
  ];
  for (const mutate of mutations) {
    const h = serviceHarness(true);
    await h.services.startService(account, partnerRequest(), origin);
    const row = partnerRow(h), sub = h.subscriptions.get(h.sessions.get(row.checkoutId)!.subscription)!;
    mutate(h, row, sub);
    await assert.rejects(h.services.confirmService(row.checkoutId, account.id), isStatus(409));
    assert.equal(row.status, 'awaiting_payment');
    assert.equal(h.emails.length, 0);
  }
});

test('partner confirmation: credit-funded invoices and both Stripe period field shapes are valid paid months', async () => {
  for (const legacyPeriods of [false, true]) {
    const h = serviceHarness(); h.provider.autoPay = false;
    await h.services.startService(account, partnerRequest(), origin);
    const row = partnerRow(h), session = h.paySession(row.checkoutId, true), sub = h.subscriptions.get(session.subscription)!;
    const end = sub.items.data[0].current_period_end;
    if (legacyPeriods) {
      sub.current_period_end = end; sub.current_period_start = sub.items.data[0].current_period_start;
      delete sub.items.data[0].current_period_start; delete sub.items.data[0].current_period_end;
      sub.latest_invoice.lines.data[0].parent = { subscription_item_details: { subscription_item: sub.items.data[0].id } };
      delete sub.latest_invoice.lines.data[0].subscription_item;
    }
    await h.services.confirmService(row.checkoutId, account.id);
    assert.equal(row.status, 'intake_submitted');
    assert.equal(row.intake.subscriptionState.paidThrough, new Date(end * 1000).toISOString());
  }
});

test('partner checkout: a paid webhook can arrive before the create response without losing or duplicating fulfillment', async () => {
  const h = serviceHarness(true);
  h.provider.beforeCheckoutReturn = async session => {
    assert.ok(partnerRow(h).checkoutId.startsWith('pending:'));
    await h.services.confirmService(session.id);
  };
  await h.services.startService(account, partnerRequest(), origin);
  const row = partnerRow(h);
  assert.equal(row.status, 'intake_submitted');
  assert.ok(row.stripeRef.startsWith('sub_'));
  assert.equal(row.intake.subscriptionState.status, 'active');
  assert.equal(h.emails.length, 1);
  await h.services.confirmService(row.checkoutId, account.id);
  assert.equal(h.emails.length, 1);
});

test('partner checkout: concurrent clicks reserve one order and one subscription; an active plan blocks a second tier', async () => {
  const h = serviceHarness(); h.provider.autoPay = false;
  const results = await Promise.all([h.services.startService(account, partnerRequest(), origin), h.services.startService(account, partnerRequest(), origin)]);
  assert.equal(results[0].url, results[1].url);
  assert.equal(h.sessions.size, 1);
  assert.equal(h.rows.filter(row => row.intake.orderTerms?.offerVersion === catalog.PARTNER_OFFER_VERSION).length, 1);
  assert.ok(h.queries.some(q => q.name === 'lock'));
  const row = partnerRow(h); h.paySession(row.checkoutId);
  await h.services.confirmService(row.checkoutId, account.id);
  await assert.rejects(h.services.startService(account, partnerRequest('aio_package'), origin), /already has monthly partner billing/);
  await assert.rejects(h.services.startService(account, partnerRequest('traffic_boost', 'one_time'), origin), /already has monthly partner billing/);
  assert.equal(h.sessions.size, 1);
});

test('partner checkout: ambiguous network failures retry or recover the original order without a second payment page', async () => {
  for (const afterCreate of [false, true]) {
    const h = serviceHarness(); h.provider.autoPay = false;
    if (afterCreate) h.provider.failAfterCreate = true; else h.provider.failBeforeCreate = true;
    await assert.rejects(h.services.startService(account, partnerRequest(), origin), /network/);
    const reservedId = partnerRow(h).id;
    await h.services.startService(account, partnerRequest(), origin);
    assert.equal(h.sessions.size, 1);
    assert.equal(partnerRow(h).id, reservedId);
    assert.ok(partnerRow(h).checkoutId.startsWith('cs_'));
    const keys = h.payments.filter(p => p[0] === '/checkout/sessions' && p[1] === 'POST').map(p => p[3]);
    assert.equal(new Set(keys).size, 1);
  }
});

test('partner checkout: expired monthly sessions with no subscription release before a different billing choice is checked out', async () => {
  const h = serviceHarness(); h.provider.autoPay = false;
  await h.services.startService(account, partnerRequest(), origin);
  const old = partnerRow(h), session = h.sessions.get(old.checkoutId)!;
  assert.equal(session.subscription, null);
  await assert.rejects(h.services.serviceCheckoutExpired(session.id), isStatus(409));
  assert.notEqual(old.intake.checkoutState.state, 'expired', 'an untrusted expiration claim cannot release an open checkout');
  session.status = 'expired';
  await h.services.startService(account, partnerRequest('aio_package', 'one_time'), origin);
  assert.equal(old.intake.checkoutState.state, 'expired');
  assert.equal(h.sessions.size, 2);
  assert.equal(h.rows.filter(row => row.serviceType === 'aio_package').at(-1)!.cents, 79700);
  assert.equal((await h.services.ordersFor(account)).length, 0, 'all unpaid reservations remain hidden');
});

test('partner checkout: stale unbound reservations recover safely, including switching billing and canceling without creating a session', async () => {
  for (const cancel of [false, true]) {
    const h = serviceHarness(); h.provider.failBeforeCreate = true; h.provider.autoPay = false;
    await assert.rejects(h.services.startService(account, partnerRequest(), origin), /network/);
    const old = partnerRow(h);
    old.createdAt = new Date(Date.now() - 2 * 3600000);
    old.intake.checkoutState.request.expires_at = Math.floor(Date.now() / 1000) - 3600;
    if (cancel) assert.deepEqual(await h.services.serviceBillingAction(account, old.id, 'cancel_checkout', origin), { ok: true });
    else await h.services.startService(account, partnerRequest('traffic_boost', 'one_time'), origin);
    assert.equal(old.intake.checkoutState.state, 'expired');
    assert.equal(h.sessions.size, cancel ? 0 : 1);
  }
});

test('partner checkout: only the buyer can expire an unpaid checkout and a payment race is never canceled', async () => {
  const h = serviceHarness(); h.provider.autoPay = false;
  await h.services.startService(account, partnerRequest(), origin);
  const row = partnerRow(h), before = h.payments.length;
  await assert.rejects(h.services.serviceBillingAction(admin, row.id, 'cancel_checkout', origin), isStatus(404));
  assert.equal(h.payments.length, before);
  assert.deepEqual(await h.services.serviceBillingAction(account, row.id, 'cancel_checkout', origin), { ok: true });
  assert.equal(h.sessions.get(row.checkoutId)!.status, 'expired');
  assert.equal(row.intake.checkoutState.state, 'expired');
  const paid = serviceHarness(); await paid.services.startService(account, partnerRequest(), origin);
  const paidRow = partnerRow(paid);
  await assert.rejects(paid.services.serviceBillingAction(account, paidRow.id, 'cancel_checkout', origin), isStatus(409));
  assert.equal(paid.sessions.get(paidRow.checkoutId)!.status, 'complete');
});

test('partner renewals: failures pause work without extending paid time, settled invoices resume it once, and manual pauses remain', async () => {
  const h = serviceHarness(true), { row, sub } = await paidPartner(h);
  await h.services.updateOrder(admin, row.id, { status: 'live' });
  const firstPaid = row.intake.subscriptionState.paidThrough;
  sub.status = 'past_due'; sub.items.data[0].current_period_start = sub.items.data[0].current_period_end; sub.items.data[0].current_period_end += 30 * 86400;
  sub.latest_invoice.id = 'in_next'; sub.latest_invoice.status = 'open'; sub.latest_invoice.amount_paid = 0;
  sub.latest_invoice.lines.data[0].period.end = sub.items.data[0].current_period_end;
  await h.services.serviceSubEvent(sub.id);
  assert.equal(row.status, 'paused');
  assert.equal(row.intake.subscriptionState.paidThrough, firstPaid);
  await h.services.serviceSubEvent(sub.id);
  sub.status = 'active'; sub.latest_invoice.status = 'paid';
  await h.services.serviceSubEvent(sub.id);
  assert.equal(row.status, 'live');
  assert.ok(Date.parse(row.intake.subscriptionState.paidThrough) > Date.parse(firstPaid));
  await h.services.serviceSubEvent(sub.id);
  assert.equal(h.emails.length, 1, 'renewal sync does not resend the initial order notification');
  await h.services.updateOrder(admin, row.id, { status: 'paused' });
  await h.services.serviceSubEvent(sub.id);
  assert.equal(row.status, 'paused', 'a billing event does not undo a manual fulfillment pause');
  await h.services.updateOrder(admin, row.id, { status: 'completed' });
  await h.services.serviceSubEvent(sub.id);
  assert.equal(row.status, 'completed');
  assert.equal(row.intake.subscriptionState.status, 'active', 'fulfillment completion does not silently cancel billing');
});

test('partner billing management: owner-only portal and period-end cancellation preserve the paid month and support a later second cancellation', async () => {
  const h = serviceHarness(), { row, sub } = await paidPartner(h);
  const before = h.payments.length;
  for (const actor of [admin, { id: 'another-account' }]) {
    await assert.rejects(h.services.serviceBillingAction(actor, row.id, 'portal', origin), isStatus(404));
    await assert.rejects(h.services.serviceBillingAction(actor, row.id, 'cancel', origin), isStatus(404));
  }
  assert.equal(h.payments.length, before);
  assert.deepEqual(await h.services.serviceBillingAction(account, row.id, 'portal', origin), { url: 'https://billing.stripe.com/p/session/example' });
  assert.equal(h.payments.find(p => p[0] === '/billing_portal/sessions')![2].customer, sub.customer);
  await h.services.serviceBillingAction(account, row.id, 'cancel', origin);
  assert.equal(sub.cancel_at_period_end, true);
  assert.equal(row.intake.subscriptionState.cancelAtPeriodEnd, true);
  assert.equal(row.status, 'intake_submitted');
  const first = h.payments.filter(p => p[0] === '/subscriptions/' + sub.id && p[1] === 'POST');
  assert.equal(first.length, 1); assert.deepEqual(first[0][2], { cancel_at_period_end: true, proration_behavior: 'none' });
  await h.services.serviceBillingAction(account, row.id, 'cancel', origin);
  assert.equal(h.payments.filter(p => p[0] === '/subscriptions/' + sub.id && p[1] === 'POST').length, 1);
  sub.cancel_at_period_end = false;
  await h.services.serviceBillingAction(account, row.id, 'cancel', origin);
  const repeated = h.payments.filter(p => p[0] === '/subscriptions/' + sub.id && p[1] === 'POST');
  assert.equal(repeated.length, 2); assert.notEqual(repeated[0][3], repeated[1][3]);
  sub.status = 'canceled'; await h.services.serviceSubEvent(sub.id);
  assert.equal(row.status, 'completed');
  const view = (await h.services.ordersFor(account)).find((order: any) => order.id === row.id);
  assert.equal(view.canManageBilling, false);
  await h.services.startService(account, partnerRequest('aio_package'), origin);
  assert.equal(h.sessions.size, 2, 'a provider-confirmed canceled plan does not block a new plan');
});

test('partner duplicate guard: completed legacy fulfillment does not imply cancellation, but provider-confirmed legacy cancellation releases it', async () => {
  for (const status of ['active', 'canceled']) {
    const h = serviceHarness();
    Object.assign(h.ownerOrder, { serviceType: 'traffic_boost', stripeRef: 'sub_legacy', status: 'completed', intake: { option: 'starter' } });
    h.subscriptions.set('sub_legacy', { id: 'sub_legacy', status, customer: 'cus_partner', metadata: { kind: 'service', userId: account.id } });
    if (status === 'active') await assert.rejects(h.services.startService(account, partnerRequest(), origin), /already has monthly partner billing/);
    else await h.services.startService(account, partnerRequest(), origin);
    assert.equal(h.sessions.size, status === 'active' ? 0 : 1);
    assert.equal(h.ownerOrder.intake.subscriptionState.status, status);
  }
});

test('partner cancellation: an unconfirmed provider change is reported as retryable instead of claiming cancellation succeeded', async () => {
  const h = serviceHarness(), { row, sub } = await paidPartner(h);
  h.provider.beforeSubscriptionReturn = async () => {
    h.provider.beforeSubscriptionReturn = async () => { sub.cancel_at_period_end = false; };
  };
  await assert.rejects(h.services.serviceBillingAction(account, row.id, 'cancel', origin), isStatus(503));
  assert.equal(row.intake.subscriptionState.cancelAtPeriodEnd, false);
});

test('partner reconciliation: a stale response cannot revive a canceled subscription or overwrite a concurrent fulfillment update', async () => {
  for (const change of ['cancellation', 'fulfillment']) {
    const h = serviceHarness(), { row, sub } = await paidPartner(h);
    await h.services.updateOrder(admin, row.id, { status: 'live' });
    h.provider.beforeSubscriptionReturn = async () => {
      if (change === 'cancellation') { sub.status = 'canceled'; await h.services.serviceSubEvent(sub.id); }
      else await h.services.updateOrder(admin, row.id, { status: 'completed' });
    };
    await h.services.serviceSubEvent(sub.id);
    assert.equal(row.status, 'completed');
    assert.equal(row.intake.subscriptionState.status, change === 'cancellation' ? 'canceled' : 'active');
  }
});
