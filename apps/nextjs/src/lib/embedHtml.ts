/**
 * The live report embed's page, made to sit in an iframe on any site (frame-ancestors *). The report
 * is plain HTML and inline styles: its points are drawn where they are on the ground, on a plain
 * panel. One small script, allowed by its hash, then lays the real map under them (the same map and
 * pins as the visibility report); without it, or if the map cannot load, the panel stays as it is.
 * Kept apart from the route so it can be checked alone.
 */
import { createHash } from 'node:crypto';
import { packRankReading } from '@stakeout/core/localRank';

export type EmbedBrand = { name: string; accent: string | null; logo: string | null } | null;
export type EmbedPin = { rowIdx: number; colIdx: number; rankFound: number | null; status: string; targetCitedInAi: boolean | null; lat?: number | null; lng?: number | null; hasAiOverview?: boolean | null; oneBox?: 'own' | 'other' | 'unknown' | null };

/** Resolve mixed evidence on the server. Only the displayed rank and panel type leave this helper. */
export function embedLocalResult(
  pin: { status: string; rankFound: number | null; proxyMeta: unknown; topCompetitors: unknown; insights?: unknown },
  target: string, prospectMatches?: (name: string) => boolean,
): Pick<EmbedPin, 'oneBox' | 'rankFound'> {
  if (pin.status !== 'COMPLETED' || (pin.proxyMeta as { rankFrom?: string } | null)?.rankFrom !== 'single_business')
    return { rankFound: pin.rankFound, oneBox: null };
  const unknown = { rankFound: null, oneBox: 'unknown' } as const;
  let insights = pin.insights;
  if (prospectMatches) {
    // The stored "you" position belongs to the original scan, never to the prospect.
    const raw = insights as { finder?: unknown; you?: { pos?: number } } | null;
    const finder = Array.isArray(raw?.finder) ? raw.finder : [];
    const match = finder.find(row => !row?.ad && typeof row?.name === 'string' && prospectMatches(row.name));
    if (!match && raw?.you?.pos) return unknown;
    insights = { finder, you: { pos: match?.pos ?? null } };
  }
  const reading = packRankReading({ ...pin, insights }, target);
  switch (reading.kind) {
    case 'own_onebox': return { rankFound: 1, oneBox: 'own' };
    case 'other_onebox': return { rankFound: null, oneBox: 'other' };
    case 'ranked': return { rankFound: reading.rank, oneBox: null };
    case 'outside': return { rankFound: null, oneBox: null };
    default: return unknown;
  }
}
export type EmbedScan = { targetBusiness: string; keyword: string; gridSize: number; completedAt: Date | null; arp: number | null; solv: number | null; city: string | null; stateCode: string | null; centerLat?: number | null; centerLng?: number | null; spacingKm?: number | null };
/** What the script needs to draw the map: the style, where to look, the frame, each point's place, and a letter a point for its AI answer. */
export type EmbedMap = { style: string; dark: boolean; bounds: [[number, number], [number, number]]; frame: [number, number, number, number]; at: [number, number][]; ai: string };
type Look = { k: string; t: string; tip: string };

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const pct = (v: number | null | undefined) => (typeof v === 'number' ? Math.round(v) + '%' : '—');

