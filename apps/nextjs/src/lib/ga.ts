import { ADS_LEAD, ADS_PURCHASE, ADS_SIGN_UP } from './googleTagManager';
/**
 * Analytics events, in Google's own event format, sent through the site's Google tag (see
 * lib/googleTagManager.ts). They are pushed whether or not the tag has loaded: where it has not
 * (the private pages), they go nowhere.
 */
export function gaEvent(name: string, params: Record<string, unknown> = {}) {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer || [];
  // Google's tag reads the Arguments object itself, so this is its own snippet as written.
  (function gtag() {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  } as (...a: unknown[]) => void)('event', name, params);
}

/**
 * Enhanced conversions: the three conversion events (sign_up, generate_lead, purchase) are also
 * pushed for Tag Manager as "so_sign_up", "so_generate_lead" and "so_purchase", each with the
 * person's email address (user_data.email), which the Google Ads tags in the container hash before
 * it leaves the browser. The privacy policy says so. Nothing else carries an email address.
 */
let knownEmail = '';
const emailOk = (e: string | null | undefined) => (typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim()) ? e.trim().toLowerCase() : '');
/** The signed-in account's email address, kept in memory for a purchase made in this visit. */
export const gaEmail = (email: string | null | undefined) => { knownEmail = emailOk(email) || knownEmail; };
function gaConversion(name: 'sign_up' | 'generate_lead' | 'purchase', params: Record<string, unknown>, email?: string | null) {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer || [];
  const e = emailOk(email) || knownEmail;
  w.dataLayer.push({ event: 'so_' + name, value: undefined, ads_value: undefined, currency: undefined, transaction_id: undefined, ...params, user_data: e ? { email: e } : undefined });
  // To Google Ads' own tag (its group only): the person's email first, which the tag hashes, then the conversion.
  const g = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  } as (...a: unknown[]) => void;
  const to = name === 'purchase' ? ADS_PURCHASE : name === 'sign_up' ? ADS_SIGN_UP : ADS_LEAD;
  if (!to) return; // that conversion is not set up in Google Ads yet
  if (e) g('set', 'user_data', { email: e });
  const { value, ads_value: adsValue, ...rest } = params as { value?: number; ads_value?: number } & Record<string, unknown>;
  // A purchase goes to its own conversion in Google Ads, with the bidding value and the checkout as
  // the transaction (so it is counted once); a sign-up or a lead goes to its own conversion too.
  if (name === 'purchase') g('event', 'conversion', { send_to: ADS_PURCHASE, value: adsValue ?? value, currency: rest.currency ?? 'USD', transaction_id: rest.transaction_id });
  else g('event', 'conversion', { send_to: to });
}

/**
 * THE EVENT LIST. These names and parameters are registered in Google Analytics (key events and
 * custom dimensions), so a rename here must be made there too:
 *   key events:  purchase, sign_up, generate_lead, pocket_test_completed, upgrade_clicked
 *   other events: begin_checkout, view_pricing, map_scan_run, gsc_gbp_connected, mcp_agent_connected, prospecting_brief_generated
 *   custom dimensions: checkout_category, lead_type, integration_type, scan_grid_size, include_aio (event); user_plan_tier (user)
 */
export type CheckoutCategory = 'tripwire' | 'saas_plan' | 'gbp_addon' | 'bulk_briefs' | 'one_time' | 'whitelabel' | 'webinar_replay';
export type PlanTier = 'free_account' | 'scout_97' | 'agency_197' | 'scale_297' | 'max_497';
const TIER: Record<string, PlanTier> = { P_SCOUT: 'scout_97', P_AGENCY: 'agency_197', P_SCALE: 'scale_297', P_MAX: 'max_497' };
export const planTierOf = (plan: string | null | undefined): PlanTier => TIER[plan ?? ''] ?? 'free_account';

/** The signed-in account's plan, as a user property (never its ID or email). */
export function gaUser(plan: string | null | undefined, email?: string | null) {
  if (typeof window === 'undefined') return;
  gaEmail(email);
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer || [];
  (function gtag() {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  } as (...a: unknown[]) => void)('set', 'user_properties', { user_plan_tier: planTierOf(plan) });
}

