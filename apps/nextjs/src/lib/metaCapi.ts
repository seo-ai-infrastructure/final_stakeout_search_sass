import 'server-only';
import { createHash } from 'node:crypto';

const cookie = (req: { headers: { get(name: string): string | null } }, name: string) => (req.headers.get('cookie') ?? '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))?.slice(name.length + 1) ?? '';
const browserId = (v: string) => /^fb\.\d+\.\d+\.[A-Za-z0-9_-]{1,300}$/.test(v) ? v : '';
export function metaCheckoutContext(req: { headers: { get(name: string): string | null } }): Record<string, string> {
  if (req.headers.get('sec-gpc') === '1' || cookie(req, 'so_meta_measurement') !== 'yes') return {};
  const fbp = browserId(cookie(req, '_fbp')), fbc = browserId(cookie(req, '_fbc'));
  const ua = (req.headers.get('user-agent') ?? '').slice(0, 400);
  return { meta_measurement: 'yes', ...(fbp ? { meta_fbp: fbp } : {}), ...(fbc ? { meta_fbc: fbc } : {}), ...(ua ? { meta_ua: ua } : {}) };
}
/** No request context (background tasks and tests) means no new opt-in. */
export async function metaRequestContext(): Promise<Record<string, string>> {
  try { const { headers } = await import('next/headers'); return metaCheckoutContext({ headers: await headers() }); } catch { return {}; }
}
export const metaPurchasePage = (kind?: string) => ({ gbp_sprint: '/gbp-sprint', lab_seat: '/lab', pocket: '/pocket-test', webinar_replay: '/webinars', course: '/learn', office: '/stakeout-office', service: '/services', gbp: '/pricing', credits: '/pricing' } as Record<string,string>)[kind ?? ''] ?? '/pricing';
type Conversion = { name: 'Purchase' | 'Lead'; id: string; page: string; email: string | null; context: Record<string, string>; timestamp?: number; cents?: number; currency?: string; product?: string };
const SAFE_PAGES = new Set(['/gbp-sprint','/lab','/serp-xray','/pocket-test','/webinars','/learn','/stakeout-office','/services','/pricing']);
export async function sendMetaConversion(e: Conversion, testEventCode?: string): Promise<{ ok: boolean; status?: number; received?: number; errorCode?: number }> {
  const pixel = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim(), token = process.env.META_CAPI_ACCESS_TOKEN?.trim();
  if (!pixel || !/^\d{8,20}$/.test(pixel) || !token || e.context.meta_measurement !== 'yes' || !SAFE_PAGES.has(e.page)) return { ok: false };
  if (testEventCode !== undefined && !/^TEST\d{4,12}$/.test(testEventCode)) return { ok: false };
  if (e.name === 'Purchase' && (!(Number(e.cents) > 0) || !/^[A-Z]{3}$/.test(e.currency ?? ''))) return { ok: false };
  const email = e.email?.trim().toLowerCase();
  const user_data: Record<string, unknown> = {};
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) user_data.em = [createHash('sha256').update(email).digest('hex')];
  if (browserId(e.context.meta_fbp ?? '')) user_data.fbp = e.context.meta_fbp;
  if (browserId(e.context.meta_fbc ?? '')) user_data.fbc = e.context.meta_fbc;
  if (e.context.meta_ua) user_data.client_user_agent = e.context.meta_ua.slice(0, 400);
  if (!user_data.em && !user_data.fbp && !user_data.fbc) return { ok: false };
  const product = e.product && /^[A-Za-z0-9_,.-]{1,100}$/.test(e.product) ? e.product : undefined;
  try {
    const response = await fetch('https://graph.facebook.com/v23.0/' + pixel + '/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...(testEventCode ? { test_event_code: testEventCode } : {}), data: [{ event_name: e.name, event_id: e.id, event_time: e.timestamp ?? Math.floor(Date.now()/1000), action_source: 'website', event_source_url: 'https://www.stakeoutsearch.com' + e.page, user_data, ...(e.name === 'Purchase' ? { custom_data: { value: Number(e.cents)/100, currency: e.currency, ...(product ? { content_ids: [product], content_type: 'product' } : {}) } } : {}) }] }),
      signal: AbortSignal.timeout(5000), cache: 'no-store',
    });
    const result = await response.json().catch(() => ({})) as { events_received?: number; error?: { code?: number } };
    if (!response.ok) console.warn('[meta-capi] event rejected', e.name, response.status, result.error?.code ?? '');
    else if (!testEventCode) console.info('[meta-capi] accepted', e.name, result.events_received ?? 0);
    return { ok: response.ok && (result.events_received ?? 0) > 0, status: response.status, received: result.events_received, errorCode: result.error?.code };
  } catch { console.warn('[meta-capi] event unavailable', e.name); return { ok: false }; }
}
