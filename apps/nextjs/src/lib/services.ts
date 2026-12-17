import { randomUUID } from 'node:crypto';
import { db, type Prisma } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { getListed } from '@stakeout/core/citeSites';
import { weekOf, type GbpLocation } from '@stakeout/core/gbp';
import { postproxy, postproxyConfigured } from './postproxy';
import { readLocation } from './gbpAdmin';
import { get as gbpGet } from './gbpExtras';
import { stripe } from './stripe';
import { pocketCustomer } from './pocket';
import { appUrl, mailerConfigured, sendNoticeEmail } from './mailer';
import { paymentAlertRecipients } from './billing';
import { usd } from './pricing';

/**
 * Agency partner services for a client location. Partner tiers offer either one prepaid month
 * or explicit monthly auto-renewal; other services remain one-time purchases. Each order keeps
 * its purchased scope and billing terms, from checkout through fulfillment and delivery reports.
 */

export { SERVICES, STATUSES, isService, servicesOpen, servicesGate, intakeOf, intakeLines, optionOf } from './serviceCatalog';
export type { Service, ServiceType, Status, CitationIntake, AppleIntake, TrafficIntake, AioIntake, ConsultIntake } from './serviceCatalog';
import { SERVICES, STATUSES, CONSULT_BOOKING_URL, PARTNER_OFFER_VERSION, isService, isServiceAvailable, intakeOf, intakeLines, optionOf, line, httpUrl, pickPhotos, newServiceOrderTerms, serviceOrderTerms, serviceOrderSummary, type AioIntake, type MediaItem, type Service, type ServiceBilling, type ServiceOrderTerms } from './serviceCatalog';

/** A client: one of the account's Google listings, or a business it has scanned but not connected. */
export type Client = { id: string; name: string; profile: string | null; location: string | null; placeId: string | null; source: 'listing' | 'scans' };
type Profile = { id: string; name: string; platform: string };
type Placement = { id: string; name: string; metadata?: { place_id?: string } };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const byName = (a: Client, b: Client) => a.name.localeCompare(b.name);

/** The account's clients: its Google listings (an admin sees every connected one), then businesses from its scans. */
export async function clientsFor(u: { id: string; role: string }): Promise<Client[]> {
  const admin = u.role === 'ADMIN';
  let listings: Client[] = [];
  if (postproxyConfigured()) {
    const accounts = await db.gbpAccount.findMany({ where: admin ? { profileId: { not: null } } : { userId: u.id }, select: { profileId: true } });
    const own = new Set(accounts.map((a) => a.profileId));
    const all = await postproxy<{ data: Profile[] }>('/api/profiles').catch(() => ({ data: [] as Profile[] }));
    const profiles = (all.data ?? []).filter((p) => p.platform === 'google_business' && (admin || own.has(p.id)));
    const places = await Promise.all(
      profiles.map((p) =>
        postproxy<{ data: Placement[] }>('/api/profiles/' + encodeURIComponent(p.id) + '/placements')
          .then((r) => (r.data ?? []).map((l): Client => ({ id: l.id, name: l.name, profile: p.id, location: l.id, placeId: l.metadata?.place_id ?? null, source: 'listing' })))
          .catch(() => [] as Client[]),
      ),
    );
    const seenIds = new Set<string>();
    listings = places.flat().filter((c) => !seenIds.has(c.id) && Boolean(seenIds.add(c.id)));
  }
  const scans = await db.gridScan.findMany({
    where: { userId: u.id, createdAt: { gte: new Date(Date.now() - 180 * 86400000) } },
    orderBy: { createdAt: 'desc' },
    select: { targetBusiness: true, targetPlaceId: true },
    take: 500,
  });
  const seen = new Set(listings.map((l) => norm(l.name)));
  const fromScans: Client[] = [];
  for (const s of scans) {
    const name = s.targetBusiness.trim();
    if (!name || seen.has(norm(name))) continue;
    seen.add(norm(name));
    fromScans.push({ id: 'scan:' + name, name, profile: null, location: null, placeId: s.targetPlaceId ?? null, source: 'scans' });
  }
  return [...listings.sort(byName), ...fromScans.sort(byName)].slice(0, 400);
}

export type Listing = {
  name: string;
  address: string;
  phone: string;
  website: string;
  category: string;
  hours: string;
  description: string;
  logo: string | null;
  /** Up to ten of the listing's own photos, cover first: the full-size link and a thumbnail. */
  photos: { url: string; thumb: string }[];
  mapsUrl: string | null;
};
export type ScanSummary = {
  id: string;
  keyword: string;
  gridSize: number;
  at: string;
  /** Points in the outer band of the grid (further from the centre than half its radius). */
  outerPins: number;
  /** Of those, the ones where the business was not in the top 3 local results. */
  weakOuterPinsCount: number;
  weakZipCodes: string[];
  trackedKeywords: string[];
  aioCitedDomains: string[];
};
export type Context = { client: Client; listing: Listing | null; listingProblem: string | null; scan: ScanSummary | null };