/** The map the embed draws on: the report's own dark one, or a light one for light pages. */
export const embedMapStyle = (dark: boolean) => (dark ? process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/dark' : 'https://tiles.openfreemap.org/styles/positron');

/** A point's pin by its map rank, in the visibility report's colours. */
function rankLook(p: EmbedPin): Look {
  if (p.status !== 'COMPLETED') return { k: 'kx', t: '–', tip: 'No result at this point' };
  if (p.oneBox === 'own') return { k: 'k-own', t: '1-Box', tip: 'OneBox held by this business' };
  if (p.oneBox === 'other') return { k: 'k-other', t: '1-Box', tip: 'OneBox held by another business' };
  if (p.oneBox === 'unknown') return { k: 'kx', t: '?', tip: 'Local result unverified' };
  if (!p.rankFound) return { k: 'k0', t: 'NF', tip: 'Not found in the map results' };
  return { k: p.rankFound === 1 ? 'k1' : p.rankFound <= 3 ? 'k2' : p.rankFound <= 10 ? 'k3' : 'k4', t: String(p.rankFound), tip: 'Map rank ' + p.rankFound };
}
/** A point's AI answer as one letter: named in it (1), shown without it (0), no answer (-), no result (x). The script has the pin for each. */
const aiCode = (p: EmbedPin) => (p.status !== 'COMPLETED' ? 'x' : p.targetCitedInAi ? '1' : p.hasAiOverview === false ? '-' : '0');

/** Web Mercator, in degrees of longitude both ways, so a panel drawn from it has the map's own shape. */
const mercY = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;

const STORE = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l1.5-5h13L20 10"/><path d="M4 10a2.7 2.7 0 0 0 5.3 0a2.7 2.7 0 0 0 5.4 0a2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V20h13v-7.5"/><path d="M10 20v-4.5h4V20"/></svg>';

/**
 * The script: shows the Map pack / AI answer switch, then loads the map and hands it the points
 * already on the page. No backticks or dollar-braces in it, so it can sit in a template unchanged.
 */
const SCRIPT = [
  "var D=JSON.parse(document.getElementById('d').textContent),box=document.getElementById('mapbox'),pins=[].slice.call(box.querySelectorAll('.pin')),legends=[].slice.call(document.querySelectorAll('.legend')),pills=document.getElementById('pills');",
  "var rank=pins.map(function(el){return[el.className,el.textContent,el.title]}),AI={'1':['pin ka sq','\\u2713','Named in the AI answer'],'0':['pin kn sq','\\u00d7','Not named in the AI answer'],'-':['pin kx','\\u2013','No AI answer here'],'x':['pin kx','\\u2013','No result at this point']};",
  "function show(mode){pins.forEach(function(el,i){var v=mode==='ai'?AI[D.ai.charAt(i)]:rank[i];el.className=v[0];el.textContent=v[1];el.title=v[2]});legends.forEach(function(l){l.hidden=l.getAttribute('data-mode')!==mode});[].forEach.call(pills.querySelectorAll('button'),function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-mode')===mode))})}",
  "if(pills){pills.hidden=false;pills.addEventListener('click',function(e){var b=e.target.closest('button');if(b)show(b.getAttribute('data-mode'))})}",
  "function quiet(m){function tryIt(f){try{f()}catch(e){}}(m.getStyle().layers||[]).forEach(function(l){var id=l.id,type=l.type,src=l['source-layer'];if(src==='poi'){tryIt(function(){m.setLayoutProperty(id,'visibility','none')});return}if(!D.dark)return;",
  "if(type==='background')tryIt(function(){m.setPaintProperty(id,'background-color','#111618')});else if(type==='line'&&src==='transportation'){if(/casing|path|track|service|rail|pier|ferry/i.test(id))tryIt(function(){m.setLayoutProperty(id,'visibility','none')});else{var minor=/minor|street|tertiary|residential/i.test(id),motorway=/motorway|trunk/i.test(id);tryIt(function(){m.setPaintProperty(id,'line-color',motorway?'#49545a':'#394348')});tryIt(function(){m.setPaintProperty(id,'line-opacity',minor?0.28:motorway?0.8:0.55)})}}",
  "else if(type==='line')tryIt(function(){m.setPaintProperty(id,'line-opacity',0.3)});else if(type==='fill'&&src==='water'){tryIt(function(){m.setPaintProperty(id,'fill-color','#102831')});tryIt(function(){m.setPaintProperty(id,'fill-outline-color','#24444e')})}else if(type==='fill'&&/^(landuse|landcover|park|building|aeroway)$/.test(src||''))tryIt(function(){m.setPaintProperty(id,'fill-opacity',0.2)});",
  "else if(type==='symbol'){tryIt(function(){m.setPaintProperty(id,'text-color',src==='water_name'?'#8bb8c5':src==='transportation_name'?'#a8b1b6':'#d5dad7')});tryIt(function(){m.setPaintProperty(id,'text-halo-color','#111618')});tryIt(function(){m.setPaintProperty(id,'text-halo-width',1.6)})}})}",
  "(async function(){try{var css=document.createElement('link');css.rel='stylesheet';css.href='/vendor/maplibre-gl.css';document.head.appendChild(css);var lib=await import('/vendor/maplibre-gl.mjs');lib.setWorkerUrl('/maplibre-gl-worker.mjs');",
  "var map=new lib.Map({container:'map',style:D.style,bounds:D.bounds,fitBoundsOptions:{padding:box.clientWidth<520?26:38},attributionControl:{compact:true},cooperativeGestures:true});map.addControl(new lib.NavigationControl({showCompass:false}),'top-right');",
  // No time limit: a page in a background tab, or an iframe not yet on screen, draws nothing until it is looked at.
  "await new Promise(function(ok){map.once('load',ok)});quiet(map);",
  "var f=D.frame,labels=((map.getStyle().layers||[]).filter(function(l){return l.type==='symbol'})[0]||{}).id;map.addSource('frame',{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[f[0],f[1]],[f[2],f[1]],[f[2],f[3]],[f[0],f[3]],[f[0],f[1]]]]}}});",
  "map.addLayer({id:'frame-fill',type:'fill',source:'frame',paint:{'fill-color':'#DE2529','fill-opacity':0.03}},labels);map.addLayer({id:'frame-line',type:'line',source:'frame',paint:{'line-color':'#DE2529','line-opacity':0.75,'line-width':1.3}});",
  "[].forEach.call(box.querySelectorAll('.plot .at'),function(el,i){el.style.left='';el.style.top='';new lib.Marker(el.hasAttribute('data-biz')?{element:el,offset:box.clientWidth<520?[10,-10]:[13,-13]}:{element:el}).setLngLat(D.at[i]).addTo(map)});box.classList.add('live')",
  "}catch(e){console.warn('[embed map] the points stay on the plain panel:',e)}})();",
].join('');
/** The script never changes, so the page allows it by its hash: a cached page stays valid. */
const SCRIPT_HASH = createHash('sha256').update(SCRIPT).digest('base64');
/**
 * A brief's own note-taker: says the page was opened only once it has been in a visible tab for
 * 2.5 seconds (a mail scanner or a link preview never is), says a recording was played when its
 * player starts, and how far into it the player got when it pauses, ends or the page is left. It reads where to report from the page (data-seen), and reports each thing once.
 */
export const SEEN_SCRIPT = [
  "(function(){var b=document.querySelector('[data-seen]');if(!b)return;var u=b.getAttribute('data-seen'),done={};",
  "function post(q){try{fetch(u+'?'+q,{method:'POST',keepalive:true,credentials:'same-origin'})}catch(e){}}",
  "function say(k,p){var id=k+(p||'');if(done[id])return;done[id]=1;post('k='+k+(p?'&pin='+encodeURIComponent(p):''))}",
  "var t=null;function arm(){if(document.visibilityState==='visible'){if(!t)t=setTimeout(function(){say('open')},2500)}else if(t){clearTimeout(t);t=null}}",
  "document.addEventListener('visibilitychange',arm);arm();",
  "[].forEach.call(document.querySelectorAll('video[data-pin]'),function(v){var p=v.getAttribute('data-pin'),top=0,sent=0;",
  "function far(){if(top>=sent+3||(v.ended&&top>sent)){sent=top;post('k=watch&pin='+encodeURIComponent(p)+'&s='+Math.round(top)+'&d='+Math.round(v.duration||0))}}",
  "v.addEventListener('play',function(){say('play',p)});v.addEventListener('timeupdate',function(){if(!v.seeking&&v.currentTime>top)top=v.currentTime});",
  "v.addEventListener('pause',far);v.addEventListener('ended',far);document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')far()});window.addEventListener('pagehide',far)});",
  "})();",
].join('');
const SEEN_HASH = createHash('sha256').update(SEEN_SCRIPT).digest('base64');

/** The page around an embed's content, with the headers that let any site frame it. `map`: the report has one to draw. */
export function embedPage(status: number, body: string, dark: boolean, title = 'Local rankings', map?: EmbedMap, /** A brief: video from storage is let through, and the page notes when it is opened and a recording played. */ media = false): Response {
  // The map's tiles, fonts and style come from its own host; nothing else is fetched.
  const hosts = map ? [...new Set([new URL(map.style).origin, 'https://tiles.openfreemap.org'])].join(' ') : '';
  const json = map ? JSON.stringify(map).replace(/</g, '\\u003c') : '';
  const html = `<!doctype html><html lang="en" data-theme="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="${dark ? 'dark' : 'light'}"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
:root{color-scheme:${dark ? 'dark' : 'light'};--bg:${dark ? '#111618' : '#ffffff'};--ink:${dark ? '#f3f2ee' : '#0f172a'};--muted:${dark ? '#a8b1b6' : '#475569'};--line:${dark ? '#30383c' : '#e2e8f0'};--tile:${dark ? '#171d20' : '#f8fafc'};--accent:#DE2529;--accent-ink:${dark ? '#f1787b' : '#DE2529'};--panel:${dark ? '#151b1e' : '#eef2f6'};--mh:430px;--bz:13px}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:920px;margin:0 auto;padding:20px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:14px;border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;font-weight:700}.brand img{height:36px;max-width:180px;object-fit:contain;background:#fff;border-radius:6px;padding:3px}
.badge{font-size:12.5px;font-weight:600;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:4px 10px}
.head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:16px}
h1{margin:0 0 2px;font-size:22px;line-height:1.25}.sub{margin:0;color:var(--muted)}
.pills{display:inline-flex;gap:2px;padding:3px;border:1px solid var(--line);border-radius:10px;background:var(--tile)}.pills[hidden]{display:none}
.pills button{font:600 13px/1 inherit;font-family:inherit;color:var(--muted);background:none;border:0;border-radius:7px;padding:8px 12px;cursor:pointer}.pills button[aria-pressed=true]{background:var(--ink);color:var(--bg)}.pills button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:14px 0}@media (min-width:600px){.stats{grid-template-columns:repeat(4,1fr)}}
.stat{background:var(--tile);border:1px solid var(--line);border-radius:10px;padding:10px 12px}.stat b{display:block;font-size:22px;line-height:1.2;font-variant-numeric:tabular-nums}.stat span{font-size:13px;color:var(--muted)}
.mapbox{position:relative;height:var(--mh);border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--panel)}@media (max-width:599px){:root{--mh:340px;--bz:10px}}
#map{position:absolute;inset:0}
.plot{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:26px;background:var(--panel)}.live .plot{display:none}
.plot>div{position:relative;width:min(100%,calc((var(--mh) - 52px) * var(--ar)));aspect-ratio:var(--ar);border:1.3px solid rgba(222,37,41,.7);background:rgba(222,37,41,.03);border-radius:2px}
[data-theme=dark] .plot>div{border-color:rgba(222,37,41,.7);background:rgba(222,37,41,.03)}
.plot .at{position:absolute;transform:translate(-50%,-50%)}.plot .at[data-biz]{transform:translate(calc(-50% + var(--bz)),calc(-50% - var(--bz)))}
.pin{width:34px;height:34px;display:grid;place-items:center;border-radius:50%;font:700 11px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff;border:2px solid;box-shadow:0 1px 4px rgba(0,0,0,.45);font-variant-numeric:tabular-nums;cursor:default}.pin.sq{border-radius:9px}
@media (max-width:599px){.pin{width:25px;height:25px;font-size:10px}}
.k1{background:#1f7a5c;border-color:#59c79c}.k2{background:#3a8f6f;border-color:#7fd3b1}.k3{background:#a16207;border-color:#ecc06e}.k4,.k0{background:#b6402f;border-color:#e07a68}.kx{background:#3c4853;border-color:#5d6b77}.ka{background:#4a3d73;border-color:#a993e0}.kn{background:#1a242c;border-color:#4c5a66}
.k-own,.k-other{background:#166747;border-color:#edbd50}.k-other{background:#394756}
.pin:is(.k-own,.k-other),.grid .cell:is(.k-own,.k-other){font-size:9px;font-weight:700;letter-spacing:-.3px}
.legend i:is(.k-own,.k-other){border:2px solid #edbd50}
@media(max-width:599px){.pin:is(.k-own,.k-other),.grid .cell:is(.k-own,.k-other){font-size:7px}}
.bizpin{width:19px;height:19px;display:flex;align-items:center;justify-content:center;color:#fff;border:1.5px solid #f1787b;background:#DE2529;border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.5);pointer-events:none}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:10px 0 0;font-size:13px;color:var(--muted)}.legend[hidden]{display:none}.legend i{display:inline-block;width:12px;height:12px;border-radius:50%;border:2px solid;margin-right:6px;vertical-align:-2px}.legend i.sq{border-radius:3px}
.foot{margin-top:14px;padding-top:12px;border-top:1px solid var(--line);font-size:13px;color:var(--muted);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
a{color:var(--accent-ink);font-weight:600}a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.note{padding:40px 0;color:var(--muted)}
[data-theme=dark] .maplibregl-ctrl-group{background:var(--tile)}
[data-theme=dark] .maplibregl-ctrl-group:not(:empty){box-shadow:0 0 0 1px var(--line)}
[data-theme=dark] .maplibregl-ctrl-group button+button{border-top-color:var(--line)}
[data-theme=dark] .maplibregl-ctrl-group button:not(:disabled):hover{background-color:#253035}
[data-theme=dark] .maplibregl-ctrl-group button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
[data-theme=dark] .maplibregl-ctrl-group button .maplibregl-ctrl-icon{filter:invert(.92)}
[data-theme=dark] .maplibregl-ctrl.maplibregl-ctrl-attrib{background:rgba(23,29,32,.94);color:var(--muted)}
[data-theme=dark] .maplibregl-ctrl-attrib a{color:var(--muted)}
[data-theme=dark] .maplibregl-ctrl-attrib a:hover{color:var(--ink)}
[data-theme=dark] .maplibregl-ctrl-attrib-button{filter:invert(.92)}
</style></head><body><main>${body}</main>${map ? `<script type="application/json" id="d">${json}</script><script type="module">${SCRIPT}</script>` : ''}${media ? `<script>${SEEN_SCRIPT}</script>` : ''}</body></html>`;
  // With a map: our own script by its hash, the map library and its worker from here, tiles from the map's host.
  const csp = map
    ? `frame-ancestors *; default-src 'none'; script-src 'self' 'sha256-${SCRIPT_HASH}'${media ? " 'sha256-" + SEEN_HASH + "'" : ''}; worker-src 'self' blob:; child-src 'self' blob:; connect-src 'self' ${hosts}; img-src 'self' data: blob: ${hosts}; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'${media ? "; media-src 'self' https:" : ''}`
    : `frame-ancestors *; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${media ? "; media-src 'self' https:; connect-src 'self'; script-src 'sha256-" + SEEN_HASH + "'" : ''}`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': csp,
      'cache-control': status === 200 ? 'public, max-age=60, s-maxage=120, stale-while-revalidate=300' : 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
    },
  });
}

