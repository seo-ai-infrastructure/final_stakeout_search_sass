import { hostOf } from '@stakeout/core/brandHost';
import { embedLayout, embedPage, embedReport, embedTop, esc } from '@/lib/embedHtml';
import { brandForEmbed } from '@/lib/brandShare';
import { prospectView } from '@/lib/prospects';

export const dynamic = 'force-dynamic';

type Range = { low: number; high: number };
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const span = (r: Range, pre = '') => (r.low === r.high ? pre + num(r.low) : `${pre}${num(r.low)} to ${pre}${num(r.high)}`);

/** Styles for the brief's own sections; the page's base styles (colours, type, the map) come from the embed page. */
const CSS = `<style>
.eyebrow{margin:18px 0 0;font-size:13px;font-weight:600;color:var(--accent)}
.lede{margin:14px 0 4px;font-size:16px;line-height:1.55;max-width:68ch}
.sec{margin-top:30px;padding-top:22px;border-top:1px solid var(--line)}
.sec h2{margin:0 0 4px;font-size:19px;line-height:1.3}.sec p{margin:6px 0;max-width:70ch}.muted{color:var(--muted);font-size:13.5px}
.tag{display:inline-block;font-size:12.5px;font-weight:600;color:#92400e;background:#fef3c7;border:1px solid #fcd34d;border-radius:999px;padding:2px 10px;margin-left:8px;vertical-align:2px}
.hero{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin:14px 0 6px}
.hero div{background:var(--tile);border:1px solid var(--line);border-radius:12px;padding:16px 18px}.hero b{display:block;font-size:26px;line-height:1.2;font-variant-numeric:tabular-nums}.hero span{color:var(--muted);font-size:13.5px}
.rows{margin-top:10px}.row{display:grid;grid-template-columns:minmax(150px,1.1fr) minmax(120px,.9fr) 2fr;gap:14px;align-items:center;padding:11px 0;border-top:1px solid var(--line)}
.row:first-child{border-top:0}.row b{font-variant-numeric:tabular-nums;white-space:nowrap}
.track{position:relative;height:10px;border-radius:5px;background:var(--line)}.track i{position:absolute;top:0;bottom:0;border-radius:5px;background:var(--accent)}.track.now i{background:var(--muted)}
@media (max-width:599px){.row{grid-template-columns:1fr auto}.track{grid-column:1/-1}}
.facts{margin:10px 0 0;padding:0;list-style:none}.facts li{padding:9px 0 9px 22px;border-top:1px solid var(--line);position:relative}.facts li:first-child{border-top:0}
.facts li::before{content:"";position:absolute;left:4px;top:17px;width:7px;height:7px;border-radius:50%;background:var(--accent)}
.kw{width:100%;border-collapse:collapse;margin-top:10px;text-align:left}.kw th{font-size:12.5px;font-weight:600;color:var(--muted);padding:8px 10px 8px 0;border-bottom:1px solid var(--line)}.kw td{padding:10px 10px 10px 0;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums}.kw td:first-child{font-weight:600}
.why{display:inline-block;font-size:12px;font-weight:600;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:1px 9px;white-space:nowrap}
.vids{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin-top:14px}.vid{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--card,transparent)}.vid video{display:block;width:100%;aspect-ratio:9/16;max-height:520px;background:#000}.vid figcaption{padding:12px 14px}.vid figcaption b{display:block;font-size:15px}.vid figcaption span{display:block;margin-top:3px;font-size:13px;color:var(--muted)}.vid a{display:inline-block;margin-top:8px;font-size:13px}
.px{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.assume{display:flex;flex-wrap:wrap;gap:8px 22px;margin:12px 0 0;padding:12px 14px;background:var(--tile);border:1px solid var(--line);border-radius:10px;font-size:13.5px;color:var(--muted)}.assume b{color:var(--ink)}
@media print{.mapbox{break-inside:avoid}.sec{break-inside:avoid}}
</style>`;

/**
 * GET /prospect/<token>: the brief a prospect's draft links to, "90-day visibility brief". It is
 * about the prospect alone: where that business came up for the search, what it pays for, and a
 * modeled range for what the top three would bring over 90 days. The business the scan was run for
 * is never named, in the page or its title, and there is no preview metadata. Every projected
 * figure is a range with its assumptions beside it. Not indexed.
 */
