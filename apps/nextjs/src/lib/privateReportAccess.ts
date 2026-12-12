import { randomBytes } from 'node:crypto';

export type PrivateReportConfig = { ownerId: string; scanId: string };
export type PrivateReportViewer = { id: string; role?: string };

/** No account or scan identifiers belong in this public repository. Missing configuration closes access. */
export function privateReportConfiguration(
  env: Record<string, string | undefined> = process.env,
): PrivateReportConfig | null {
  const ownerId = env.PRIVATE_REPORT_OWNER_ID?.trim();
  const scanId = env.PRIVATE_REPORT_SCAN_ID?.trim();
  if (!ownerId || !scanId || !/^[a-zA-Z0-9_-]+$/.test(ownerId) || !/^[a-zA-Z0-9_-]+$/.test(scanId)) return null;
  return { ownerId, scanId };
}

export function isPrivateReportViewer(
  config: PrivateReportConfig | null,
  scanId: string,
  viewer: PrivateReportViewer,
  agent: boolean,
): boolean {
  return !!config && !agent && viewer.role !== 'BLOCKED'
    && config.scanId === scanId && config.ownerId === viewer.id;
}

function privateHeaders(nonce?: string) {
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'private, no-store, max-age=0',
    'CDN-Cache-Control': 'no-store',
    'Vercel-CDN-Cache-Control': 'no-store',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Vary': 'Cookie',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  });
  headers.set('Content-Security-Policy', [
    "default-src 'none'",
    nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
    "style-src 'unsafe-inline'",
    "img-src data:",
    "font-src data:",
    "connect-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; '));
  return headers;
}

export type PrivateReportDependencies = {
  config: PrivateReportConfig | null;
  scanId: string;
  /** A closed set, never a caller-supplied redirect URL. */
  view?: 'dashboard' | 'executive';
  agent: boolean;
  getViewer: () => Promise<PrivateReportViewer>;
  ownsScan: (scope: PrivateReportConfig) => Promise<boolean>;
  render: (scope: PrivateReportConfig, nonce: string) => Promise<string>;
};

/** The HTML/data loader is deliberately lazy: it cannot run before both identity and ownership checks. */
export async function privateReportResponse(deps: PrivateReportDependencies): Promise<Response> {
  const deny = () => new Response('Not found', { status: 404, headers: privateHeaders() });
  const { config, scanId } = deps;
  if (!config || config.scanId !== scanId || deps.agent) return deny();

  let viewer: PrivateReportViewer;
  try {
    viewer = await deps.getViewer();
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHORIZED') {
      const headers = privateHeaders();
      const suffix = deps.view === 'executive' ? '/executive' : '';
      headers.set('Location', '/login?next=' + encodeURIComponent(`/scans/${scanId}/report-v2${suffix}`));
      return new Response(null, { status: 307, headers });
    }
    return new Response('Report temporarily unavailable', { status: 503, headers: privateHeaders() });
  }

  if (!isPrivateReportViewer(config, scanId, viewer, deps.agent)) return deny();
  try {
    if (!(await deps.ownsScan(config))) return deny();
    const nonce = randomBytes(24).toString('base64');
    const html = await deps.render(config, nonce);
    const headers = privateHeaders(nonce);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(html, { status: 200, headers });
  } catch {
    // Never expose provider errors, database details or a partially rendered report.
    return new Response('Report temporarily unavailable', { status: 503, headers: privateHeaders() });
  }
}
