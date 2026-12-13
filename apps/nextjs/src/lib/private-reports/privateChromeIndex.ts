/** Pure presentation and query helpers for the individually authorized preview workspace. */
export const PRIVATE_CHROME_INDEX_PATH = '/private/chrome-reports';
export const PRIVATE_CHROME_PAGE_SIZE = 24;
export const PRIVATE_CHROME_TERMINAL_STATUSES = ['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELED', 'CANCELLED'];
const ACTIVE_STATUSES = ['SCHEDULED', 'QUEUED', 'RUNNING', 'PENDING', 'DISPATCHING'];

export type PrivateChromeIndexQuery = { query: string; filter: 'all' | 'ready' | 'active' | 'attention'; page: number };
export type PrivateChromeScanRow = {
  id: string; keyword: string; targetBusiness: string; city: string; stateCode: string;
  status: string; totalPins: number; completedPins: number; failedPins: number; gridSize: number;
  createdAt: Date | string; _count: { pins: number };
};

export const privateChromeSummarySelect = {
  id: true, keyword: true, targetBusiness: true, city: true, stateCode: true,
  status: true, totalPins: true, completedPins: true, failedPins: true, gridSize: true,
  createdAt: true, _count: { select: { pins: true } },
} as const;

export function privateChromeIndexQuery(url: URL): PrivateChromeIndexQuery {
  const filter = url.searchParams.get('status');
  const value = Number(url.searchParams.get('page') ?? 1);
  return {
    query: (url.searchParams.get('q') ?? '').trim().slice(0, 120),
    filter: filter === 'ready' || filter === 'active' || filter === 'attention' ? filter : 'all',
    page: Number.isInteger(value) && value > 0 ? Math.min(value, 10000) : 1,
  };
}

export function privateChromeIndexWhere(ownerId: string, query: PrivateChromeIndexQuery) {
  return {
    userId: ownerId,
    targetType: 'mobile_chrome',
    ...(query.query ? { OR: [
      { targetBusiness: { contains: query.query, mode: 'insensitive' as const } },
      { keyword: { contains: query.query, mode: 'insensitive' as const } },
      { city: { contains: query.query, mode: 'insensitive' as const } },
    ] } : {}),
    ...(query.filter === 'ready' ? { status: { in: ['COMPLETED', 'PARTIAL'] }, pins: { some: {} } } : {}),
    ...(query.filter === 'active' ? { status: { in: ACTIVE_STATUSES } } : {}),
    ...(query.filter === 'attention' ? { status: { in: ['PARTIAL', 'FAILED', 'CANCELED', 'CANCELLED'] } } : {}),
  };
}

export function privateChromePreviewAvailable(scan: Pick<PrivateChromeScanRow, 'status' | '_count'>) {
  return PRIVATE_CHROME_TERMINAL_STATUSES.includes(scan.status) && scan._count.pins > 0;
}

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]!));
const validId = (value: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const reportHref = (id: string) => validId(id) ? `/scans/${encodeURIComponent(id)}/report-v2` : '#';
const sourceHref = (id: string) => validId(id) ? `/scans/${encodeURIComponent(id)}` : '#';
const count = (value: number) => Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
const dateLabel = (value: Date | string) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date)
    : 'Capture date unavailable';
};
const statusLabel = (status: string) => ({
  COMPLETED: 'Completed', PARTIAL: 'Partial capture', FAILED: 'Capture failed', CANCELED: 'Stopped', CANCELLED: 'Stopped',
  QUEUED: 'Queued', RUNNING: 'Capturing', SCHEDULED: 'Scheduled', PENDING: 'Preparing', DISPATCHING: 'Preparing',
}[status] ?? 'Preparing');
const statusTone = (status: string) => status === 'COMPLETED' ? 'complete'
  : ['PARTIAL', 'FAILED', 'CANCELED', 'CANCELLED'].includes(status) ? 'attention' : 'active';

export function privateChromeIndexUrl(query: PrivateChromeIndexQuery, page = query.page) {
  const params = new URLSearchParams();
  if (query.query) params.set('q', query.query);
  if (query.filter !== 'all') params.set('status', query.filter);
  if (page > 1) params.set('page', String(page));
  return PRIVATE_CHROME_INDEX_PATH + (params.size ? '?' + params.toString() : '');
}

