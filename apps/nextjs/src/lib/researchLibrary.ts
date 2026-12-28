import { createHash, randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { privateHeaders } from './privateReportAccess';

// Only metadata belongs in the repository. The account-scoped archive is private.
// Pin exact reviewed bytes before giving a stored HTML document a script nonce.
const files = {
  html: ['Stakeout-Search-Intelligence-Library-V3.1.html', 'text/html; charset=utf-8', 'bb6654f1b04d4f47561a39c9ebee79f6a5241318a8ebef0c69ce4e5a477c1434'],
  csv: ['Stakeout-SEO-Source-Index-V3.1.csv', 'text/csv; charset=utf-8', '2747954a355c59bd5ad5a735916cb912b118d8b756d36d093b1e407dd9a589a5'],
  notes: ['Stakeout-Source-Notes.pdf', 'application/pdf', '2ee3b66d4ba2d6df5ecde476ef510bd95e24a1dc39921b208598014f202cc7e8'],
  pdf: ['Stakeout-Field-Playbooks-V3.pdf', 'application/pdf', '937004c1a096f3172b1ce1be1413f769ed108f2d25cb3826dff16e6a40801f2c'],
} as const;

type FileKind = keyof typeof files;
type Viewer = { id: string; role: string; teamOf: string | null };
export type LibrarySession = { agent: boolean; getViewer: () => Promise<Viewer | null> };

export async function researchScope(session: LibrarySession): Promise<string | null> {
  if (session.agent) return null;
  const user = await session.getViewer().catch(() => null);
  if (!user?.id || user.role !== 'ADMIN' || user.teamOf !== null) return null;
  // The signed-in individual supplies the namespace. Only the reviewer's has assets.
  return 'research-library-v3.1:' + user.id;
}

const unavailable = (status = 404) => new Response(status === 404 ? 'Not found' : 'Preview unavailable', {
  status, headers: privateHeaders(),
});

export async function researchResponse(request: Request, session: LibrarySession,
  read: (scope: string, key: FileKind) => Promise<string | null>) {
  const scope = await researchScope(session);
  if (!scope) return unavailable();
  const selections = new URL(request.url).searchParams.getAll('download');
  const kind = selections[0] ?? 'html';
  if (selections.length > 1 || (kind !== 'html' && kind !== 'csv' && kind !== 'pdf' && kind !== 'notes')) return unavailable();
  const [name, type, digest] = files[kind];
  try {
    const value = await read(scope, kind);
    if (!value) return unavailable();
    const bytes = gunzipSync(Buffer.from(value, 'base64'), { maxOutputLength: 4 * 1024 * 1024 });
    if (createHash('sha256').update(bytes).digest('hex') !== digest) return unavailable(503);
    if (selections.length) {
      const headers = privateHeaders();
      headers.set('Content-Type', type);
      headers.set('Content-Disposition', 'attachment; filename="' + name + '"');
      return new Response(new Uint8Array(bytes), { headers });
    }
    const nonce = randomBytes(18).toString('base64');
    const headers = privateHeaders(nonce);
    headers.set('Content-Type', type);
    headers.set('Content-Security-Policy', headers.get('Content-Security-Policy') + '; media-src data:');
    const bar = `<nav aria-label="Private library" class="wrap" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;padding:12px 0;border-bottom:1px solid var(--line);font-size:13px">
      <a href="/scans">← Dashboard</a>
      <span class="badge" style="--accent:var(--gold);margin-right:auto">Private admin preview</span>
      <a download href="?download=notes">Source notes PDF ↓</a>
      <a download href="?download=pdf">Field guide PDF ↓</a>
      <a download href="?download=csv">Source index CSV ↓</a>
      <a download href="?download=html">Offline HTML ↓</a>
    </nav>`;
    const html = bytes.toString('utf8')
      .replace('<header class="wrap">', bar + '<header class="wrap">')
      .replace(/<script\b/g, '<script nonce="' + nonce + '"');
    return new Response(html, { headers });
  } catch {
    return unavailable(503);
  }
}
