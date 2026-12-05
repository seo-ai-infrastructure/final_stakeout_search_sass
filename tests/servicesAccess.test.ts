import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import * as catalog from '../apps/nextjs/src/lib/serviceCatalog';
import * as serviceDetails from '../apps/nextjs/src/lib/serviceDetails';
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

function routeHarness(user: typeof account | null = account, authError?: Error) {
  const calls: { name: string; args: any[] }[] = [];
  let authCalls = 0;
  const access = moduleWith('apps/nextjs/src/lib/serviceAccess.ts', {
    './auth': { async getAuthenticatedUser() { authCalls++; if (authError) throw authError; if (!user) throw new Error('UNAUTHORIZED'); return user; } },
    './api': apiErrors,
    './serviceCatalog': catalog,
  });
  const record = (name: string, result: unknown) => async (...args: any[]) => { calls.push({ name, args }); return result; };
  const services = {
    SERVICES: catalog.SERVICES,
    clientsFor: record('clients', [{ id: 'own-client', name: 'Account client' }]),
    ordersFor: record('orders', [{ id: 'own-order', client: 'Account client' }]),
    startService: record('checkout', { url: 'https://checkout.example/session' }),
    clientContext: record('context', { client: { id: 'own-client', name: 'Account client' } }),
    updateOrder: record('update', undefined),
    confirmService: record('confirm', { status: 'intake_submitted', clientName: 'Account client', bookingUrl: catalog.CONSULT_BOOKING_URL }),
  };
  const deps = {
    '@/lib/serviceAccess': access,
    '@/lib/services': services,
    '@/lib/serviceCatalog': catalog,
    '@/lib/stripe': { stripeConfigured: () => true },
    '@stakeout/core/grid': { InputError },
  };
  return {
    access, calls, authCalls: () => authCalls,
    catalog: moduleWith('apps/nextjs/src/app/api/services/route.ts', deps),
    context: moduleWith('apps/nextjs/src/app/api/services/context/route.ts', deps),
    orders: moduleWith('apps/nextjs/src/app/api/services/orders/[id]/route.ts', deps),
    confirm: moduleWith('apps/nextjs/src/app/api/services/confirm/route.ts', deps),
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
  assert.deepEqual(data.services.map((s: any) => s.type), ['traffic_boost', 'consultation']);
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
  const staff = routeHarness(admin);
  privateResponse(await staff.orders.PATCH(request('/api/services/orders/own-order', 'PATCH', { status: 'live' }), { params: Promise.resolve({ id: 'own-order' }) }));
  assert.equal(staff.calls[0].args[0], admin);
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

const hiddenDetailSlugs = ['apple-maps-listing', 'local-authority-citations', 'multi-platform-ai-recommendation-sprint', 'ai-search-visibility'];

test('services detail routes: current and legacy hidden links return signed-in buyers to the catalog', async () => {
  for (const slug of hiddenDetailSlugs) {
    const h = detailRouteHarness();
    await assert.rejects(h.render(slug), (e: any) => e.url === '/services');
    assert.equal(h.actions[0], 'auth');
    assert.equal(h.access.authCalls(), 1);
  }
});

test('services detail routes: authenticate before inspecting hidden, legacy, or unknown products', async () => {
  for (const slug of [...hiddenDetailSlugs, 'unknown-service']) {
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

test('services detail routes: active pages render, unknown products stay notFound, and restored AI retains its canonical redirect', async () => {
  for (const slug of ['google-ads-ctr', 'consultation']) {
    const h = detailRouteHarness();
    const rendered = await h.render(slug);
    assert.equal(rendered.type, h.Detail);
    assert.equal(rendered.props.detail, serviceDetails.serviceDetailBySlug(slug));
    assert.equal(h.actions[0], 'auth');
  }
  const unknown = detailRouteHarness();
  await assert.rejects(unknown.render('unknown-service'), (e: any) => e.kind === 'not-found');
  assert.equal(unknown.actions[0], 'auth');
  const restored = detailRouteHarness(account, ['aio_package']);
  await assert.rejects(restored.render('ai-search-visibility'), (e: any) => e.url === '/services/multi-platform-ai-recommendation-sprint');
  const rendered = await restored.render('multi-platform-ai-recommendation-sprint');
  assert.equal(rendered.props.detail.service, 'aio_package');
  assert.equal(catalog.isServiceAvailable('aio_package'), false, 'the test keeps production availability unchanged');
});

test('services middleware: anonymous page and private preview requests go to login without an external return URL', () => {
  const next = { kind: 'next' };
  const middleware = moduleWith('apps/nextjs/src/middleware.ts', {
    'next/server': { NextResponse: Object.assign(class extends Response {}, { next: () => next, redirect: (url: URL) => ({ kind: 'redirect', url: url.toString() }) }) },
    '@stakeout/core/brandHost': brandHost,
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
  const ownerOrder = { id: 'order-a', userId: account.id, checkoutId: 'cs_test_owner', stripeRef: 'cs_test_owner', status: 'awaiting_payment', cents: 19700, clientName: 'Own Plumbing', serviceType: 'citation_sync', intake: {} as Record<string, unknown>, createdAt: new Date(), deliverableUrl: null };
  const foreignOrder = { ...ownerOrder, id: 'order-b', userId: 'other-agency', checkoutId: 'cs_test_other', clientName: 'Other Plumbing', status: 'completed' };
  const rows = [ownerOrder, foreignOrder];
  const db = {
    gridScan: {
      async findMany(args: any) { queries.push({ name: 'scans', args }); return [{ targetBusiness: 'Own Plumbing', targetPlaceId: 'own-place' }]; },
      async findFirst(args: any) { queries.push({ name: 'latest', args }); return null; },
    },
    gbpSub: { async findUnique() { return null; } }, creditSub: { async findUnique() { return null; } },
    serviceOrder: {
      async findUnique(args: any) { queries.push({ name: 'order', args }); return rows.find((r) => args.where.checkoutId ? r.checkoutId === args.where.checkoutId : r.id === args.where.id) ?? null; },
      async findUniqueOrThrow(args: any) { return rows.find((r) => r.id === args.where.id)!; },
      async findMany(args: any) {
        queries.push({ name: 'orders', args });
        if (args.where.OR) return rows.filter((r) => args.where.OR.some((choice: any) => typeof choice.checkoutId === 'string' ? r.checkoutId === choice.checkoutId : r.checkoutId.startsWith(choice.checkoutId.startsWith)));
        return rows.filter((r) => (!args.where.userId || r.userId === args.where.userId) && r.status !== args.where.status?.not);
      },
      async updateMany(args: any) { queries.push({ name: 'move', args }); const row = rows.find((r) => r.id === args.where.id && r.status === args.where.status); if (!row) return { count: 0 }; Object.assign(row, args.data); return { count: 1 }; },
      async update(args: any) { queries.push({ name: 'update', args }); const row = rows.find((r) => r.id === args.where.id)!; Object.assign(row, args.data); return row; },
      async createMany(args: any) { queries.push({ name: 'create', args }); rows.push(...args.data.map((r: any) => ({ ...r, status: 'awaiting_payment', createdAt: new Date(), deliverableUrl: null }))); return { count: args.data.length }; },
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
      if (args[1] === 'POST') return { id: 'cs_test_new', url: 'https://checkout.example/new' };
      const id = args[0].split('/').pop();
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
  return { services, serviceCatalog, queries, payments, ownerOrder, foreignOrder, rows, emails, paymentOverrides };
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

test('services availability: stale forms and direct checkout cannot buy a hidden product or include it in a bundle', async () => {
  const hidden = [
    { service: 'citation_sync', intake: { business: 'Own Plumbing', address: '123 Main Street', phone: '5551234567' } },
    { service: 'apple_maps', intake: appleIntake },
    { service: 'aio_package', option: 'core', intake: { business: 'Own Plumbing', keywords: ['plumber'] } },
  ];
  for (const offer of hidden) {
    const requests = [
      { client: offer.service === 'apple_maps' ? 'manual:apple_maps' : 'scan:Own Plumbing', ...offer },
      { client: 'scan:Own Plumbing', items: [{ service: 'traffic_boost', option: 'starter', intake: trafficIntake }, offer] },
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
  for (const type of ['citation_sync', 'apple_maps', 'aio_package'] as const) {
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
  assert.deepEqual(h.serviceCatalog.availableServices().map((service) => service.type), ['apple_maps', 'traffic_boost', 'consultation']);
  assert.equal(h.serviceCatalog.isServiceAvailable('citation_sync'), false);
  assert.equal(h.serviceCatalog.isServiceAvailable('aio_package'), false);
  await h.services.startService(account, { client: 'manual:apple_maps', service: 'apple_maps', intake: appleIntake }, origin);
  assert.equal(h.payments[0][2].line_items[0].price_data.unit_amount, 9700);
  assert.equal(catalog.isServiceAvailable('apple_maps'), false, 'the test does not change production availability');
});

test('services billing: active and explicitly restored offers use server-owned prices and a single payment without recurrence', async () => {
  const offers = [
    { service: 'citation_sync', cents: 19700, intake: { business: 'Own Plumbing', address: '123 Main Street', phone: '5551234567' } },
    { service: 'traffic_boost', option: 'starter', cents: 29700, intake: trafficIntake },
    { service: 'traffic_boost', option: 'optimized', cents: 39700, intake: trafficIntake },
    { service: 'aio_package', option: 'core', cents: 79700, intake: { business: 'Own Plumbing', keywords: ['plumber'] } },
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
    assert.match(body.line_items[0].price_data.product_data.description, /paid once\. No automatic renewal\./);
    assert.match(body.success_url, /\/services\?service_paid=/);
    const saved = h.queries.find((q) => q.name === 'create')!.args.data[0];
    assert.equal(saved.cents, offer.cents);
    assert.equal(saved.intake.orderTerms.billing, 'one_time');
  }
});

test('services billing: old traffic tiers and invented options cannot open a new checkout', async () => {
  const h = serviceHarness();
  for (const option of ['growth', 'dominate', 'free', undefined]) {
    await assert.rejects(h.services.startService(account, { client: 'scan:Own Plumbing', service: 'traffic_boost', option, intake: trafficIntake }, origin), /Pick a package/);
  }
  assert.equal(h.payments.length, 0);
  assert.equal(h.queries.some((q) => q.name === 'create'), false);
});

test('AI recommendation billing when restored: retired prices cannot be selected and the $797 sprint saves its brief', async () => {
  const h = serviceHarness(true, ['aio_package']);
  for (const option of ['monthly', 'sprint', 'consensus', 'takeover', undefined]) {
    await assert.rejects(h.services.startService(account, { client: 'scan:Own Plumbing', service: 'aio_package', option, intake: { business: 'Own Plumbing', keywords: ['plumber'] } }, origin), /Pick a package/);
  }
  assert.equal(h.payments.length, 0);
  assert.equal(h.queries.some((q) => q.name === 'create'), false);
  const intake = {
    business: 'Own Plumbing', keywords: ['water heater replacement'], website: 'https://example.com', phone: '8635550100', dispatchPhone: '8635550101',
    address: '123 Main Street', priorityMarkets: ['33801', 'Lakeland'], priorityServices: 'Water heater replacements', moneyPages: ['https://example.com/water-heaters'],
    gbpUrl: 'https://maps.google.com/?cid=123', profileLinks: ['https://yelp.com/biz/example'], accessNotes: 'Owner to send manager invitation.', hours: 'Monday–Friday 8–6',
    dispatchModel: 'Staffed during business hours', pricingRules: 'Written estimate before work.', responseCapacity: 'Next business day for planned work.',
    offers: 'Free replacement estimate', differentiators: 'Direct owner contact', exclusions: 'No septic work', assetFolder: 'https://drive.google.com/drive/folders/example', notes: 'Email the agency contact for approvals.',
  };
  await h.services.startService(account, {
    client: 'scan:Own Plumbing', service: 'aio_package', option: 'core', cents: 1,
    intake: { ...intake, orderTerms: { name: 'Forged premium scope', billing: 'recurring' } },
  }, origin);
  const saved = h.queries.find((q) => q.name === 'create')!.args.data[0];
  assert.equal(saved.cents, 79700);
  assert.equal(saved.intake.option, 'core');
  for (const [key, value] of Object.entries(intake)) assert.deepEqual(saved.intake[key], value, `save ${key} for fulfillment`);
  assert.equal(saved.intake.orderTerms.billing, 'one_time');
  assert.equal(saved.intake.orderTerms.monthly, false);
  assert.match(saved.intake.orderTerms.name, /^Multi-Platform AI Recommendation Sprint/);
  assert.doesNotMatch(saved.intake.orderTerms.name, /Forged/);
  const checkout = h.payments[0][2];
  assert.equal(checkout.mode, 'payment');
  assert.equal(checkout.line_items[0].price_data.unit_amount, 79700);
  assert.equal('recurring' in checkout.line_items[0].price_data, false);
  assert.match(checkout.line_items[0].price_data.product_data.description, /7–10 business days after complete intake and access, plus a 30-day post-deploy re-test/);
  await h.services.confirmService('cs_test_new', account.id);
  assert.equal(h.emails.length, 1);
  assert.match(h.emails[0][1], /Multi-Platform AI Recommendation Sprint.*\$797 paid once/);
  const fulfillment = h.emails[0][2].join('\n');
  for (const value of Object.values(intake)) assert.ok(fulfillment.includes(Array.isArray(value) ? value.join(', ') : value));
  assert.match(fulfillment, /1 AI Discovery & Comparison Hub/);
  const orders = await h.services.ordersFor(admin);
  const displayed = orders.find((o: any) => o.id === saved.id);
  assert.equal(displayed.cents, 79700);
  assert.equal(displayed.monthly, false);
  assert.ok(displayed.intake.includes('Photos and proof folder: ' + intake.assetFolder));
});

test('services billing: optional optimization is server-priced, saved, and included in the fulfillment brief', async () => {
  for (const option of ['starter', 'optimized']) {
    const h = serviceHarness(true);
    const optimized = option === 'optimized';
    await h.services.startService(account, {
      client: 'scan:Own Plumbing', service: 'traffic_boost', option, cents: 1,
      intake: { ...trafficIntake, orderTerms: { name: 'Client-forged scope', billing: 'recurring', profileOptimization: !optimized } },
    }, origin);
    const saved = h.queries.find((q) => q.name === 'create')!.args.data[0];
    const description = h.payments[0][2].line_items[0].price_data.product_data.description;
    assert.equal(saved.cents, optimized ? 39700 : 29700);
    assert.equal(saved.intake.orderTerms.profileOptimization, optimized);
    assert.equal(saved.intake.orderTerms.billing, 'one_time');
    assert.doesNotMatch(saved.intake.orderTerms.name, /Client-forged/);
    assert.equal(description.includes('Includes AI Search Listing Optimization: one-time Google Business Profile optimization for AI Overviews and AI search.'), optimized);
    const confirmed = await h.services.confirmService('cs_test_new', account.id);
    assert.equal(confirmed.bookingUrl, null);
    assert.equal(h.emails.length, 1);
    const [to, subject, lines] = h.emails[0];
    assert.equal(to, 'fulfillment@example.com');
    assert.match(subject, optimized ? /\$397 paid once/ : /\$297 paid once/);
    assert.match(lines.join('\n'), /Payment: paid once; no automatic renewal\./);
    assert.equal(lines.some((line: string) => line.startsWith('Included add-on:')), optimized);
    const orders = await h.services.ordersFor(admin);
    const order = orders.find((o: any) => o.id === saved.id);
    assert.equal(order.profileOptimization, optimized);
    assert.equal(order.purchaseTerm, '30-day sprint · paid once');
    assert.equal(order.intake.some((line: string) => line.startsWith('Included add-on:')), optimized);
  }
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
  Object.assign(h.ownerOrder, { serviceType: 'traffic_boost', cents: 39700, intake: { option: 'optimized', orderTerms: catalog.newServiceOrderTerms(catalog.SERVICES.traffic_boost, catalog.optionOf(catalog.SERVICES.traffic_boost, 'optimized')) } });
  h.paymentOverrides.amount_subtotal = 29700;
  await assert.rejects(h.services.confirmService('cs_test_owner', account.id), isStatus(409));
  assert.equal(h.ownerOrder.status, 'awaiting_payment');
  assert.equal(h.queries.some((q) => q.name === 'move'), false);
  assert.equal(h.emails.length, 0);
});