const style = `
:root{color-scheme:dark;--bg:#080d14;--card:#101821;--ink:#f1f5f9;--muted:#9ba8ba;--line:#263140;--red:#de2529;--purple:#c4aff9}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:14px;line-height:1.5}a{color:inherit;text-decoration:none}button,input,select{font:inherit}button,a,input,select{outline-offset:5px}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--purple)}.topbar{border-bottom:1px solid #202a36;background:#0d141d}.topbar-inner{max-width:1260px;margin:auto;padding:18px 30px;display:flex;align-items:center;justify-content:space-between;gap:18px}.brand{font-weight:800;letter-spacing:-.04em;font-size:24px;display:inline-flex;align-items:center;gap:8px}.brand img{display:block;width:174px;height:38px;object-fit:contain;object-position:left center}.brand small{color:var(--red);font-size:12px;letter-spacing:.04em;text-transform:uppercase}.privacy{font-size:10px;letter-spacing:.16em;color:#b7afc9;display:flex;align-items:center;gap:8px}.privacy:before{content:'◆';font-size:8px;color:var(--purple)}main{max-width:1260px;padding:42px 30px 36px;margin:auto}.eyebrow{color:var(--purple);font-size:11px;font-weight:750;letter-spacing:.14em;text-transform:uppercase}.hero{display:flex;align-items:flex-end;justify-content:space-between;gap:28px;margin-bottom:28px}h1{font-size:38px;line-height:1.1;letter-spacing:-.045em;margin:10px 0 14px;max-width:720px}h1 span{color:var(--purple)}.intro{color:#b4c0ce;margin:0;max-width:670px;font-size:15px;line-height:1.65}.button{display:inline-flex;align-items:center;justify-content:center;gap:9px;border:1px solid #334050;background:#17212e;padding:11px 17px;border-radius:10px;white-space:nowrap;font-weight:650;font-size:13px;cursor:pointer}.primary{background:var(--red);border-color:#fa343c;color:white;box-shadow:0 6px 25px #de252919}.secondary{color:#d8e0e9}.hero-actions{display:flex;flex-direction:column;align-items:flex-end;gap:10px;flex:none}.helper{font-size:11px;color:var(--muted)}.steps{border:1px solid var(--line);border-radius:14px;background:linear-gradient(115deg,#171927,#101821);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;padding:20px 23px;margin-bottom:32px}.step{display:flex;gap:12px;align-items:flex-start}.step-number{color:var(--purple);font-size:11px;letter-spacing:.08em;font-weight:700;border:1px solid #4b3d6d;border-radius:7px;width:29px;height:29px;display:grid;place-items:center;flex:none}.step strong{font-size:13px;font-weight:650}.step p{color:var(--muted);font-size:12px;margin:4px 0 0;line-height:1.55}.section-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:16px}.section-head h2{font-size:20px;letter-spacing:-.025em;margin:0}.section-head span{color:var(--muted);font-size:12px}.toolbar{display:flex;gap:10px;align-items:center;margin:0 0 22px}.search{min-width:0;flex:1;position:relative}.search input{width:100%;border:1px solid #303c4b;background:#101822;color:var(--ink);border-radius:10px;padding:12px 15px;font-size:13px}.search input::placeholder{color:#7c8b9d}select{color:var(--ink);border:1px solid #303c4b;background:#101822;border-radius:10px;padding:12px 32px 12px 13px;font-size:13px;max-width:230px}.clear{font-size:12px;color:#b6a3eb}.scan-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px}.scan-card{background:var(--card);border:1px solid #263140;border-radius:15px;overflow:hidden;display:flex;flex-direction:column}.scan-card-main{padding:22px 22px 18px}.card-top{display:flex;justify-content:space-between;align-items:center;gap:15px;margin-bottom:17px}.status{display:inline-flex;align-items:center;gap:6px;font-size:10px;font-weight:650;letter-spacing:.04em;white-space:nowrap}.status:before{content:'';display:block;width:6px;height:6px;border-radius:50%;background:currentColor}.status.complete{color:#7cd4b2}.status.active{color:#a7bfe5}.status.attention{color:#efc46f}.card-date{font-size:10px;color:#8c9cb1;text-align:right}.business{font-size:21px;line-height:1.25;letter-spacing:-.035em;margin:0 0 8px;font-weight:700;overflow-wrap:anywhere}.keyword{margin:0 0 7px;font-size:13px;color:#c7d1de;overflow-wrap:anywhere}.market{color:#8798ac;font-size:11px}.progress-header{display:flex;justify-content:space-between;gap:14px;color:#a8b7c8;font-size:11px;margin:18px 0 7px}.progress-header strong{font-weight:600;color:#dce6f0}.progress-track{display:flex;height:4px;background:#253140;border-radius:6px;overflow:hidden}.progress-ok{background:#41b68e}.progress-failed{background:#d6a546}.card-bottom{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-top:auto;padding:14px 22px;border-top:1px solid #263140;background:#111b27}.open-preview{font-size:12px;font-weight:650;color:#d2befd}.open-preview:hover,.clear:hover{color:#eee4ff}.source-link{font-size:11px;color:#9eadbf}.source-link:hover{color:#e0e8f2}.waiting{font-size:11px;color:#9eadbf}.empty{border:1px dashed #354152;border-radius:15px;padding:52px 24px;text-align:center;background:#101620}.empty h3{margin:0 0 9px;font-size:23px;letter-spacing:-.035em}.empty p{color:#a6b5c7;margin:0 auto 20px;max-width:480px}.pagination{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:26px;font-size:12px;color:#9eadbf}.page-links{display:flex;gap:10px}.pagination .button{padding:8px 13px;font-size:12px}.disabled{opacity:.45;pointer-events:none}.footnote{padding-top:27px;margin-top:28px;border-top:1px solid #263140;color:#7f90a5;font-size:11px;display:flex;justify-content:space-between;gap:20px}.pending{max-width:760px;margin:40px auto;padding:30px;border:1px solid var(--line);border-radius:18px;background:var(--card)}.pending h1{font-size:31px;margin-top:12px}.pending .intro{font-size:14px}.pending-details{background:#0a121c;border:1px solid #253140;border-radius:12px;padding:18px;margin:24px 0}.pending-details .business{font-size:20px}.pending-actions{display:flex;flex-wrap:wrap;gap:10px}.pending-note{color:var(--muted);font-size:12px;margin:18px 0 0}.skip{position:absolute;left:12px;top:-100px;background:#fff;color:#111827;padding:9px;z-index:100}.skip:focus{top:10px}@media(max-width:760px){.topbar-inner{padding:15px 20px}.brand img{width:145px;height:32px}.privacy{font-size:9px;letter-spacing:.08em}main{padding:28px 20px}h1{font-size:32px}.hero{display:block}.hero-actions{margin-top:22px;align-items:flex-start}.steps{grid-template-columns:1fr;gap:18px;padding:19px}.toolbar{flex-wrap:wrap}.search{flex-basis:100%}select{flex:1;max-width:none}.scan-list{grid-template-columns:1fr}.scan-card-main{padding:20px}.card-bottom{padding:14px 20px}.business{font-size:20px}.section-head{align-items:flex-end}.card-date{font-size:10px}.pagination{flex-wrap:wrap}.footnote{display:block;line-height:1.7}.footnote>span{display:block}.footnote>span+span{margin-top:6px}.pending{margin:8px auto;padding:23px}.pending h1{font-size:28px}.card-bottom{gap:10px}}
`;