/** The top line: the account's brand when it has one in force, otherwise our badge. */
export function embedTop(brand: EmbedBrand, extra = '') {
  const head = brand
    ? `<div class="brand">${brand.logo ? `<img src="${esc(brand.logo)}" alt="${esc(brand.name)}">` : ''}<span>${esc(brand.name)}</span></div>`
    : `<span class="badge">Verified on real phones by Stakeout Search</span>`;
  const accent = brand?.accent && /^#[0-9a-f]{6}$/i.test(brand.accent) ? `<style>:root{--accent:${brand.accent};--accent-ink:${brand.accent}}</style>` : '';
  return `${accent}<div class="top">${head}${extra}</div>`;
}

/**
 * Where each point sits: on a panel the shape of the map (for the page itself), and on the map (for
 * the script). Null when the points have no coordinates to draw from.
 */
export function embedLayout(s: EmbedScan, pins: EmbedPin[], dark: boolean) {
  const placed = pins.filter((p) => typeof p.lat === 'number' && typeof p.lng === 'number') as (EmbedPin & { lat: number; lng: number })[];
  if (placed.length < 1 || placed.length !== pins.length) return null;
  const lats = placed.map((p) => p.lat), lngs = placed.map((p) => p.lng);
  const centre = { lat: typeof s.centerLat === 'number' ? s.centerLat : (Math.min(...lats) + Math.max(...lats)) / 2, lng: typeof s.centerLng === 'number' ? s.centerLng : (Math.min(...lngs) + Math.max(...lngs)) / 2 };
  // The frame: half a step beyond the outermost points, as on the visibility report.
  const half = (Number(s.spacingKm) || 1.6) / 2;
  const padLat = half / 111, padLng = half / (111 * Math.cos((centre.lat * Math.PI) / 180));
  const W = Math.min(...lngs) - padLng, E = Math.max(...lngs) + padLng, S = Math.min(...lats) - padLat, N = Math.max(...lats) + padLat;
  const top = mercY(N), bottom = mercY(S);
  const where = (lat: number, lng: number) => ({ left: ((lng - W) / (E - W)) * 100, top: ((top - mercY(lat)) / (top - bottom)) * 100 });
  const round = (v: number) => +v.toFixed(6);
  const map: EmbedMap = {
    style: embedMapStyle(dark),
    dark,
    bounds: [[round(W), round(S)], [round(E), round(N)]],
    frame: [round(W), round(S), round(E), round(N)],
    at: [...placed.map((p): [number, number] => [round(p.lng), round(p.lat)]), [round(centre.lng), round(centre.lat)]],
    ai: placed.map(aiCode).join(''),
  };
  return { map, ratio: (E - W) / (top - bottom), spots: placed.map((p) => where(p.lat, p.lng)), centre: where(centre.lat, centre.lng) };
}

