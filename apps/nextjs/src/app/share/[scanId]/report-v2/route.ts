import { randomBytes } from 'node:crypto';
import { hostOf } from '@stakeout/core/brandHost';
import { chromeShare, linkIsLive } from '@/lib/chromeShare';
import { privateHeaders, studioDocumentHeaders } from '@/lib/privateReportAccess';
import { recordingFrame } from '@/lib/private-reports/recordingIndex';
import { renderAdaptiveStudio } from '@/lib/private-reports/renderAdaptiveStudio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request, context: { params: Promise<{ scanId: string }> }) {
  const deny = () => new Response('Not found', { status: 404, headers: privateHeaders() });
  try {
    const { scanId: token } = await context.params;
    const host = hostOf(req.headers);
    const scope = await chromeShare(token, host);
    const params = new URL(req.url).searchParams;
    if (!scope) {
      if (params.has('asset') || params.has('recording') || !(await linkIsLive(token))) return deny();
      // The owner switched this link to the classic report: an address saved while it was 2.0 follows.
      const headers = privateHeaders();
      headers.set('Location', '/share/' + token);
      return new Response(null, { status: 307, headers });
    }
    if (params.has('recording')) return deny();
    const asset = params.get('asset');
    if (asset !== null) {
      // Only indexed stills of this scan. No reviewed bundles, PDFs or arbitrary storage paths.
      if (!asset.startsWith('chapters/') || params.getAll('asset').length !== 1) return deny();
      const frame = await recordingFrame(scope, asset);
      if (!frame) return deny();
      const headers = privateHeaders();
      headers.set('Content-Type', frame.type);
      return new Response(frame.body, { headers });
    }
    const nonce = randomBytes(24).toString('base64');
    const { body } = await renderAdaptiveStudio(scope, nonce, token);
    // Map composition can take a few seconds. Respect revocation while it was being built.
    const current = await chromeShare(token, host);
    if (current?.scanId !== scope.scanId || current.ownerId !== scope.ownerId) return deny();
    return new Response(body, { headers: studioDocumentHeaders(nonce) });
  } catch {
    return new Response('Report temporarily unavailable', { status: 503, headers: privateHeaders() });
  }
}