export async function GET(req: Request, c: { params: Promise<{ token: string }> }) {
  const dark = new URL(req.url).searchParams.get('theme') === 'dark';
  const v = await prospectView((await c.params).token).catch(() => null);
  if (!v) return embedPage(404, `${embedTop(null)}<p class="note">This page is not available.</p>`, dark, 'Local visibility brief');
  const { brand } = await brandForEmbed(v.userId, hostOf(req.headers)).catch(() => ({ brand: null }));
  const r = v.data.row, p = v.data.projection, site = v.data.site, f = v.data.figures;
  const market = v.data.market ?? [], score = (v.data as { visibility?: { score?: number } }).visibility?.score;
  const place = [v.scan.city, v.scan.stateCode].filter(Boolean).join(', ');
  const s = { targetBusiness: v.name, keyword: v.scan.keyword, gridSize: v.scan.gridSize, completedAt: v.scan.completedAt, arp: r.averagePosition, solv: null, city: v.scan.city, stateCode: v.scan.stateCode, centerLat: v.scan.centerLat, centerLng: v.scan.centerLng, spacingKm: v.scan.spacingKm };
  const done = v.pins.filter((x) => x.status === 'COMPLETED').length;
  const layout = embedLayout(s, v.pins, dark);
  const paying = r.lsaPoints + r.adPoints > 0;

  const lede = r.points === 0
    ? `Across ${done} real-phone searches for “${esc(v.scan.keyword)}”${place ? ' around ' + esc(place) : ''}, ${esc(v.name)} did not come up in the local results.${paying ? ' It was paying for ads on that search at the same time.' : ''}`
    : `Across ${done} real-phone searches for “${esc(v.scan.keyword)}”${place ? ' around ' + esc(place) : ''}, ${esc(v.name)} came up at ${r.points}, on average in position ${r.averagePosition?.toFixed(1)}. ${r.inTop3 ? `It was in the top three at ${r.inTop3}.` : 'It was never in the top three.'} The top three take most of the calls.`;
  const lead = `${CSS}<p class="eyebrow">Prospecting brief: the next 90 days</p><p class="lede">${lede}</p>`;

  // Each projected figure as a bar from its low to its high end, on one scale for the visits and one for the money.
  const bar = (x: Range, max: number, now = false) => `<div class="track${now ? ' now' : ''}" aria-hidden="true"><i style="left:${max ? ((x.low / max) * 100).toFixed(1) : 0}%;width:${max ? Math.max(1.5, ((x.high - x.low) / max) * 100).toFixed(1) : 0}%"></i></div>`;
  const row = (label: string, value: string, track: string) => `<div class="row"><span>${label}</span><b>${value}</b>${track}</div>`;
  let projection = '';
  if (p) {
    const vMax = Math.max(p.visitsTop3.high, 1), mMax = Math.max(p.extraRevenue.high, p.adCost?.high ?? 0, 1), a = p.assumptions;
    const where = f?.place ? esc(f.place.split(',')[0]) : esc(place || 'this area');
    const group = market.length > 1 ? `<section class="sec"><h2>The searches customers make in ${where}</h2>
<p class="muted">The search that was scanned, then the most searched and the most expensive related searches here, from Google’s own keyword figures. Near-identical searches that share one set of figures are counted once.</p>
<table class="kw"><thead><tr><th scope="col">Search</th><th scope="col">Searches a month</th><th scope="col">Advertisers pay, a click</th><th scope="col"><span style="position:absolute;left:-9999px">Why it is here</span></th></tr></thead><tbody>
${market.map((k) => `<tr><td>${esc(k.keyword)}</td><td>${num(k.searches)}</td><td>${k.cpc ? '$' + k.cpc.toFixed(2) : '–'}</td><td><span class="why">${k.why === 'scanned' ? 'Scanned' : k.why === 'most searched' ? 'Most searched' : 'Highest cost'}</span></td></tr>`).join('')}
</tbody></table></section>` : '';
    projection = `${group}<section class="sec"><h2>What ranking in the top three could bring in 90 days<span class="tag">Modeled estimate</span></h2>
<p class="muted">${market.length > 1 ? `Across the ${market.length} searches above` : `For this search${f?.searches ? ' (' + num(f.searches) + ' searches a month)' : ''}`} in ${where}, with the assumptions below. ${market.length > 1 && p.overlap ? `The largest search is counted in full and each of the others at ${Math.round(p.overlap * 100)}%, since many are the same people searching again in other words. ` : ''}Position was measured for the scanned search; the others are assumed to sit where it does today. These are ranges, not a forecast or a promise.</p>
<div class="rows">
${row('Searches in 90 days', num(p.searches), '<span></span>')}
${row('Visits at today’s position', span(p.visitsNow), bar(p.visitsNow, vMax, true))}
${row('Visits in the top three', span(p.visitsTop3), bar(p.visitsTop3, vMax))}
${row('Extra calls', span(p.extraCalls), '<span></span>')}
${row('Extra jobs', span(p.extraJobs), '<span></span>')}
${row('Extra revenue', span(p.extraRevenue, '$'), bar(p.extraRevenue, mMax))}
${p.adCost ? row('Cost to buy those visits as ad clicks', span(p.adCost, '$'), bar(p.adCost, mMax, true)) : ''}
</div>
<div class="assume"><span>Assumes <b>${+(a.callRate * 100).toFixed(1)} calls</b> per 100 visits</span><span><b>${+(a.closeRate * 100).toFixed(0)} jobs</b> per 100 calls</span><span><b>$${num(a.jobValue)}</b> an average job</span><span>${p.topShare ? `A top-three listing is taken to get <b>${+(p.topShare.low * 100).toFixed(1)}% to ${+(p.topShare.high * 100).toFixed(1)}%</b> of searches` : 'Click share by position is an estimate'}</span></div></section>`;
  }

  const facts: string[] = [];
  if (r.points) facts.push(`In the local results at <b>${r.points} of ${done}</b> points searched${r.inTop3 ? `, and in the top three at ${r.inTop3}` : ', and in the top three at none'}.`);
  else facts.push(`Not in the local results at any of the ${done} points searched.`);
  if (r.lsaPoints) facts.push(`A Local Services Ad was running at <b>${r.lsaPoints}</b> of those points.`);
  if (r.adPoints) facts.push(`A Google Ad was running at <b>${r.adPoints}</b> of those points.`);
  if (!paying) facts.push('No ads from this business were seen on this search.');
  if (r.reviews !== null) facts.push(`Google shows <b>${num(r.reviews)}</b> reviews${r.rating ? ` at ${r.rating.toFixed(1)} stars` : ''}.`);
  if (site?.reachable) {
    if (!site.tapToCall) facts.push('The website’s homepage has no tap-to-call link for a phone visitor.');
    if (!site.https) facts.push('The website does not load securely (https).');
    if (!site.mobileViewport) facts.push('The homepage is not set up for a phone screen.');
  }
  const after = `${projection}<section class="sec"><h2>What the searches showed</h2><ul class="facts">${facts.map((x) => `<li>${x}</li>`).join('')}</ul></section>
<section class="sec"><h2>How this was measured</h2><p class="muted">Each pin on the map is one search for “${esc(v.scan.keyword)}” made on a real Android phone at that spot${v.scan.completedAt ? ' on ' + v.scan.completedAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : ''}. The number on a pin is where ${esc(v.name)} came up in the local results there; NF means it did not. Rankings change from day to day and from spot to spot, so this is one day’s picture.</p></section>`;

  const token = (await c.params).token, base = '/prospect/' + encodeURIComponent(token);
  const vids = v.recordings.length ? `<section class="sec"><h2>Watch the searches</h2><p class="muted">Screen recordings from the phone, exactly as each search ran. Nothing is edited.</p><div class="vids">${v.recordings.map((x) => {
    const where = x.city ? ' in ' + esc(x.city) : '';
    const head = x.kind === 'best' ? `Strongest spot: #${x.rank}${where}` : x.rank === null ? `Weakest spot: not in the results${where}` : `Weakest spot: #${x.rank}${where}`;
    const src = `${base}/video/${encodeURIComponent(x.pinId)}`;
    return `<figure class="vid"><video controls preload="none" playsinline data-pin="${esc(x.pinId)}" src="${src}"></video><figcaption><b>${head}</b><span>Search: “${esc(v.scan.keyword)}”</span><a href="${src}" target="_blank" rel="noopener">Open the recording in a new tab</a></figcaption></figure>`;
  }).join('')}</div></section>` : '';
  // A one-pixel image at the foot loads only when the page is scrolled to its end.
  // Opened: said by the page's script after 2.5 seconds in a visible tab. Read: the image below.
  const seenTop = `<span data-seen="${base}/seen" hidden></span>`, seenEnd = `<img class="px" alt="" width="1" height="1" loading="lazy" src="${base}/seen?k=read">`;
  const hero = `<div class="hero">${typeof score === 'number' ? `<div><b>${score.toFixed(1)} <span style="font-size:15px;font-weight:500">of 100</span></b><span>Local search visibility score today</span></div>` : ''}<div><b>${r.averagePosition === null ? 'Not found' : r.averagePosition.toFixed(1)}</b><span>Average position where it came up</span></div><div><b>${r.inTop3} of ${done}</b><span>Points in the top three</span></div><div><b>${paying ? `${r.lsaPoints} and ${r.adPoints}` : 'None seen'}</b><span>${paying ? 'Points with a Local Services Ad, and with a Google Ad' : 'Ads on this search'}</span></div></div>`;
  const title = `${v.name}: 90-day prospecting brief for “${v.scan.keyword}”${place ? ', ' + place : ''}`;
  return embedPage(200, embedReport(s, v.pins, brand, null, layout, { stats: [], rankOnly: true, foot: 'Each pin is one real-phone search at that spot.', lead: lead + seenTop, after: hero + vids + after + seenEnd }), dark, title, layout?.map, true);
}
