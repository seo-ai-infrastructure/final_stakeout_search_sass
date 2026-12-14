import { db } from '@stakeout/db';
import { getAuthenticatedUser, readScope } from '@/lib/auth';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { bucket, r2 } from '@stakeout/core/r2';
import { recordingManifest, RECORDING_VERSION } from '@stakeout/core/chromeRecording';
import { hostOf } from '@stakeout/core/brandHost';
import { chromeShare } from '@/lib/chromeShare';
import { reelGrant, matchesGrant } from '@/lib/private-reports/reelGrant';
import { errorResponse } from '@/lib/api';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const missing = () => new Response(null, { status: 404, headers });

// Fetching a clip never falls through to a signed-in session when a share
// parameter is present. Check both report grants on every seek and chapter read.
async function clipScope(req: Request, params: URLSearchParams, id: string) {
  const share = params.get('share');
  const clip = params.get('clip');
  if (share === null) {
    if (clip !== null) return null;
    const viewer = await getAuthenticatedUser();
    return viewer ? { scan: readScope(viewer) } : null;
  }
  if (params.getAll('share').length !== 1 || params.getAll('clip').length > 1) return null;
  const current = await chromeShare(share, hostOf(req.headers));
  if (!current) return null;
  const userId = current.ownerId;
  if (clip === null) return { scan: { id: current.scanId, userId, shareToken: share } };
  if (!/^[a-f0-9]{64}$/.test(clip)) return null;
  const prior = await db.gridPin.findFirst({
    where: { id, status: 'COMPLETED', scan: { id: { not: current.scanId }, userId,
      targetType: 'mobile_chrome', status: 'COMPLETED', shareToken: { not: null } } },
    select: { id: true, scanId: true, videoUrl: true, scan: {select: {shareToken: true}} },
  });
  if (!prior || !matchesGrant(clip, reelGrant(share, prior.scan.shareToken, prior.scanId, prior))) return null;
  return { videoUrl: prior.videoUrl, scan: { id: prior.scanId, userId, shareToken: prior.scan.shareToken } };
}

export async function GET(req: Request, context: { params: Promise<{ pinId: string }> }) {
  try {
    const params = new URL(req.url).searchParams;
    const { pinId } = await context.params;
    const scope = await clipScope(req, params, pinId);
    if (!scope) return missing();
    const where = {
      ...scope, id: pinId, status: 'COMPLETED' as const,
      scan: { ...scope.scan, targetType: 'mobile_chrome' as const, status: 'COMPLETED' as const },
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