const mapsUrl = (placeId: string) => 'https://www.google.com/maps/place/?q=place_id:' + encodeURIComponent(placeId);
const SHORT_DAY = (d: string) => d.slice(0, 1) + d.slice(1, 3).toLowerCase();
/** "Mon 08:00–17:00; Tue …", or '' when Google has no hours. */
function hoursText(loc: GbpLocation): string {
  const week = weekOf(loc);
  if (!week) return '';
  return week
    .map((d) => `${SHORT_DAY(d.day)} ${d.closed ? 'closed' : d.allDay ? 'open 24 hours' : [{ open: d.open, close: d.close }, ...(d.more ?? [])].map((x) => `${x.open}–${x.close}`).join(', ')}`)
    .join('; ');
}
function addressText(loc: GbpLocation): string {
  const a = loc.storefrontAddress;
  if (!a) return '';
  return [...(a.addressLines ?? []), a.locality, [a.administrativeArea, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
type Media = { mediaItems?: MediaItem[] };

/**
 * What the order forms start from: the client's Google listing as it is now, and a summary of its
 * latest finished scan (on this account): the weak points of the outer band and their ZIP codes,
 * the keywords tracked for it, and the sites Google's AI Overviews cited.
 */
export async function clientContext(u: { id: string; role: string }, clientId: string): Promise<Context> {
  const client = (await clientsFor(u)).find((c) => c.id === clientId);
  if (!client) throw new InputError('Unknown client.', 404);
  let listing: Listing | null = null;
  let listingProblem: string | null = null;
  if (client.profile && client.location) {
    try {
      const t = { profile: client.profile, location: client.location };
      const [loc, media] = await Promise.all([
        readLocation(t.profile, t.location),
        gbpGet<Media>(t, 'media', { page_size: '100' })
          .then((r) => r.mediaItems ?? [])
          .catch(() => [] as MediaItem[]),
      ]);
      const logo = (media.find((m) => m.locationAssociation?.category === 'LOGO') ?? media.find((m) => m.locationAssociation?.category === 'PROFILE'))?.googleUrl ?? null;
      listing = {
        name: loc.title ?? client.name,
        address: addressText(loc),
        phone: loc.phoneNumbers?.primaryPhone ?? '',
        website: loc.websiteUri ?? '',
        category: loc.categories?.primaryCategory?.displayName ?? '',
        hours: hoursText(loc),
        description: typeof loc.profile?.description === 'string' ? loc.profile.description.trim() : '',
        logo,
        photos: pickPhotos(media, logo),
        mapsUrl: client.placeId ? mapsUrl(client.placeId) : null,
      };
    } catch (e) {
      listingProblem = e instanceof Error ? e.message : 'Could not read the listing.';
    }
  }
  const match = { userId: u.id, OR: [...(client.placeId ? [{ targetPlaceId: client.placeId }] : []), { targetBusiness: { equals: client.name, mode: 'insensitive' as const } }] };
  const latest = await db.gridScan.findFirst({
    where: { ...match, status: { in: ['COMPLETED', 'PARTIAL'] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, keyword: true, gridSize: true, createdAt: true, targetDomain: true },
  });
  let scan: ScanSummary | null = null;
  if (latest) {
    const [pins, kws] = await Promise.all([
      db.gridPin.findMany({ where: { scanId: latest.id, status: 'COMPLETED' }, select: { rowIdx: true, colIdx: true, rankFound: true, zip: true, hasAiOverview: true, aiCitations: true } }),
      db.gridScan.findMany({ where: match, orderBy: { createdAt: 'desc' }, distinct: ['keyword'], select: { keyword: true }, take: 10 }),
    ]);
    const c = (latest.gridSize - 1) / 2;
    const outer = pins.filter((p) => Math.max(Math.abs(p.rowIdx - c), Math.abs(p.colIdx - c)) > c / 2);
    const weak = outer.filter((p) => p.rankFound == null || p.rankFound > 3);
    const zips = new Map<string, number>();
    for (const p of weak) if (/^\d{5}$/.test(p.zip)) zips.set(p.zip, (zips.get(p.zip) ?? 0) + 1);
    const cited = getListed(pins, latest.targetDomain ?? listing?.website ?? null);
    scan = {
      id: latest.id,
      keyword: latest.keyword,
      gridSize: latest.gridSize,
      at: latest.createdAt.toISOString(),
      outerPins: outer.length,
      weakOuterPinsCount: weak.length,
      weakZipCodes: [...zips.entries()].sort((a, b) => b[1] - a[1]).map(([z]) => z),
      trackedKeywords: kws.map((k) => k.keyword),
      aioCitedDomains: [...cited.act, ...cited.others].filter((s) => !s.own).sort((a, b) => b.answers - a.answers).map((s) => s.site).slice(0, 12),
    };
  }
  return { client, listing, listingProblem, scan };
}

type Buy = { service?: unknown; option?: unknown; billing?: unknown; intake?: unknown };
const partnerType = (type: string) => type === 'traffic_boost' || type === 'aio_package';
const endedSubscription = (status: string | undefined) => status === 'canceled' || status === 'incomplete_expired';
type CheckoutState = { state: 'pending' | 'open' | 'expired'; request: Record<string, unknown>; url?: string };
type SubscriptionState = { status: string; customerId: string | null; currentPeriodStart: string | null; currentPeriodEnd: string | null; paidThrough: string | null; cancelAtPeriodEnd: boolean; latestInvoiceId: string | null; latestInvoiceStatus: string | null; resumeStatus?: string };
const orderIntake = (order: { intake: unknown }) => (order.intake ?? {}) as Record<string, unknown>;
const checkoutState = (order: { intake: unknown }) => orderIntake(order).checkoutState as CheckoutState | undefined;
const subscriptionState = (order: { intake: unknown }) => orderIntake(order).subscriptionState as SubscriptionState | undefined;
type PreparedService = { id: string; svc: Service; client: { id: string; name: string; placeId?: string | null }; cents: number; terms: ServiceOrderTerms; name: string; intake: Record<string, unknown> };

/** Reserve before provider IO. A retry reuses the saved request and idempotency key, never a second subscription. */
async function startPartnerCheckout(u: { id: string; email: string }, item: PreparedService, origin: string, metaContext: Record<string, string> = {}): Promise<{ url: string }> {
  const locationKey = item.client.placeId ? 'place:' + item.client.placeId : item.client.id;
  const customer = await knownCustomer(u.id);
  const monthly = item.terms.billing === 'monthly';
  const metadata = { kind: 'service', orderId: item.id, service: item.svc.type, userId: u.id, billing: item.terms.billing, offerVersion: PARTNER_OFFER_VERSION, ...metaContext };
  const request: Record<string, unknown> = {
    mode: monthly ? 'subscription' : 'payment', client_reference_id: u.id,
    ...(customer ? { customer } : { customer_email: u.email }), metadata,
    ...(monthly ? { subscription_data: { metadata } } : { payment_intent_data: { description: item.name + ' for ' + item.client.name, metadata } }),
    line_items: [{ quantity: 1, price_data: {
      currency: 'usd', unit_amount: item.cents,
      ...(monthly ? { recurring: { interval: 'month' } } : {}),
      product_data: { name: 'Stakeout Search · ' + item.name, description: `For ${item.client.name}. One business location. ${monthly ? 'Renews monthly until canceled; cancellation takes effect at the end of the paid billing period.' : 'One month of delivery; paid once with no automatic renewal.'} Ad spend included.` },
    } }],
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    success_url: origin + '/services?service_paid={CHECKOUT_SESSION_ID}',
    cancel_url: origin + '/services?service_paid=cancelled&service_cancel=' + encodeURIComponent(item.id),
  };
  const reserved = await db.$transaction(async (tx) => {
    // Account-scoped locking also serializes aliases for the same physical location.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('partner-services'), hashtext(${u.id}))`;
    const existing = await tx.serviceOrder.findMany({ where: {
      userId: u.id, serviceType: { in: ['traffic_boost', 'aio_package'] },
      OR: [{ locationId: item.client.id }, { intake: { path: ['locationKey'], equals: locationKey } }],
    }, orderBy: { createdAt: 'desc' } });
    for (const order of existing) {
      if (order.stripeRef.startsWith('sub_') && !endedSubscription(subscriptionState(order)?.status)) return order;
      const pending = checkoutState(order);
      if (order.status !== 'awaiting_payment' || !pending || pending.state === 'expired') continue;
      return order;
    }
    return tx.serviceOrder.create({ data: {
      id: item.id, userId: u.id, locationId: item.client.id, clientName: item.client.name, serviceType: item.svc.type,
      stripeRef: 'pending:' + item.id, checkoutId: 'pending:' + item.id, cents: item.cents,
      intake: { ...item.intake, locationKey, checkoutState: { state: 'pending', request } } as Prisma.InputJsonValue,
    } });
  });
  if (reserved.stripeRef.startsWith('sub_')) {
    await serviceSubEvent(reserved.stripeRef);
    const updated = await db.serviceOrder.findUniqueOrThrow({ where: { id: reserved.id } });
    if (endedSubscription(subscriptionState(updated)?.status)) return startPartnerCheckout(u, item, origin, metaContext);
    throw new InputError('This location already has monthly partner billing. Manage that order or contact support to change tiers.', 409);
  }
  const saved = checkoutState(reserved)!;
  const sameChoice = reserved.serviceType === item.svc.type && serviceOrderTerms(reserved.serviceType, orderIntake(reserved)).billing === item.terms.billing && reserved.cents === item.cents;
  const recovered = reserved.checkoutId.startsWith('cs_')
    ? { session: await stripe<Session>('/checkout/sessions/' + encodeURIComponent(reserved.checkoutId)), released: false }
    : reserved.id !== item.id ? await recoverReservedCheckout(reserved) : { session: null, released: false };
  if (recovered.released) return startPartnerCheckout(u, item, origin, metaContext);
  if (recovered.session) {
    const current = recovered.session;
    if (current.status === 'expired') {
      await serviceCheckoutExpired(current.id);
      return startPartnerCheckout(u, item, origin, metaContext);
    }
    if (current.status === 'complete') return { url: origin + '/services?service_paid=' + encodeURIComponent(current.id) };
    if (!sameChoice) throw new InputError('A checkout is already open for this location. Cancel that checkout before choosing a different tier or billing option.', 409);
    if (current.status === 'open' && current.url) return { url: current.url };
    throw new InputError('This checkout is still being processed. Retry shortly or contact support.', 409);
  }
  if (!sameChoice) throw new InputError('A checkout is already reserved for this location. Cancel it before choosing a different tier or billing option.', 409);
  const made = await stripe<Session>('/checkout/sessions', 'POST', saved.request, 'partner-service-' + reserved.id);
  if (!made.id?.startsWith('cs_') || !made.url) throw new InputError('Checkout did not return a payment page. Retry to resume the same order.', 502);
  // A fast webhook may already have bound and paid this reservation. Never overwrite its state.
  await db.serviceOrder.updateMany({ where: { id: reserved.id, checkoutId: reserved.checkoutId, status: 'awaiting_payment' }, data: {
    checkoutId: made.id, stripeRef: made.id,
    intake: { ...orderIntake(reserved), checkoutState: { ...saved, state: 'open', url: made.url } } as Prisma.InputJsonValue,
  } });
  return { url: made.url };
}

/** The Stripe customer an account already has (a plan, a credit subscription or a pocket test), whose saved card checkout then offers. */
async function knownCustomer(userId: string): Promise<string | null> {
  const [g, c] = await Promise.all([db.gbpSub.findUnique({ where: { userId }, select: { customerId: true } }), db.creditSub.findUnique({ where: { userId }, select: { customerId: true } })]);
  return g?.customerId ?? c?.customerId ?? (await pocketCustomer(userId).catch(() => null));
}

/**
 * Stripe Checkout with server-owned pricing and explicit billing choice. A partner checkout
 * covers one tier at one client location, either prepaid once or renewing monthly. Other services
 * remain one-time purchases, and existing paid bundles retain their original fulfillment path.
 */
export async function startService(u: { id: string; email: string; role: string }, body: Buy & { client?: unknown; items?: unknown }, origin: string, metaContext: Record<string, string> = {}): Promise<{ url: string }> {
  const asked: Buy[] = Array.isArray(body.items) ? (body.items as Buy[]).slice(0, Object.keys(SERVICES).length) : [body];
  if (!asked.length) throw new InputError('Pick at least one product.');
  // Only this explicit Apple intake can start without an existing account-owned client.
  // Never turn an unknown or foreign client ID into a new-business order.
  const manualApple = body.client === 'manual:apple_maps';
  if (manualApple && (asked.length !== 1 || asked[0]?.service !== 'apple_maps')) throw new InputError('New-business intake is available for one Apple Maps listing setup at a time.');
  const found = manualApple ? undefined : (await clientsFor(u)).find((c) => c.id === body.client);
  const seen = new Set<string>();
  const lines = asked.map((b) => {
    if (!isService(b.service)) throw new InputError('Unknown service.');
    if (!isServiceAvailable(b.service)) throw new InputError('This service is temporarily unavailable for new orders.', 409);
    if (seen.has(b.service)) throw new InputError('Each product can be in an order once.');
    seen.add(b.service);
    const svc = SERVICES[b.service], opt = optionOf(svc, b.option);
    if (b.billing !== undefined && b.billing !== 'one_time' && b.billing !== 'monthly') throw new InputError('Choose one month or monthly auto-renewal.');
    const billing: ServiceBilling = b.billing === 'monthly' ? 'monthly' : 'one_time';
    if (!found && svc.type !== 'consultation' && !manualApple) throw new InputError('Pick a client first.');
    const checked = intakeOf(svc.type, b.intake);
    if (svc.type === 'aio_package' && opt?.key === 'full_stack') {
      const campaign = checked as AioIntake;
      if (!campaign.zips.length) throw new InputError('Give at least one five-digit ZIP code for the local campaign.');
      if (!httpUrl(campaign.url)) throw new InputError('Give the campaign destination link, starting with https://.');
    }
    const id = randomUUID();
    const client = manualApple ? { id: 'manual:apple_maps:' + id, name: checked.business } : svc.type === 'consultation' && !found ? { id: 'consultation', name: checked.business } : found!;
    const terms = newServiceOrderTerms(svc, opt, billing);
    return { id, svc, client, cents: billing === 'monthly' ? opt!.recurringCents! : opt?.cents ?? svc.cents, terms, name: terms.name, intake: { ...checked, ...(opt ? { option: opt.key } : {}), orderTerms: terms } };
  });
  if (lines.some((item) => partnerType(item.svc.type))) {
    if (lines.length !== 1) throw new InputError('Choose one partner tier per business location. Tier 2 includes Tier 1; consultations are ordered separately.');
    return startPartnerCheckout(u, lines[0], origin, metaContext);
  }
  const meta = { kind: 'service', orderId: lines[0].id, service: lines.map((l) => l.svc.type).join(','), userId: u.id };
  const about = lines.length > 1 ? `Stakeout services for ${lines[0].client.name}` : `Stakeout ${lines[0].name} for ${lines[0].client.name}`;
  const session = (who: Record<string, unknown>) =>
    stripe<{ id: string; url: string }>(
      '/checkout/sessions',
      'POST',
      {
        mode: 'payment',
        client_reference_id: u.id,
        ...who,
        metadata: meta,
        payment_intent_data: { description: about, metadata: meta },
        line_items: lines.map((l) => ({
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: l.cents,
            product_data: { name: `Stakeout Search · ${l.name}`, description: `For ${l.client.name}. ${l.terms.delivery}; paid once. No automatic renewal.${l.svc.type === 'traffic_boost' ? ' Ad spend included.' : ''}${l.terms.profileOptimization ? ' Includes AI Search Listing Optimization: one-time Google Business Profile optimization for AI Overviews and AI search.' : ''}` },
          },
        })),
        success_url: origin + '/services?service_paid={CHECKOUT_SESSION_ID}',
        cancel_url: origin + '/services?service_paid=cancelled',
      },
      randomUUID(),
    );
  // The card the account already has on file is offered first; should Stripe refuse that, the usual checkout.
  const known = await knownCustomer(u.id);
  const made = known
    ? await session({ customer: known, saved_payment_method_options: { allow_redisplay_filters: ['always', 'limited', 'unspecified'] } }).catch((e) => {
        console.warn('[services] checkout without the saved card:', (e as Error).message);
        return session({ customer_email: u.email });
      })
    : await session({ customer_email: u.email });
  if (!made.url) throw new InputError('Stripe did not open a checkout page. Try again.', 502);
  // One row per product; the first carries the checkout's own id (how a paid checkout is found), the rest hang off it.
  await db.serviceOrder.createMany({
    data: lines.map((l, n) => ({ id: l.id, userId: u.id, locationId: l.client.id, clientName: l.client.name, serviceType: l.svc.type, stripeRef: made.id, checkoutId: n ? made.id + '#' + n : made.id, cents: l.cents, intake: l.intake })),
  });
  return { url: made.url };
}

type Order = Awaited<ReturnType<typeof db.serviceOrder.findUniqueOrThrow>>;

/** Tells the admins a service was paid for, with the order form. Never throws. */
async function alertService(o: Order) {
  try {
    if (!mailerConfigured()) return;
    const buyer = await db.user.findUnique({ where: { id: o.userId }, select: { email: true } });
    const t = serviceOrderTerms(o.serviceType, o.intake as Record<string, unknown> | null);
    const price = usd(o.cents) + (t.billing === 'one_time' ? ' paid once' : t.billing === 'monthly' ? ' per month, auto-renewing' : '');
    const lines = [
      `${buyer?.email ?? 'An account'} ordered ${t.name} for ${o.clientName}: ${price}.`,
      ...serviceOrderSummary(t),
      ...intakeLines(o.serviceType, (o.intake ?? {}) as Record<string, unknown>),
      'Set it up, then mark it live and add the delivery report on the Partner Services page. Fulfillment status does not cancel monthly billing.',
      `Stripe: ${o.stripeRef}.`,
    ];
    for (const to of await paymentAlertRecipients())
      await sendNoticeEmail(to, `Service order: ${t.name}, ${o.clientName}, ${price}`, lines, { label: 'Open Partner Services', url: appUrl('/services') }).catch((e) =>
        console.error('[services] order alert not sent to', to, (e as Error).message),
      );
  } catch (e) {
    console.error('[services] order alert failed:', (e as Error).message);
  }
}

type Session = { id: string; url?: string | null; mode?: string; status?: string; payment_status?: string; amount_total?: number; amount_subtotal?: number; currency?: string; client_reference_id?: string; metadata?: Record<string, string>; customer?: string | { id: string } | null; subscription?: string | { id: string } | null };
type ServiceInvoice = { id: string; status?: string; paid?: boolean; currency?: string; amount_paid?: number; lines?: { data?: { period?: { end?: number }; subscription_item?: string | null; parent?: { subscription_item_details?: { subscription_item?: string | null } } }[] } };
type ServiceSubscription = { id: string; status: string; customer: string | { id: string }; metadata?: Record<string, string>; cancel_at_period_end?: boolean; current_period_start?: number; current_period_end?: number; pause_collection?: unknown; latest_invoice?: ServiceInvoice | string | null; items?: { has_more?: boolean; data?: { id: string; quantity?: number; current_period_start?: number; current_period_end?: number; price?: { unit_amount?: number | null; currency?: string; recurring?: { interval?: string; interval_count?: number } } }[] } };
const objectId = (value: string | { id: string } | null | undefined) => typeof value === 'string' ? value : value?.id ?? null;
const isoTime = (seconds: number | null | undefined) => typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
const subscriptionPeriods = (sub: ServiceSubscription) => ({
  start: sub.items?.data?.[0]?.current_period_start ?? sub.current_period_start,
  end: sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end,
});
function sessionMatchesNewOrder(session: Session, order: Order): boolean {
  const terms = serviceOrderTerms(order.serviceType, orderIntake(order));
  return session.metadata?.kind === 'service' && session.metadata.orderId === order.id && session.metadata.userId === order.userId && session.metadata.service === order.serviceType
    && session.metadata.offerVersion === PARTNER_OFFER_VERSION && session.metadata.billing === terms.billing
    && session.client_reference_id === order.userId && session.currency === 'usd' && (session.amount_subtotal ?? session.amount_total) === order.cents
    && terms.unitCents === order.cents && session.mode === (terms.billing === 'monthly' ? 'subscription' : 'payment')
    && (terms.billing === 'monthly' ? !session.subscription || Boolean(objectId(session.subscription)?.startsWith('sub_')) : !session.subscription);
}
function subscriptionBelongsTo(sub: ServiceSubscription, order: Order): boolean {
  return sub.metadata?.kind === 'service' && sub.metadata.orderId === order.id && sub.metadata.userId === order.userId
    && sub.metadata.service === order.serviceType && sub.metadata.billing === 'monthly' && sub.metadata.offerVersion === PARTNER_OFFER_VERSION;
}
function subscriptionPriceMatches(sub: ServiceSubscription, order: Order): boolean {
  const items = sub.items?.data ?? [], item = items[0];
  return items.length === 1 && !sub.items?.has_more && item.quantity === 1 && item.price?.unit_amount === order.cents
    && item.price.currency === 'usd' && item.price.recurring?.interval === 'month' && (item.price.recurring.interval_count ?? 1) === 1;
}
async function readServiceSubscription(id: string): Promise<ServiceSubscription> {
  const sub = await stripe<ServiceSubscription>('/subscriptions/' + encodeURIComponent(id) + '?expand[]=latest_invoice');
  if (typeof sub.latest_invoice === 'string') sub.latest_invoice = await stripe<ServiceInvoice>('/invoices/' + encodeURIComponent(sub.latest_invoice));
  return sub;
}
function monthlyState(order: Order, sub: ServiceSubscription): SubscriptionState {
  const previous = subscriptionState(order), period = subscriptionPeriods(sub), itemId = sub.items?.data?.[0]?.id;
  const invoice = typeof sub.latest_invoice === 'object' ? sub.latest_invoice : null;
  const paidPeriod = invoice?.lines?.data?.some((item) => (item.subscription_item ?? item.parent?.subscription_item_details?.subscription_item) === itemId && typeof item.period?.end === 'number' && item.period.end >= (period.end ?? Infinity));
  // A paid invoice may be settled partly or fully with an existing customer credit balance.
  const paid = subscriptionPriceMatches(sub, order) && invoice?.status === 'paid' && invoice.currency === 'usd' && paidPeriod;
  return {
    status: sub.status, customerId: objectId(sub.customer), currentPeriodStart: isoTime(period.start), currentPeriodEnd: isoTime(period.end),
    paidThrough: paid ? isoTime(period.end) : previous?.paidThrough ?? null,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end), latestInvoiceId: invoice?.id ?? null, latestInvoiceStatus: invoice?.status ?? null,
    ...(previous?.resumeStatus ? { resumeStatus: previous.resumeStatus } : {}),
  };
}

/** Resolve an uncertain create response before releasing or replacing its reservation. */
async function recoverReservedCheckout(order: Order): Promise<{ session: Session | null; released: boolean }> {
  const saved = checkoutState(order);
  if (!saved) throw new InputError('This checkout reservation could not be recovered.', 409);
  const expires = Number(saved.request.expires_at);
  const query = new URLSearchParams({ limit: '100', 'created[gte]': String(Math.floor(order.createdAt.getTime() / 1000) - 60), 'created[lte]': String(expires) });
  if (typeof saved.request.customer === 'string') query.set('customer', saved.request.customer);
  let found: Session | null = null;
  for (let page = 0; page < 20; page++) {
    const result = await stripe<{ data: Session[]; has_more: boolean }>('/checkout/sessions?' + query.toString());
    for (const session of result.data ?? []) {
      if (session.metadata?.orderId !== order.id || session.metadata?.kind !== 'service') continue;
      if (found && found.id !== session.id) throw new InputError('More than one checkout matched this reservation. Contact support before continuing.', 409);
      if (!sessionMatchesNewOrder(session, order)) throw new InputError('Checkout recovery could not verify the saved order.', 409);
      found = session;
    }
    if (!result.has_more) {
      if (found) {
        const resolved = await serviceOrderForSession(found.id, order.userId);
        return { session: resolved.session ?? found, released: false };
      }
      // A new session cannot use this original expires_at once less than 30 minutes remain.
      // Leave an extra minute for a request already in flight, and require a complete provider lookup.
      if (Number.isFinite(expires) && Date.now() / 1000 > expires - 1740) {
        const released = await db.serviceOrder.updateMany({ where: { id: order.id, checkoutId: 'pending:' + order.id, status: 'awaiting_payment' }, data: {
          intake: { ...orderIntake(order), checkoutState: { ...saved, state: 'expired' } } as Prisma.InputJsonValue,
        } });
        if (released.count) return { session: null, released: true };
        throw new InputError('This checkout changed while it was being recovered. Reload your orders.', 409);
      }
      return { session: null, released: false };
    }
    const last = result.data?.at(-1)?.id;
    if (!last) break;
    query.set('starting_after', last);
  }
  throw new InputError('Checkout recovery is incomplete. Contact support before starting another order for this location.', 409);
}

/** Find a checkout even when its webhook arrives before the creation response has been saved. */
async function serviceOrderForSession(sessionId: string, expectUser?: string): Promise<{ order: Order | null; session?: Session }> {
  let order = await db.serviceOrder.findUnique({ where: { checkoutId: sessionId } });
  if (order) {
    if (expectUser && order.userId !== expectUser) throw new InputError('Unknown order.', 404);
    return { order };
  }
  const session = await stripe<Session>('/checkout/sessions/' + encodeURIComponent(sessionId));
  if (session.metadata?.kind !== 'service' || !session.metadata.orderId) return { order: null, session };
  order = await db.serviceOrder.findUnique({ where: { id: session.metadata.orderId } });
  if (!order) return { order: null, session };
  if (expectUser && order.userId !== expectUser) throw new InputError('Unknown order.', 404);
  if ((order.checkoutId !== 'pending:' + order.id && order.checkoutId !== sessionId) || !sessionMatchesNewOrder(session, order)) throw new InputError('Checkout could not be matched to this order.', 409);
  await db.serviceOrder.updateMany({ where: { id: order.id, checkoutId: 'pending:' + order.id, status: 'awaiting_payment' }, data: { checkoutId: sessionId, stripeRef: sessionId } });
  order = await db.serviceOrder.findUniqueOrThrow({ where: { id: order.id } });
  if (order.checkoutId !== sessionId) throw new InputError('Checkout could not be matched to this order.', 409);
  return { order, session };
}

/**
 * Records a paid service checkout, once: the order moves to intake_submitted and the admins get
 * the order form. Called when the buyer comes back from Stripe and again by Stripe's webhook.
 * Null when the checkout is not a service order.
 */
export async function confirmService(sessionId: string, expectUser?: string): Promise<(Order & { bookingUrl: string | null }) | null> {
  const resolved = await serviceOrderForSession(sessionId, expectUser);
  const order = resolved.order;
  if (!order) return null;
  // Every product bought in this checkout (one, or a stack).
  const all = await db.serviceOrder.findMany({ where: { OR: [{ checkoutId: sessionId }, { checkoutId: { startsWith: sessionId + '#' } }] }, orderBy: { checkoutId: 'asc' } });
  const bookingUrl = all.some((o) => o.userId === order.userId && o.serviceType === 'consultation') ? CONSULT_BOOKING_URL || null : null;
  const waiting = all.filter((o) => o.status === 'awaiting_payment');
  if (!waiting.length) return { ...order, bookingUrl };
  const s = resolved.session ?? await stripe<Session>('/checkout/sessions/' + encodeURIComponent(sessionId));
  const paid = s.status === 'complete' && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required');
  const total = all.reduce((n, o) => n + o.cents, 0);
  if (!paid || s.id !== sessionId || s.metadata?.kind !== 'service' || s.metadata?.orderId !== order.id || s.client_reference_id !== order.userId || s.currency !== 'usd' || (s.amount_subtotal ?? s.amount_total) !== total)
    throw new InputError('Payment is pending or could not be matched to this order.', 409);
  const terms = serviceOrderTerms(order.serviceType, orderIntake(order));
  let state: SubscriptionState | undefined;
  if (terms.offerVersion === PARTNER_OFFER_VERSION) {
    if (all.length !== 1 || !sessionMatchesNewOrder(s, order)) throw new InputError('Payment does not match the selected tier and billing option.', 409);
    if (terms.billing === 'monthly') {
      if (!objectId(s.subscription)?.startsWith('sub_')) throw new InputError('The monthly subscription has not been created yet.', 409);
      const subscription = await readServiceSubscription(objectId(s.subscription)!);
      if (subscription.id !== objectId(s.subscription) || !subscriptionBelongsTo(subscription, order) || !subscriptionPriceMatches(subscription, order) || !objectId(subscription.customer) || objectId(s.customer) !== objectId(subscription.customer))
        throw new InputError('Monthly billing could not be matched to this order.', 409);
      state = monthlyState(order, subscription);
      if (subscription.status !== 'active' || subscription.pause_collection || !state.paidThrough || Date.parse(state.paidThrough) <= Date.now())
        throw new InputError('The first monthly payment is not complete yet.', 409);
    }
  }
  const sub = typeof s.subscription === 'string' ? s.subscription : (s.subscription?.id ?? null);
  for (const o of waiting) {
    const moved = await db.serviceOrder.updateMany({ where: { id: o.id, status: 'awaiting_payment' }, data: { status: 'intake_submitted', ...(sub ? { stripeRef: sub } : {}), ...(state ? { intake: { ...orderIntake(o), subscriptionState: state } as Prisma.InputJsonValue } : {}) } });
    if (moved.count) await alertService(await db.serviceOrder.findUniqueOrThrow({ where: { id: o.id } }));
  }
  return { ...(await db.serviceOrder.findUniqueOrThrow({ where: { id: order.id } })), bookingUrl };
}

/** Refetch the current subscription so duplicate or out-of-order webhooks cannot revive unpaid work. */
export async function serviceSubEvent(subscriptionId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const order = await db.serviceOrder.findFirst({ where: { stripeRef: subscriptionId } });
    if (!order || order.status === 'awaiting_payment') return;
    const sub = await readServiceSubscription(subscriptionId);
    const terms = serviceOrderTerms(order.serviceType, orderIntake(order));
    if (terms.offerVersion !== PARTNER_OFFER_VERSION) {
      if (sub.metadata?.userId && sub.metadata.userId !== order.userId) throw new InputError('Monthly billing ownership did not match this order.', 409);
      const next = endedSubscription(sub.status) ? 'completed' : ['past_due', 'unpaid', 'paused'].includes(sub.status) ? 'paused' : order.status === 'paused' ? 'live' : order.status;
      if (await saveSubscriptionState(order, next, monthlyState(order, sub))) return;
    } else {
      if (!subscriptionBelongsTo(sub, order)) throw new InputError('Monthly billing ownership did not match this order.', 409);
      if (await applyServiceSubscription(order, sub)) return;
    }
  }
  throw new InputError('Billing changed during reconciliation. Please retry.', 503);
}

async function saveSubscriptionState(order: Order, status: string, state: SubscriptionState): Promise<boolean> {
  const saved = await db.serviceOrder.updateMany({ where: { id: order.id, status: order.status, updatedAt: order.updatedAt, intake: { equals: order.intake as Prisma.InputJsonValue } }, data: {
    status, intake: { ...orderIntake(order), subscriptionState: state } as Prisma.InputJsonValue,
  } });
  return Boolean(saved.count);
}

async function applyServiceSubscription(order: Order, sub: ServiceSubscription) {
  const state = monthlyState(order, sub);
  const paid = sub.status === 'active' && !sub.pause_collection && subscriptionPriceMatches(sub, order) && Boolean(state.paidThrough && Date.parse(state.paidThrough) > Date.now());
  let status = order.status;
  if (endedSubscription(sub.status)) status = 'completed';
  else if (!paid) {
    if (status !== 'paused' && status !== 'completed') state.resumeStatus = status;
    status = 'paused';
  } else if (status === 'paused' && state.resumeStatus) {
    status = state.resumeStatus;
    delete state.resumeStatus;
  }
  return saveSubscriptionState(order, status, state);
}

/** An expired hosted Checkout releases its reservation only after reading Stripe's actual state. */
export async function serviceCheckoutExpired(sessionId: string) {
  const resolved = await serviceOrderForSession(sessionId);
  const order = resolved.order;
  if (!order || order.status !== 'awaiting_payment' || !checkoutState(order)) return;
  const session = resolved.session ?? await stripe<Session>('/checkout/sessions/' + encodeURIComponent(sessionId));
  if (session.status !== 'expired' || !sessionMatchesNewOrder(session, order)) throw new InputError('This checkout has not expired.', 409);
  await db.serviceOrder.updateMany({ where: { id: order.id, status: 'awaiting_payment', checkoutId: sessionId }, data: {
    intake: { ...orderIntake(order), checkoutState: { ...checkoutState(order), state: 'expired' } } as Prisma.InputJsonValue,
  } });
}

/** Buyer-owned billing actions. Fulfillment admins cannot cancel or open another account's billing. */
export async function serviceBillingAction(u: { id: string }, id: string, action: unknown, origin: string): Promise<{ ok: true } | { url: string }> {
  const order = await db.serviceOrder.findUnique({ where: { id } });
  if (!order || order.userId !== u.id) throw new InputError('Unknown order.', 404);
  if (action === 'cancel_checkout') {
    const saved = checkoutState(order);
    if (order.status !== 'awaiting_payment' || !saved) throw new InputError('This order is already paid or cannot be canceled as an unpaid checkout.', 409);
    if (saved.state === 'expired') return { ok: true };
    let sessionId = order.checkoutId;
    if (sessionId.startsWith('pending:')) {
      const recovered = await recoverReservedCheckout(order);
      if (recovered.released) return { ok: true };
      sessionId = recovered.session?.id ?? (await stripe<Session>('/checkout/sessions', 'POST', saved.request, 'partner-service-' + order.id)).id;
    }
    const session = await stripe<Session>('/checkout/sessions/' + encodeURIComponent(sessionId));
    if (!sessionMatchesNewOrder(session, order) || session.status === 'complete' || session.payment_status === 'paid') throw new InputError('The checkout completed or changed. Reload your orders before changing billing.', 409);
    if (session.status === 'open') await stripe('/checkout/sessions/' + encodeURIComponent(sessionId) + '/expire', 'POST', {}, 'expire-partner-' + order.id);
    await serviceCheckoutExpired(sessionId);
    return { ok: true };
  }
  if (action !== 'cancel' && action !== 'portal') throw new InputError('Unknown billing action.');
  const terms = serviceOrderTerms(order.serviceType, orderIntake(order));
  if (terms.billing !== 'monthly' || order.status === 'awaiting_payment' || !order.stripeRef.startsWith('sub_')) throw new InputError('This order has no monthly subscription to manage.', 409);
  const subscription = await readServiceSubscription(order.stripeRef);
  if (!subscriptionBelongsTo(subscription, order) || subscription.id !== order.stripeRef) throw new InputError('Monthly billing ownership did not match this order.', 409);
  if (action === 'portal') {
    const customer = objectId(subscription.customer);
    if (!customer) throw new InputError('The billing customer could not be found.', 409);
    const configuration = (process.env.STRIPE_SERVICES_PORTAL_CONFIGURATION ?? '').trim();
    const portal = await stripe<{ url: string }>('/billing_portal/sessions', 'POST', { customer, return_url: origin + '/services', ...(configuration ? { configuration } : {}) });
    return { url: portal.url };
  }
  if (!endedSubscription(subscription.status) && !subscription.cancel_at_period_end)
    await stripe('/subscriptions/' + encodeURIComponent(subscription.id), 'POST', { cancel_at_period_end: true, proration_behavior: 'none' }, 'cancel-partner-' + order.id + '-' + randomUUID());
  await serviceSubEvent(subscription.id);
  const updated = await db.serviceOrder.findUniqueOrThrow({ where: { id: order.id } });
  const state = subscriptionState(updated);
  if (!endedSubscription(state?.status) && !state?.cancelAtPeriodEnd) throw new InputError('Cancellation is not confirmed yet. Please retry.', 503);
  return { ok: true };
}

export type OrderView = { id: string; createdAt: string; client: string; service: string; serviceName: string; status: string; cents: number; monthly: boolean; billing: ServiceBilling | 'unknown'; subscriptionStatus: string | null; cancelAtPeriodEnd: boolean; currentPeriodEnd: string | null; canManageBilling: boolean; purchaseTerm: string; profileOptimization: boolean; deliverableUrl: string | null; buyer: string | null; intake: string[] | null };

/** Paid orders, newest first: an admin sees everyone's (to fulfil them), with the order form. */
export async function ordersFor(u: { id: string; role: string }): Promise<OrderView[]> {
  const admin = u.role === 'ADMIN';
  const rows = await db.serviceOrder.findMany({ where: { ...(admin ? {} : { userId: u.id }), status: { not: 'awaiting_payment' } }, orderBy: { createdAt: 'desc' }, take: 200 });
  const emails = admin ? new Map((await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, email: true } })).map((x) => [x.id, x.email])) : new Map<string, string>();
  return rows.map((r) => {
    const t = serviceOrderTerms(r.serviceType, r.intake as Record<string, unknown> | null);
    const billing = subscriptionState(r);
    return {
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      client: r.clientName,
      service: r.serviceType,
      serviceName: t.name,
      status: r.status,
      cents: r.cents,
      monthly: t.monthly,
      billing: t.billing,
      subscriptionStatus: billing?.status ?? null,
      cancelAtPeriodEnd: billing?.cancelAtPeriodEnd ?? false,
      currentPeriodEnd: billing?.currentPeriodEnd ?? null,
      canManageBilling: r.userId === u.id && t.billing === 'monthly' && r.stripeRef.startsWith('sub_') && !endedSubscription(billing?.status),
      purchaseTerm: t.delivery + (t.billing === 'one_time' ? ' · paid once' : t.billing === 'monthly' ? ' · renews monthly until canceled' : ''),
      profileOptimization: t.profileOptimization,
      deliverableUrl: r.deliverableUrl,
      buyer: emails.get(r.userId) ?? null,
      intake: admin ? [...serviceOrderSummary(t), ...(billing ? [`Billing status: ${billing.status}`, `Current billing period ends: ${billing.currentPeriodEnd ?? '(pending)'}`, `Paid through: ${billing.paidThrough ?? '(payment pending)'}`, `Latest invoice: ${billing.latestInvoiceId ?? '(none)'} · ${billing.latestInvoiceStatus ?? '(unknown)'}`, `Cancellation at period end: ${billing.cancelAtPeriodEnd ? 'yes' : 'no'}`] : []), ...intakeLines(r.serviceType, (r.intake ?? {}) as Record<string, unknown>)] : null,
    };
  });
}