function brand(logoDataUrl?: string) {
  const safeImage = logoDataUrl && /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(logoDataUrl);
  return `<a class="brand" href="${PRIVATE_CHROME_INDEX_PATH}" aria-label="Stakeout Search private Chrome workspace">${safeImage ? `<img src="${logoDataUrl}" alt="Stakeout Search">` : 'Stakeout <small>Search</small>'}</a>`;
}

function document(body: string, title: string, logoDataUrl?: string, refreshSeconds?: number) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>${escape(title)} · Stakeout Search</title>${refreshSeconds ? `<meta http-equiv="refresh" content="${refreshSeconds}">` : ''}<style>${style}</style></head><body><a class="skip" href="#content">Skip to workspace</a><header class="topbar"><div class="topbar-inner">${brand(logoDataUrl)}<span class="privacy">PRIVATE TO YOU</span></div></header><main id="content">${body}</main></body></html>`;
}

function progress(scan: PrivateChromeScanRow) {
  const total = Math.max(count(scan.totalPins), count(scan._count.pins));
  const completed = count(scan.completedPins), failed = count(scan.failedPins);
  const goodWidth = total ? Math.min(100, completed / total * 100) : 0;
  const failedWidth = total ? Math.min(100 - goodWidth, failed / total * 100) : 0;
  return `<div class="progress-header"><span><strong>${completed}</strong> captured${failed ? ` · <strong>${failed}</strong> failed` : ''}</span><span>${total} locations</span></div><div class="progress-track" aria-hidden="true"><span class="progress-ok" style="width:${goodWidth}%"></span><span class="progress-failed" style="width:${failedWidth}%"></span></div>`;
}

function card(scan: PrivateChromeScanRow) {
  const available = privateChromePreviewAvailable(scan);
  const market = [scan.city, scan.stateCode].filter(Boolean).join(', ') || 'Location not saved';
  return `<article class="scan-card"><div class="scan-card-main"><div class="card-top"><span class="status ${statusTone(scan.status)}">${escape(statusLabel(scan.status))}</span><time class="card-date">${escape(dateLabel(scan.createdAt))}</time></div><h3 class="business">${escape(scan.targetBusiness || 'Unnamed business')}</h3><p class="keyword">“${escape(scan.keyword)}”</p><div class="market">${escape(market)} · Chrome Search</div>${progress(scan)}</div><div class="card-bottom">${available ? `<a class="open-preview" href="${reportHref(scan.id)}/studio">Reporting 2.0 ↗</a><a class="source-link" href="${reportHref(scan.id)}">Open private report <span aria-hidden="true">↗</span></a>` : ACTIVE_STATUSES.includes(scan.status) ? `<a class="open-preview" href="${reportHref(scan.id)}">View capture progress <span aria-hidden="true">→</span></a>` : '<span class="waiting">No saved locations to report</span>'}<a class="source-link" href="${sourceHref(scan.id)}">Original scan <span aria-hidden="true">↗</span></a></div></article>`;
}

export function renderPrivateChromeIndex(input: {
  scans: PrivateChromeScanRow[]; total: number; query: PrivateChromeIndexQuery; logoDataUrl?: string;
}) {
  const { scans, query, logoDataUrl } = input;
  const total = count(input.total), pages = Math.max(1, Math.ceil(total / PRIVATE_CHROME_PAGE_SIZE));
  const from = total ? (query.page - 1) * PRIVATE_CHROME_PAGE_SIZE + 1 : 0;
  const to = Math.min(total, from + scans.length - 1);
  const filtered = Boolean(query.query || query.filter !== 'all');
  const options = [['all', 'All Chrome scans'], ['ready', 'Ready to review'], ['active', 'In progress'], ['attention', 'Need attention']];
  const contents = scans.length ? `<div class="scan-list">${scans.map(card).join('')}</div>`
    : `<div class="empty"><h3>${filtered ? 'No matching Chrome scans.' : 'Your next scan starts here.'}</h3><p>${filtered ? 'Try a different business, keyword, city or capture status.' : 'Create a Chrome Search scan. It will appear in this private workspace, ready for the new report as capture finishes.'}</p><a class="button secondary" href="${filtered ? PRIVATE_CHROME_INDEX_PATH : '/new-scan'}">${filtered ? 'Show all Chrome scans' : 'Create a Chrome scan'}</a></div>`;
  return document(`<section class="hero"><div><div class="eyebrow">Chrome Search / private preview</div><h1>Your scans.<br><span>A clearer path to the next call.</span></h1><p class="intro">Review local visibility, AI inclusion and the evidence behind each location in your new reporting workspace.</p></div><div class="hero-actions"><a class="button primary" href="/new-scan">Create a Chrome scan <span aria-hidden="true">↗</span></a><span class="helper">Uses your existing scan setup</span></div></section><section class="steps" aria-label="How to test the private report"><div class="step"><span class="step-number">01</span><div><strong>Run a Chrome Search scan</strong><p>Use your usual business, keyword and grid settings.</p></div></div><div class="step"><span class="step-number">02</span><div><strong>Return to this workspace</strong><p>Refresh the list to see new scans and capture progress.</p></div></div><div class="step"><span class="step-number">03</span><div><strong>Open your private report</strong><p>Inspect the map, compare competitors and export the brief.</p></div></div></section><section aria-labelledby="scans-title"><div class="section-head"><div><h2 id="scans-title">Your Chrome scans</h2><span>${total} ${filtered ? 'matching' : 'available'} ${total === 1 ? 'scan' : 'scans'}</span></div><a class="button secondary" href="${escape(privateChromeIndexUrl(query))}">Refresh list <span aria-hidden="true">↻</span></a></div><form class="toolbar" action="${PRIVATE_CHROME_INDEX_PATH}" method="get" role="search"><label class="search"><span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Search business, keyword or city</span><input type="search" name="q" maxlength="120" placeholder="Search business, keyword or city" value="${escape(query.query)}"></label><select name="status" aria-label="Capture status">${options.map(([value, label]) => `<option value="${value}"${query.filter === value ? ' selected' : ''}>${label}</option>`).join('')}</select><button class="button secondary" type="submit">Search</button>${filtered ? `<a class="clear" href="${PRIVATE_CHROME_INDEX_PATH}">Clear</a>` : ''}</form>${contents}${total ? `<nav class="pagination" aria-label="Scan pages"><span>Showing ${from}–${to} of ${total} · Page ${query.page} of ${pages}</span><div class="page-links">${query.page > 1 ? `<a class="button secondary" href="${escape(privateChromeIndexUrl(query, query.page - 1))}">← Newer</a>` : ''}${query.page < pages ? `<a class="button secondary" href="${escape(privateChromeIndexUrl(query, query.page + 1))}">Older →</a>` : ''}</div></nav>` : ''}</section><footer class="footnote"><span>Private preview · available only to your individual account.</span><span>Chrome Search · local and AI visibility</span></footer>`, 'Private Chrome reports', logoDataUrl);
}

/** A valid in-progress or zero-pin scan gets a useful private page, never a renderer error. */
export function renderPrivateChromePending(scan: PrivateChromeScanRow, view: 'dashboard' | 'executive' = 'dashboard') {
  const active = !PRIVATE_CHROME_TERMINAL_STATUSES.includes(scan.status);
  const current = reportHref(scan.id) + (view === 'executive' ? '/executive' : '');
  return document(`<section class="pending"><div class="eyebrow">Chrome Search / ${escape(statusLabel(scan.status))}</div><h1>${active ? 'Your capture is in progress.' : 'No saved locations to report yet.'}</h1><p class="intro">${active ? 'The private report will open here when this scan finishes. Its capture status updates automatically.' : 'This scan ended before any location records were saved. Open the original scan to review its status or start a new Chrome scan.'}</p><div class="pending-details"><h2 class="business">${escape(scan.targetBusiness || 'Unnamed business')}</h2><p class="keyword">“${escape(scan.keyword)}”</p><div class="market">${escape([scan.city, scan.stateCode].filter(Boolean).join(', '))} · ${escape(dateLabel(scan.createdAt))}</div>${progress(scan)}</div><div class="pending-actions"><a class="button primary" href="${active ? current : '/new-scan'}">${active ? 'Refresh status' : 'Create a Chrome scan'}</a><a class="button secondary" href="${PRIVATE_CHROME_INDEX_PATH}">Back to private workspace</a><a class="button secondary" href="${sourceHref(scan.id)}">Original scan</a></div>${active ? '<p class="pending-note">Refreshes every 20 seconds. Captured and failed locations stay distinct.</p>' : ''}</section>`, active ? 'Chrome capture in progress' : 'Chrome capture status', undefined, active ? 20 : undefined);
}
