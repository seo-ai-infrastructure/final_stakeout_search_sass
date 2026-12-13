import { db } from '@stakeout/db';
import { getAuthenticatedUser, readScope } from '@/lib/auth';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { bucket, r2 } from '@stakeout/core/r2';
import { recordingManifest, RECORDING_VERSION } from '@stakeout/core/chromeRecording';
import { errorResponse } from '@/lib/api';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const missing = () => new Response(null, { status: 404, headers });

// Canvas needs same-origin pixels. Recheck the viewer's scope on every seek.
// Never accept storage paths or client-share tokens as recording authority.
export async function GET(req: Request, context: { params: Promise<{ pinId: string }> }) {
  try {
    const params = new URL(req.url).searchParams;
    if (params.has('share')) return missing();
    const viewer = await getAuthenticatedUser();
    if (!viewer) return missing();
    const where = {
      id: (await context.params).pinId, status: 'COMPLETED' as const,
      scan: { ...readScope(viewer), targetType: 'mobile_chrome' as const, status: 'COMPLETED' as const },
    };
    if (params.has('marks')) {
      const pin = await db.gridPin.findFirst({ where, select: {
        videoUrl: true, hasAiOverview: true,
        recording: { select: { source: true, version: true, phase: true, manifest: true } },
      } });
      const rec = pin?.recording;
      if (!pin?.videoUrl) return missing();
      const data = rec && rec.phase === 'ready' && rec.source === pin.videoUrl && rec.version === RECORDING_VERSION
        ? recordingManifest(rec.manifest, pin.hasAiOverview) : null;
      return Response.json(data?.chapters.map(({ time, type, label }) =>
        ({ time, type, listing: label === 'Business listing' })) ?? [], { headers });
    }
    const pin = await db.gridPin.findFirst({ where, select: {
      videoUrl: true, scanId: true, rowIdx: true, colIdx: true,
    } });
    if (!pin?.videoUrl) return missing();
    const key = pin.videoUrl.startsWith('https://')
      ? decodeURIComponent(new URL(pin.videoUrl).pathname.slice(1)) : pin.videoUrl;
    if (!key.startsWith(`scans/${pin.scanId}/pin_${pin.rowIdx}_${pin.colIdx}/`) || !key.endsWith('.mp4') || key.includes('..')) return missing();
    const range = req.headers.get('range') ?? undefined;
    if (range && !/^bytes=\d{1,12}-\d{0,12}$/.test(range)) return new Response(null, { status: 416, headers });
    const obj = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }),
      { abortSignal: req.signal });
    if (!obj.Body) return missing();
    const responseHeaders = new Headers({ ...headers, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
      'Cross-Origin-Resource-Policy': 'same-origin' });
    if (obj.ContentRange) responseHeaders.set('Content-Range', obj.ContentRange);
    if (obj.ContentLength != null) responseHeaders.set('Content-Length', String(obj.ContentLength));
    return new Response(obj.Body.transformToWebStream(), { status: obj.ContentRange ? 206 : 200, headers: responseHeaders });
  } catch (err) {
    if (err instanceof Error && err.name === 'InvalidRange') return new Response(null, {status: 416, headers});
    return errorResponse(err);
  }
}
