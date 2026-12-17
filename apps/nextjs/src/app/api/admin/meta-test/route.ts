import { randomUUID } from 'node:crypto';
import { getAuthenticatedUser } from '@/lib/auth';
import { sendMetaConversion } from '@/lib/metaCapi';
import { limit } from '@/lib/limits';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
async function admin() { try { const u = await getAuthenticatedUser(); return u.role === 'ADMIN' ? u : null; } catch { return null; } }
const denied = () => new Response('Administrator access required.', { status: 403, headers: privateHeaders });
export async function GET() {
  if (!(await admin())) return denied();
  return new Response('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Meta test event</title><main style="font:16px system-ui;max-width:540px;margin:60px auto;padding:24px"><h1>Meta test purchase</h1><p>Use the code from Events Manager → Test events. This sends a synthetic, test-only Purchase; no customer data, charge or real order.</p><form method="post"><label for="code">Meta test event code</label><br><input id="code" name="code" required pattern="TEST[0-9]{4,12}" placeholder="TEST12345" style="padding:12px;margin:12px 0"><br><button style="padding:12px">Send test purchase</button></form></main>', { headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
}
export async function POST(req: Request) {
  const u = await admin();
  if (!u) return denied();
  const origin = req.headers.get('origin');
  if (!origin || origin !== new URL(req.url).origin && !['https://www.stakeoutsearch.com','https://stakeoutsearch.com'].includes(origin)) return denied();
  const form = await req.formData().catch(() => null);
  const code = form?.get('code');
  if (typeof code !== 'string' || !/^TEST\d{4,12}$/.test(code)) return Response.json({ ok: false, message: 'Valid Meta Test Events code required.' }, { status: 400, headers: privateHeaders });
  await limit('meta-test-purchase', u.id, 3, 3600);
  const id = 'meta-test-' + randomUUID();
  const result = await sendMetaConversion({ name: 'Purchase', id, page: '/pricing', email: 'synthetic-test@example.com', context: { meta_measurement: 'yes', meta_ua: 'Stakeout Search synthetic conversion test' }, cents: 100, currency: 'USD', product: 'diagnostic-test' }, code);
  return Response.json({ ...result, eventId: id, testOnly: true }, { status: result.ok ? 200 : 502, headers: privateHeaders });
}
