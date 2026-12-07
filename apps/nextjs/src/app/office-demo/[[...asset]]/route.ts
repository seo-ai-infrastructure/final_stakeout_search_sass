import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ENTRY = '/office-demo';
const COOKIE = 'stakeout_office_invite';
// A 256-bit bearer invitation is delivered by URL fragment. Rotate this digest to revoke it and its sessions.
const INVITE_DIGEST = Buffer.from('007dbbf51ba24d2c3bacfad737a266898830be8907164bff13ed0b18f83a2f63', 'hex');
const sessionSeconds = 7 * 24 * 60 * 60;

const files: ReadonlyMap<string, string> = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ...['office.js', 'scan.js', 'teams.js', 'staff.js', 'evidence.js', 'handoff.js', 'specialist-panels.js'].map((name): [string, string] => [name, 'text/javascript; charset=utf-8']),
  ...['office.css', 'staff.css', 'evidence.css', 'handoff.css', 'specialist-panels.css'].map((name): [string, string] => [name, 'text/css; charset=utf-8']),
  ['agency-floor.svg', 'image/svg+xml'], ['ops-floor.svg', 'image/svg+xml'],
  ['brooklyn-client-brief.pdf', 'application/pdf'],
]);

type RouteContext = { params: Promise<{ asset?: string[] }> };

function headers(type = 'text/plain; charset=utf-8') {
  return new Headers({
    'Content-Type': type,
    'Cache-Control': 'private, no-store, max-age=0',
    'CDN-Cache-Control': 'no-store',
    'Vercel-CDN-Cache-Control': 'no-store',
    'Vary': 'Cookie',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'self'; frame-ancestors 'self'; form-action 'self'",
  });
}

function accepted(value: string | undefined | null): boolean {
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  return timingSafeEqual(createHash('sha256').update(value).digest(), INVITE_DIGEST);
}

function hasAccess(req: Request): boolean {
  const cookies = req.headers.get('cookie')?.split(';') ?? [];
  return cookies.some(item => {
    const cookie = item.trim();
    return cookie.startsWith(COOKIE + '=') && accepted(cookie.slice(COOKIE.length + 1));
  });
}

function entryPage(errorMessage = '', status = 200): Response {
  // errorMessage is supplied only by this handler, never by the incoming form.
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Stakeout Search · Agency Office</title>
<style>@font-face{font-family:Archivo;src:url(/reports/fonts/archivo.woff2) format("woff2");font-display:swap}*{box-sizing:border-box}html{color-scheme:light}body{margin:0;background:#f6f7f4;color:#14202b;font-family:Archivo,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.top{padding:15px clamp(20px,5vw,70px);display:flex;align-items:center;gap:11px;background:white;border-bottom:1px solid #d7ddd7;font-size:20px;font-weight:700;letter-spacing:-.04em}.top img{width:40px;height:40px}.card{margin:clamp(52px,12vh,118px) auto;padding:clamp(24px,4vw,42px);width:min(calc(100% - 28px),490px);background:#fff;border:1px solid #d7ddd7;border-top:4px solid #de2529;border-radius:12px}.kind{color:#6a5341;font:600 12px/1.5 ui-monospace,monospace;text-transform:uppercase;letter-spacing:.08em}h1{font-size:clamp(34px,6vw,49px);line-height:1.04;letter-spacing:-.055em;margin:10px 0 15px}p{color:#56625e;font-size:16px;line-height:1.5}label{display:block;font-weight:650;margin:22px 0 6px}input,button{width:100%;font:inherit;border-radius:7px;min-height:44px}input{border:1px solid #8b9a91;padding:9px 12px}button{margin-top:12px;background:#bb2027;border:0;color:white;font-weight:650;cursor:pointer}[role=status]{color:#9b252b;min-height:1.3em;font-size:14px;margin-bottom:0}input:focus-visible,button:focus-visible{outline:3px solid #386c9d;outline-offset:2px}</style></head>
<body><header class="top"><img src="/brand/stakeout-mark.png" width="40" height="40" alt="">Stakeout Search</header><main class="card"><div class="kind">Private preview</div><h1>Agency office</h1><p>Open your invitation link or enter your invitation code to explore the team’s desks.</p><form method="post" action="/office-demo"><label for="invite">Invitation code</label><input name="invite" id="invite" type="password" required maxlength="43" autocomplete="off" spellcheck="false"><button type="submit">Enter the office</button></form><p role="status" id="message">${errorMessage}</p></main>
<script>(() => {const code = new URLSearchParams(location.hash.slice(1)).get('invite');if (!code) return;history.replaceState(null,'',location.pathname);const field=document.getElementById('invite');const message=document.getElementById('message');message.textContent='Opening your office…';fetch('/office-demo',{method:'POST',credentials:'same-origin',headers:{Accept:'application/json'},body:new URLSearchParams({invite:code})}).then(response=>{if(response.ok){location.replace('/office-demo');return}message.textContent='Please check your invitation code and try again.';field.focus()}).catch(()=>{field.value=code;message.textContent='Please select Enter the office to try again.';})})();</script></body></html>`;
  return new Response(html, {status, headers: headers('text/html; charset=utf-8')});
}

async function readAsset(name: string) {
  // Vercel starts the function at the Next project root or at the root of the traced monorepo.
  for (const directory of ['src/office-demo/assets', 'apps/nextjs/src/office-demo/assets']) {
    try { return await readFile(path.join(process.cwd(), directory, name)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  return null;
}

export async function GET(req: Request, ctx: RouteContext) {
  const { asset = [] } = await ctx.params;
  const name = asset[0] || 'index.html';
  const type = files.get(name);
  if (asset.length > 1 || !type) return new Response('Not found', { status: 404, headers: headers() });
  if (!hasAccess(req)) {
    if (name === 'index.html') return entryPage();
    return new Response('Invitation required', {status: 403, headers: headers()});
  }
  const bytes = await readAsset(name);
  if (!bytes) return new Response('Not found', {status: 404, headers: headers()});
  let body: BodyInit = new Uint8Array(bytes);
  if (name === 'index.html') {
    // A returning viewer can open an invitation while their session is still active.
    body = bytes.toString('utf8').replace(/<head>/i, '<head><base href="/office-demo/"><script>if(location.hash.startsWith("#invite="))history.replaceState(null,"",location.pathname);</script>');
  }
  return new Response(body, {headers: headers(type)});
}

export async function POST(req: Request, ctx: RouteContext) {
  const { asset = [] } = await ctx.params;
  if (asset.length) return new Response('Not found', {status: 404, headers: headers()});
  const contentType = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/x-www-form-urlencoded') {
    return new Response('Unsupported form', {status: 415, headers: headers()});
  }
  const wantsJson = req.headers.get('accept')?.includes('application/json');
  const invite = new URLSearchParams(await req.text()).get('invite');
  if (!accepted(invite)) {
    if (wantsJson) return new Response('{"ok":false}', {status: 403, headers: headers('application/json')});
    return entryPage('Please check your invitation code and try again.', 403);
  }
  const responseHeaders = headers();
  responseHeaders.set('Set-Cookie', `${COOKIE}=${invite}; Max-Age=${sessionSeconds}; Path=${ENTRY}; HttpOnly; Secure; SameSite=Lax`);
  if (wantsJson) return new Response(null, {status: 204, headers: responseHeaders});
  responseHeaders.set('Location', ENTRY);
  return new Response(null, {status: 303, headers: responseHeaders});
}
