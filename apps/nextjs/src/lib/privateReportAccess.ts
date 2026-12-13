import { randomBytes } from 'node:crypto';

/** Account eligibility is separate from the requested scan's authorization scope. */
export type PrivateReportOwnerConfig = { ownerId: string; scanId?: string };
export type PrivateReportConfig = { ownerId: string; scanId: string };
export type PrivateReportViewer = { id: string; role?: string };
const validIdentifier = (value: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(value);

/** No account or scan identifiers belong in this public repository. Missing configuration closes access. */
export function privateReportConfiguration(
  env: Record<string, string | undefined> = process.env,
): PrivateReportOwnerConfig | null {
  const ownerId = env.PRIVATE_REPORT_OWNER_ID?.trim();
  const scanId = env.PRIVATE_REPORT_SCAN_ID?.trim();
  if (!ownerId || !validIdentifier(ownerId)) return null;
  // The optional legacy seed keeps the existing private shortcut unchanged. It never grants
  // access to a scan and no longer restricts this owner's separate preview workspace.
  return { ownerId, ...(scanId && validIdentifier(scanId) ? { scanId } : {}) };
}

export function isPrivateReportViewer(
  config: PrivateReportOwnerConfig | null,
  scanId: string,
  viewer: PrivateReportViewer,
  agent: boolean,
): boolean {
  return !!config && !agent && viewer.role !== 'BLOCKED'
    && validIdentifier(scanId) && config.ownerId === viewer.id;
}

export function privateHeaders(nonce?: string, studio = false) {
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
    ...(studio ? ["media-src 'self' https://*.r2.cloudflarestorage.com"] : []),
    "connect-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; '));
  return headers;
}

function studioPolicy(nonce: string) {
  return [
    "default-src 'none'", "script-src 'nonce-"+nonce+"'", "style-src 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'",
    "media-src 'self' https://www.stakeoutsearch.com https://*.r2.cloudflarestorage.com",
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'"
  ].join('; ');
}

export function studioDocumentHeaders(nonce: string) {
  const headers = privateHeaders(nonce, true);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Content-Security-Policy', studioPolicy(nonce));
  return headers;
}

export type PrivateReportDependencies = {
  config: PrivateReportOwnerConfig | null;
  scanId: string;
  /** A closed set, never a caller-supplied redirect URL. */
  view?: 'dashboard' | 'executive' | 'studio';
  agent: boolean;
  getViewer: () => Promise<PrivateReportViewer>;
  ownsScan: (scope: PrivateReportConfig) => Promise<boolean>;
  render: (scope: PrivateReportConfig, nonce: string) => Promise<string | {
    body: string | Uint8Array<ArrayBuffer>; type: string; range?: string; redirect?: string;
  }>;
};

/** The HTML/data loader is deliberately lazy: it cannot run before both identity and ownership checks. */
export async function privateReportResponse(deps: PrivateReportDependencies): Promise<Response> {
  const deny = () => new Response('Not found', { status: 404, headers: privateHeaders() });
  const { config, scanId } = deps;
  if ((!config && deps.view !== 'studio') || !validIdentifier(scanId) || deps.agent) return deny();

  let viewer: PrivateReportViewer;
  try {
    viewer = await deps.getViewer();
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHORIZED') {
      const headers = privateHeaders();
      const suffix = deps.view === 'executive' ? '/executive' : deps.view === 'studio' ? '/studio' : '';
      headers.set('Location', '/login?next=' + encodeURIComponent(`/scans/${scanId}/report-v2${suffix}`));
      return new Response(null, { status: 307, headers });
    }
    return new Response('Report temporarily unavailable', { status: 503, headers: privateHeaders() });
  }

  if (!config || !isPrivateReportViewer(config, scanId, viewer, deps.agent)) return deny();
  try {
    const scope = { ownerId: config.ownerId, scanId };
    if (!(await deps.ownsScan(scope))) return deny();
    const nonce = randomBytes(24).toString('base64');
    const html = await deps.render(scope, nonce);
    const headers = privateHeaders(nonce, deps.view === 'studio');
    if (typeof html !== 'string') {
      if (deps.view !== 'studio') return deny();
      if(html.redirect){
        headers.set('Location',html.redirect);
        return new Response(null,{status:307,headers});
      }
      headers.set('Content-Type',html.type);
      if(html.type.startsWith('text/html')) headers.set('Content-Security-Policy', studioPolicy(nonce));
      if (html.type==='video/mp4') headers.set('Accept-Ranges','bytes');
      if (html.range) headers.set('Content-Range',html.range);
      return new Response(html.body,{headers,status:html.range?206:200});
    }
    headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(html, { status: 200, headers });
  } catch {
    // Never expose provider errors, database details or a partially rendered report.
    return new Response('Report temporarily unavailable', { status: 503, headers: privateHeaders() });
  }
}

export type PrivateReportIndexDependencies = {
  config: PrivateReportOwnerConfig | null;
  agent: boolean;
  getViewer: () => Promise<PrivateReportViewer>;
  render: (scope: { ownerId: string }, nonce: string) => Promise<string>;
};

/** The private index cannot read a scan list until the individual account is authorized. */
export async function privateReportIndexResponse(deps: PrivateReportIndexDependencies): Promise<Response> {
  const deny = () => new Response('Not found', { status: 404, headers: privateHeaders() });
  if (!deps.config || deps.agent) return deny();
  let viewer: PrivateReportViewer;
  try {
    viewer = await deps.getViewer();
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHORIZED') {
      const headers = privateHeaders();
      headers.set('Location', '/login?next=' + encodeURIComponent('/private/chrome-reports'));
      return new Response(null, { status: 307, headers });
    }
    return new Response('Report workspace temporarily unavailable', { status: 503, headers: privateHeaders() });
  }
  if (viewer.role === 'BLOCKED' || viewer.id !== deps.config.ownerId) return deny();
  try {
    const nonce = randomBytes(24).toString('base64');
    const html = await deps.render({ ownerId: deps.config.ownerId }, nonce);
    const headers = privateHeaders(nonce);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Content-Security-Policy', headers.get('Content-Security-Policy')!.replace("form-action 'none'", "form-action 'self'"));
    return new Response(html, { status: 200, headers });
  } catch {
    return new Response('Report workspace temporarily unavailable', { status: 503, headers: privateHeaders() });
  }
}

/** Opt-in applies only to the studio. The private index and classic preview keep their own gates. */
export function customerStudioEnabled(
  viewer: PrivateReportViewer & {teamOf?: string | null},
  agent: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (agent || viewer.teamOf || viewer.role === 'BLOCKED' || !validIdentifier(viewer.id)) return false;
  if (env.REPORTING_V2_ENABLED === 'false') return false;
  if (env.REPORTING_V2_ENABLED === 'true') return true;
  if (env.VERCEL_ENV === 'production' && !env.REPORTING_V2_OWNER_IDS?.trim()) return true;
  return !!env.REPORTING_V2_OWNER_IDS?.split(',').some(id => id.trim() === viewer.id);
}

export function studioScanEligible(scan: {targetType:string; status:string; completedPins:number}) {
  return scan.targetType === 'mobile_chrome' && ['COMPLETED','PARTIAL'].includes(scan.status) && scan.completedPins > 0;
}
