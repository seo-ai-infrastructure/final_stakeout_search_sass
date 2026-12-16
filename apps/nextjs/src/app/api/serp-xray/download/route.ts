import { readXrayZip, verifyXrayToken, xraySecret, XRAY_FILENAME } from '@/lib/serpXrayDelivery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };

export async function GET(req: Request) {
  try {
    const token = new URL(req.url).searchParams.get('token') || '';
    if (!verifyXrayToken(token, xraySecret())) return new Response('This download link is invalid or expired. Request a new copy at https://www.stakeoutsearch.com/serp-xray.', { status: 403, headers });
    const data = await readXrayZip();
    return new Response(new Uint8Array(data), {
      headers: { ...headers, 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + XRAY_FILENAME + '"', 'Content-Length': String(data.length) },
    });
  } catch {
    return new Response('Download temporarily unavailable. Please try again later.', { status: 503, headers });
  }
}
