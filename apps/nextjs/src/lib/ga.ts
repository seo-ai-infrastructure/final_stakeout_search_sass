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

/** A payment, with the amount Stripe took and the checkout as the transaction, so it is counted once. */
export function gaPurchase(p: { id: string; cents: number; item?: string }) {
  if (!(p.cents > 0) || !p.id) return;
  gaEvent('purchase', { transaction_id: p.id, value: p.cents / 100, currency: 'USD', items: [{ item_id: p.item || 'stakeout', item_name: p.item || 'Stakeout Search', price: p.cents / 100, quantity: 1 }] });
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
