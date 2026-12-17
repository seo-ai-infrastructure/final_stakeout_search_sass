/** Public browser tracking only, after an affirmative advertising measurement choice. */
export const META_PIXEL_ID = (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim();
export const META_CONSENT = 'so_meta_measurement';
export const META_PAGES = ['/', '/lab', '/serp-xray', '/pricing', '/pocket-test', '/demo', '/truth', '/vs-scraper-credits', '/privacy', '/stakeout-office', '/webinars', '/webinars/green-grids-dead-phones'];
type Pixel = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue?: unknown[][]; push?: Pixel; loaded?: boolean; version?: string };
const globals = () => window as unknown as { fbq?: Pixel; _fbq?: Pixel };
export function metaPublicPath(path: string) { return META_PAGES.includes(path.replace(/\/$/, '') || '/'); }
export function metaGpc() { return typeof navigator !== 'undefined' && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true; }
export function metaChoice(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.cookie.split('; ').find(s => s.startsWith(META_CONSENT + '='))?.split('=')[1];
}
export function metaSafePage() {
  if (typeof window === 'undefined' || !/^(www\.)?stakeoutsearch\.com$/.test(location.hostname) || !metaPublicPath(location.pathname)) return false;
  // URLs with purchase receipts, authentication tokens or unspecified query parameters are never sent.
  return Array.from(new URLSearchParams(location.search).keys()).every(key => /^(utm_[a-z_]+|fbclid|gclid|msclkid)$/i.test(key));
}
let initialized = false;
export function metaTrack(name: string, params: Record<string, unknown> = {}, id?: string) {
  if (!/^\d{8,20}$/.test(META_PIXEL_ID) || !metaSafePage() || metaGpc() || metaChoice() !== 'yes') return;
  const w = globals();
  if (!w.fbq) {
    const fn: Pixel = (...args: unknown[]) => { if (fn.callMethod) fn.callMethod(...args); else fn.queue!.push(args); };
    fn.queue = []; fn.push = fn; fn.loaded = true; fn.version = '2.0';
    w.fbq = w._fbq = fn;
    const script = document.createElement('script');
    script.async = true; script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);
  }
  if (!initialized) { w.fbq('set', 'autoConfig', false, META_PIXEL_ID); w.fbq('init', META_PIXEL_ID); initialized = true; }
  w.fbq('consent', 'grant');
  w.fbq('trackSingle', META_PIXEL_ID, name, params, ...(id ? [{ eventID: id }] : []));
}
export function metaRevoke() {
  if (typeof window !== 'undefined') globals().fbq?.('consent', 'revoke');
}
