import { checkPublication } from './checkPatent';
import { createHash, randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { privateHeaders } from './privateReportAccess';

// Only metadata belongs in the repository. The account-scoped archive is private.
// Pin exact reviewed bytes before giving a stored HTML document a script nonce.
const files = {
  html: ['Stakeout-Search-Intelligence-Library-V4.html', 'text/html; charset=utf-8', '3cf41f822a34a92a6f4ba63e9952e1d7c7a90e5677ca61580b6f0d01ff0129d9'],
  csv: ['Stakeout-SEO-Source-Index-V4.csv', 'text/csv; charset=utf-8', '7f7d82ce508a32ace80bbf678665906574c2708b599d67733151c1243c95f39e'],
  notes: ['Stakeout-Source-Notes.pdf', 'application/pdf', '2ee3b66d4ba2d6df5ecde476ef510bd95e24a1dc39921b208598014f202cc7e8'],
  pdf: ['Stakeout-Field-Playbooks-V4.pdf', 'application/pdf', 'c54177cfa429185225b5745200d9c2829a81389f6553e59fd386656ba6671ad2'],
} as const;

type FileKind = keyof typeof files;
type Viewer = { id: string; role: string; teamOf: string | null };
export type LibrarySession = { agent: boolean; getViewer: () => Promise<Viewer | null> };

export async function researchScope(session: LibrarySession): Promise<string | null> {
  if (session.agent) return null;
  const user = await session.getViewer().catch(() => null);
  if (!user?.id || user.role !== 'ADMIN' || user.teamOf !== null) return null;
  // The signed-in individual supplies the namespace. Only the reviewer's has assets.
  return 'research-library-v4:' + user.id;
}

const unavailable = (status = 404) => new Response(status === 404 ? 'Not found' : 'Preview unavailable', {
  status, headers: privateHeaders(),
});

export async function researchResponse(request: Request, session: LibrarySession,
  read: (scope: string, key: FileKind) => Promise<string | null>) {
  const scope = await researchScope(session);
  if (!scope) return unavailable();
  const params = new URL(request.url).searchParams;
  const selections = params.getAll('download');
  const checks = params.getAll('check');
  if (checks.length && (selections.length || checks.length !== 1 || !/^\d{3}$/.test(checks[0]) ||
      request.headers.get('X-Research-Check') !== '1')) return unavailable();
  const kind = selections[0] ?? 'html';
  if (selections.length > 1 || (kind !== 'html' && kind !== 'csv' && kind !== 'pdf' && kind !== 'notes')) return unavailable();
  const [name, type, digest] = files[kind];
  try {
    const value = await read(scope, kind);
    if (!value) return unavailable();
    const bytes = gunzipSync(Buffer.from(value, 'base64'), { maxOutputLength: 4 * 1024 * 1024 });
    if (createHash('sha256').update(bytes).digest('hex') !== digest) return unavailable(503);
    if (checks.length) {
      // Only reviewed IDs from the owner's verified document can cause a request.
      const match = bytes.toString('utf8').match(/<script[^>]* id="dataset"[^>]*>([\s\S]*?)<\/script>/);
      if (!match) return unavailable(503);
      const data: { D: { id: string; number: string; family: string }[] } = JSON.parse(match[1]);
      const record = data.D.find(item => item.id === checks[0]);
      if (!record?.number || !record.family) return unavailable();
      const result = await checkPublication(record.number, record.family);
      if (!result) return unavailable(503);
      const headers = privateHeaders();
      headers.set('Content-Type', 'application/json');
      return new Response(JSON.stringify(result), { headers });
    }
    if (selections.length) {
      const headers = privateHeaders();
      headers.set('Content-Type', type);
      headers.set('Content-Disposition', 'attachment; filename="' + name + '"');
      return new Response(new Uint8Array(bytes), { headers });
    }
    const nonce = randomBytes(18).toString('base64');
    const headers = privateHeaders(nonce);
    headers.set('Content-Type', type);
    headers.set('Content-Security-Policy', headers.get('Content-Security-Policy')!.replace("connect-src 'none'", "connect-src 'self'") + '; media-src data:');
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