/** An admin moves an order along (live, completed, paused) and attaches the proof report. */
export async function updateOrder(u: { role: string }, id: string, body: { status?: unknown; deliverableUrl?: unknown }) {
  if (u.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  const row = await db.serviceOrder.findUnique({ where: { id } });
  if (!row) throw new InputError('Unknown order.', 404);
  if (row.status === 'awaiting_payment') throw new InputError('That order has not been paid.');
  const data: { status?: string; deliverableUrl?: string | null } = {};
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !(STATUSES as readonly string[]).includes(body.status) || body.status === 'awaiting_payment') throw new InputError('Unknown status.');
    data.status = body.status;
  }
  if (body.deliverableUrl !== undefined) {
    const v = line(body.deliverableUrl, 1000);
    if (v && !httpUrl(v)) throw new InputError('The proof link should start with https://.');
    data.deliverableUrl = v || null;
  }
  if (row.serviceType === 'apple_maps' && ['live', 'completed'].includes(data.status ?? row.status)) {
    const report = data.deliverableUrl === undefined ? row.deliverableUrl : data.deliverableUrl;
    if (!report) throw new InputError('Apple Maps orders marked live or completed need a delivery report link containing the live Apple Maps listing URL.');
  }
  await db.serviceOrder.update({ where: { id }, data });
}
