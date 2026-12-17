import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { clientKey, emailQuotaKey, limit, limitIp } from '@/lib/limits';
import { requireHuman } from '@/lib/turnstile';
import { metaCheckoutContext, sendMetaConversion } from '@/lib/metaCapi';
import { createXrayToken, readXrayZip, validXrayEmail, xrayEmail, xrayLinkOnly, xraySecret, XRAY_FILENAME } from '@/lib/serpXrayDelivery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const origin = req.headers.get('origin');
    if (origin && origin !== new URL(req.url).origin && !['https://www.stakeoutsearch.com', 'https://stakeoutsearch.com'].includes(origin)) throw new InputError('Invalid request.', 403);
    if (!req.headers.get('content-type')?.includes('application/json')) throw new InputError('Invalid request.');
    if (Number(req.headers.get('content-length')) > 8192) throw new InputError('Invalid request.');
    const raw = await req.text();
    if (raw.length > 8192) throw new InputError('Invalid request.');
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('Invalid request.');
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!validXrayEmail(email)) throw new InputError('Enter a valid email address.');
    // Invisible honeypot, plus existing distributed limits and server-verified Turnstile.
    if (body.website) return Response.json({ ok: true });
    await limitIp(req, 'serp-xray-request', 12, 3600);
    await requireHuman(body.turnstileToken, clientKey(req), 'serp_xray');
    await limit('serp-xray-email', emailQuotaKey(email), 3, 86400);
    await limit('serp-xray-global', 'all', 1500, 3600);
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) throw new Error('XRAY_MAILER_NOT_CONFIGURED');
    const link = 'https://www.stakeoutsearch.com/api/serp-xray/download?token=' + createXrayToken(xraySecret());
    const linkOnly = xrayLinkOnly(email, body.linkOnly === true);
    const attachment = linkOnly ? {} : { attachments: [{ filename: XRAY_FILENAME, content: (await readXrayZip()).toString('base64') }] };
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [email], reply_to: 'support@stakeoutsearch.com',
        ...xrayEmail(link, !linkOnly), ...attachment,
        tags: [{ name: 'source', value: 'serp-xray-download' }],
      }),
      signal: AbortSignal.timeout(15000), cache: 'no-store',
    });
    if (!response.ok) {
      console.error('[serp-xray] Resend refused request:', response.status);
      throw new InputError('We could not send your email. Try again, or choose the download-link-only option.', 502);
    }
    const sent = await response.json().catch(() => ({})) as { id?: string };
    const eventId = typeof sent.id === 'string' ? 'xray-' + sent.id : undefined;
    if (eventId) await sendMetaConversion({ name: 'Lead', id: eventId, page: '/serp-xray', email, context: metaCheckoutContext(req) });
    return Response.json({ ok: true, linkOnly, eventId });
  } catch (e) { return errorResponse(e); }
}