/**
 * The report: the scan's headline numbers and its points. With coordinates, every point is a pin
 * where it is on the ground (the visibility report's map); without them, the grid of squares.
 */
export function embedReport(s: EmbedScan, pins: EmbedPin[], brand: EmbedBrand, reportHref: string | null, layout: ReturnType<typeof embedLayout> = null, view: { /** Its own headline numbers in place of the scan's four. */ stats?: [value: string, label: string][]; /** No Map pack / AI answer switch. */ rankOnly?: boolean; foot?: string; /** Markup of the caller's own (already escaped) placed under the top line, and after the picture. */ lead?: string; after?: string } = {}) {
  const n = s.gridSize, mid = (n - 1) / 2;
  const done = pins.filter((p) => p.status === 'COMPLETED');
  const measured = done.filter(p => p.oneBox !== 'unknown');
  const top3 = measured.filter(p => p.oneBox ? p.oneBox === 'own' : p.rankFound && p.rankFound <= 3).length;
  const top3Text = measured.length ? `${top3} of ${measured.length}` : '—';
  const cited = done.filter((p) => p.targetCitedInAi).length;
  const when = s.completedAt ? s.completedAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : '';
  const place = [s.city, s.stateCode].filter(Boolean).join(', ');
  const own = done.filter(p => p.oneBox === 'own').length;
  const other = done.filter(p => p.oneBox === 'other').length;
  const panels = (own ? `<span><i class="k-own"></i>1-Box · Own panel (${own})</span>` : '') +
    (other ? `<span><i class="k-other"></i>1-Box · Other business (${other})</span>` : '');
  const summary = `Map rank at each of the ${pins.length} ${layout ? '' : 'grid '}points. ` +
    (measured.length ? `${top3Text} rank in the top 3.` : 'No verified local results.') +
    (panels ? ` This business held ${own} of ${own + other} OneBox panels.` : '');
  // A full square grid says its size; a circle, rings or hand-placed points say how many there are.
  const shape = !layout || pins.length === n * n ? `${n}×${n} grid` : `${pins.length} points`;
  let picture: string;
  if (layout) {
    const pt = (i: number) => `left:${layout.spots[i].left.toFixed(2)}%;top:${layout.spots[i].top.toFixed(2)}%`;
    const dots = pins.map((p, i) => { const v = rankLook(p); return `<span class="at" style="${pt(i)}"><span class="pin ${v.k}" title="${esc(v.tip)}">${esc(v.t)}</span></span>`; }).join('');
    const biz = `<span class="at" data-biz style="left:${layout.centre.left.toFixed(2)}%;top:${layout.centre.top.toFixed(2)}%"><span class="bizpin" title="${esc(s.targetBusiness)}">${STORE}</span></span>`;
    const sw = (k: string, t: string) => `<span><i class="${k}"></i>${t}</span>`;
    picture = `<div class="mapbox" id="mapbox"><div id="map"></div><div class="plot" role="img" aria-label="${esc(summary)}"><div style="--ar:${layout.ratio.toFixed(4)}">${dots}${biz}</div></div></div>
<div class="legend" data-mode="rank" aria-hidden="true">${sw('k1', '#1')}${sw('k2', '#2–3')}${sw('k3', '#4–10')}${sw('k4', '#11+ or not found')}${panels}${done.length < pins.length ? sw('kx', 'No result') : ''}</div>
<div class="legend" data-mode="ai" aria-hidden="true" hidden>${sw('ka sq', 'Named in the AI answer')}${sw('kn sq', 'Not named in it')}${sw('kx', 'No AI answer')}</div>`;
  } else {
    const at = new Map(pins.map((p) => [p.rowIdx + '_' + p.colIdx, p]));
    const cells: string[] = [];
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const p = at.get(r + '_' + c);
        const centre = r === mid && c === mid ? ' mid' : '';
        // A circle grid has no point in its corners: those squares stay empty.
        if (!p) { cells.push('<div aria-hidden="true"></div>'); continue; }
        if (p.status !== 'COMPLETED') { cells.push(`<div class="cell rx${centre}" title="No result at this point"></div>`); continue; }
        if (p.oneBox) {
          const look = rankLook(p);
          cells.push(`<div class="cell ${look.k}${centre}" title="${esc(look.tip)}">${esc(look.t)}</div>`);
          continue;
        }
        const k = p.rankFound ? (p.rankFound <= 3 ? 'r1' : p.rankFound <= 10 ? 'r2' : 'r3') : 'r0';
        cells.push(`<div class="cell ${k}${centre}" title="${p.rankFound ? 'Map rank ' + p.rankFound : 'Not in the map results'}">${p.rankFound ?? '–'}</div>`);
      }
    picture = `<style>.grid{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:4px;max-width:520px}.cell{aspect-ratio:1;border-radius:6px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:clamp(11px,2.4vw,16px);color:#fff;font-variant-numeric:tabular-nums}.r1{background:#15803d}.r2{background:#a16207}.r3{background:#c2410c}.r0{background:#b91c1c}.rx{background:var(--line);color:var(--muted)}.mid{box-shadow:inset 0 0 0 3px var(--ink)}.legend i{border:0;border-radius:3px;width:10px;height:10px}</style>
<div class="grid" style="--n:${n}" role="img" aria-label="${esc(summary)} The outlined square is the business.">${cells.join('')}</div>
<div class="legend" aria-hidden="true"><span><i class="r1"></i>Rank 1–3</span><span><i class="r2"></i>4–10</span><span><i class="r3"></i>11–20</span><span><i class="r0"></i>Not in the map results</span>${panels}</div>`;
  }
  return `${embedTop(brand, when ? `<span class="badge">${view.lead ? 'Searched' : 'Updated'} ${esc(when)}</span>` : '')}
${view.lead ?? ''}<div class="head"><div><h1>${esc(s.targetBusiness)}</h1><p class="sub">“${esc(s.keyword)}”, ${shape}${place ? ' around ' + esc(place) : ''}</p></div>${layout && !view.rankOnly ? '<div class="pills" id="pills" role="group" aria-label="Show" hidden><button type="button" data-mode="rank" aria-pressed="true">Map pack</button><button type="button" data-mode="ai" aria-pressed="false">AI answer</button></div>' : ''}</div>
${view.stats ? `<div class="stats">${view.stats.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>` : `<div class="stats"><div class="stat"><b>${pct(s.solv)}</b><span>Share of local voice</span></div><div class="stat"><b>${typeof s.arp === 'number' ? s.arp.toFixed(1) : '—'}</b><span>Average map rank</span></div><div class="stat"><b>${top3Text}</b><span>Points in the top 3</span></div><div class="stat"><b>${cited} of ${done.length}</b><span>AI Overviews naming it</span></div></div>`}
${picture}
<div class="foot"><span>${view.foot ? esc(view.foot) : `Each ${layout ? 'pin' : 'square'} is one real-phone search at that spot.`}</span>${reportHref ? `<a href="${esc(reportHref)}" target="_blank" rel="noopener">Open the full report</a>` : ''}</div>${view.after ?? ''}`;
}