export const gaSignUp = (email?: string) => { gaEvent('sign_up', { method: 'email', user_plan_tier: 'free_account' }); gaConversion('sign_up', {}, email); };
export const gaLead = (leadType: 'webinar_green_grids', email?: string) => { gaEvent('generate_lead', { lead_type: leadType }); gaConversion('generate_lead', { lead_type: leadType }, email); };
export const gaViewPricing = () => gaEvent('view_pricing');
export const gaUpgradeClicked = () => gaEvent('upgrade_clicked', { checkout_category: 'saas_plan' });
export const gaScanRun = (gridSize: number, aio: boolean, scans = 1) => gaEvent('map_scan_run', { scan_grid_size: `${gridSize}x${gridSize}`, include_aio: aio ? 'true' : 'false', value: scans });
export const gaConnected = (integration: 'gbp' | 'gsc_ga4') => gaEvent('gsc_gbp_connected', { integration_type: integration });
export const gaAgentConnected = () => gaEvent('mcp_agent_connected', { integration_type: 'mcp_key' });
export const gaBrief = () => gaEvent('prospecting_brief_generated', { value: 1 });

/** Off to pay: counts the start of a Stripe checkout (and only that), then goes there. */
export function goPay(url: string, category: CheckoutCategory) {
  try { if (new URL(url, window.location.href).hostname === 'checkout.stripe.com') gaEvent('begin_checkout', { currency: 'USD', checkout_category: category }); } catch { /* go anyway */ }
  window.location.assign(url);
}

const categoryOf = (item: string | undefined): CheckoutCategory => (item === 'pocket' ? 'tripwire' : item && (item in TIER || /^(scout|agency|scale|agency max)$/i.test(item)) ? 'saas_plan' : item === 'ai-agents' || item === 'listings' ? 'gbp_addon' : item && /^(prospect|brief)/.test(item) ? 'bulk_briefs' : 'one_time');

/** A payment, with the amount Stripe took and the checkout as the transaction, so it is counted once. */
export function gaPurchase(p: { id: string; cents: number; item?: string; category?: CheckoutCategory; email?: string | null }) {
  if (!(p.cents > 0) || !p.id) return;
  const value = Number((p.cents / 100).toFixed(2)), category = p.category ?? categoryOf(p.item);
  gaEvent('purchase', { transaction_id: p.id, value, currency: 'USD', checkout_category: category, items: [{ item_id: p.item || 'stakeout', item_name: p.item || 'Stakeout Search', item_brand: 'Stakeout Search', item_category: category, price: value, quantity: 1 }] });
  gaConversion('purchase', { transaction_id: p.id, value, ads_value: adsValue(category, value), currency: 'USD', checkout_category: category }, p.email);
}

/**
 * What a sale is worth to Google Ads' bidding (ads_value), which is not the cash taken (value):
 * a $1 pocket test counts as $15, a monthly plan as four months, a listing add-on as three months,
 * a one-time pack as 90% of its price. A yearly plan, white-label work and a replay count at cash.
 */
export function adsValue(category: CheckoutCategory, value: number): number {
  const x = category === 'tripwire' ? 15 : category === 'saas_plan' ? (value >= 900 ? value : value * 4) : category === 'gbp_addon' ? value * 3 : category === 'bulk_briefs' || category === 'one_time' ? value * 0.9 : value;
  return Number(x.toFixed(2));
}

/** Runs `send` once per browser for `key` (a page reloaded must not count a sale twice). */
export function once(key: string, send: () => void) {
  try {
    if (window.localStorage.getItem('so_ev_' + key)) return;
    window.localStorage.setItem('so_ev_' + key, '1');
  } catch { /* no storage: send anyway */ }
  send();
}

/** The cookie an ad click's ID is kept in until sign-up ("gclid:<id>", "gbraid:<id>" or "wbraid:<id>"). */
export const AD_CLICK_COOKIE = 'so_adclick';
const AD_CLICK_ID = /^[A-Za-z0-9_-]{10,250}$/;
export const adClickOf = (cookie: string | undefined | null): string | null => {
  const m = /^(gclid|gbraid|wbraid):(.+)$/.exec(decodeURIComponent(cookie ?? ''));
  return m && AD_CLICK_ID.test(m[2]) ? m[1] + ':' + m[2] : null;
};
/** Keeps the ad click ID from the address, if there is one, for 90 days. */
export function rememberAdClick() {
  try {
    const q = new URLSearchParams(window.location.search);
    for (const k of ['gclid', 'gbraid', 'wbraid']) {
      const v = q.get(k);
      if (v && AD_CLICK_ID.test(v)) { document.cookie = `${AD_CLICK_COOKIE}=${encodeURIComponent(k + ':' + v)}; Max-Age=${90 * 86400}; Path=/; SameSite=Lax; Secure`; return; }
    }
  } catch { /* nothing to keep */ }
}
