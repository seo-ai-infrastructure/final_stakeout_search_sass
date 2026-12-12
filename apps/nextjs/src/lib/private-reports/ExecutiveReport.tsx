import React from 'react';
import type { mapPrivateChromeReport } from './mapChromeReport';

export type ExecutiveReportData = ReturnType<typeof mapPrivateChromeReport>['data'];
export type ExecutiveReportEvidence = ReturnType<typeof mapPrivateChromeReport>['evidence'];

export type ExecutiveSpotlight = {
  locationId: string;
  title: string;
  localLabel: string;
  aiLabel: string;
  excerpt: string;
  receiptUrl: string;
  imageDataUrl?: string | null;
  imageAlt?: string;
  qrDataUrl?: string | null;
  captureLabel?: string;
};

export type ExecutiveReportProps = {
  data: ExecutiveReportData;
  evidence: ExecutiveReportEvidence;
  logoDataUrl: string;
  mapDataUrl: string;
  spotlights: ExecutiveSpotlight[];
  /** Pass only a verified description of the capture method. */
  captureBadge?: string;
  dashboardUrl: string;
};

const COLORS = {
  top3: '#118466', ranks4to5: '#2c72aa', ranks6to9: '#ad6d14', ranks10to20: '#ad5b28',
  not_found: '#5c6879', other_onebox: '#9b7315', ai: '#7651ba',
};
type Pin = ExecutiveReportData['pins'][number];
const pinLabel = (id: string) => id.replace(/^R(\d+)C(\d+)$/, 'R$1 · C$2');
const displayRank = (pin: Pin): string => pin.localState === 'other_onebox' ? 'Other Box'
  : pin.rank === null ? 'None' : pin.rank >= 10 ? '10+' : String(pin.rank);
const percent = (value: number | null) => value === null ? '—' : `${Number(value.toFixed(1))}%`;
const countOf = (data: ExecutiveReportData, id: string) => data.overlap.find(x => x.id === id)?.count ?? 0;
const sector = (pin: Pin, size: number) => {
  const middle=(size-1)/2, vertical=pin.row-middle, horizontal=pin.col-middle;
  if (!vertical && !horizontal) return 'Center';
  if (Math.abs(horizontal)>=1.8*Math.abs(vertical)) return horizontal<0?'West':'East';
  if (Math.abs(vertical)>=1.8*Math.abs(horizontal)) return vertical<0?'North':'South';
  return (vertical<0?'North':'South')+(horizontal<0?'west':'east');
};
const safeLink = (value: string): string => {
  try {
    const url = new URL(value, 'https://www.stakeoutsearch.com');
    return url.origin === 'https://www.stakeoutsearch.com' && url.pathname.startsWith('/scans/') ? url.href : '#';
  } catch { return '#'; }
};

function Arrow() { return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>; }

function Header({ logo, page }: { logo: string; page: number }) {
  return <header className="executive-header">
    <img className="executive-logo" src={logo} alt="Stakeout Search" />
    <div className="executive-edition"><span className="executive-red-dot" /><strong>SEARCH INTELLIGENCE</strong><span>{page === 1 ? 'Executive snapshot' : 'Evidence & priorities'}</span></div>
  </header>;
}

function Footer({ page }: { page: number }) {
  return <footer className="executive-footer"><span>Private executive brief</span><span className="executive-page-number">{String(page).padStart(2, '0')} / 02</span></footer>;
}

function Ring({ count, total, color }: { count: number; total: number; color: string }) {
  const radius = 27, circumference = 2 * Math.PI * radius;
  return <svg className="executive-ring" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r={radius} fill="none" stroke="#e7ebf0" strokeWidth="5" />
    <circle cx="32" cy="32" r={radius} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${circumference * count / Math.max(1, total)} ${circumference}`} transform="rotate(-90 32 32)" />
    <text x="32" y="36" textAnchor="middle" fill={color}>{count}<tspan className="ring-total">/{total}</tspan></text>
  </svg>;
}

function Metrics({ data }: { data: ExecutiveReportData }) {
  const m = data.metrics, total = data.pins.length;
  return <section className="executive-metrics" aria-label="Key scan metrics">
    <article className="executive-kpi"><div><span>LOCAL TOP THREE</span><strong>{percent(m.localTop3.percent)}</strong><small>{m.localTop3.count} of {total} locations</small></div><Ring count={m.localTop3.count} total={total} color={COLORS.top3} /></article>
    <article className="executive-kpi executive-kpi-rank"><div><span>AVG. OBSERVED RANK</span><strong>{m.averageObservedRank.display}</strong><small>{m.averageObservedRank.denominator} ranked · {m.averageObservedRank.unranked} unranked</small></div><div className="executive-rank-gauge" aria-label="Lower rank is better"><span>LOWER IS BETTER</span><div><i style={{ left: `${Math.max(0, Math.min(100, ((m.averageObservedRank.value ?? 1) - 1) / 9 * 100))}%` }} /></div><p><b>#1</b><b>#10</b></p></div></article>
    <article className="executive-kpi"><div><span>AI OVERVIEW PRESENCE</span><strong>{percent(m.aiOverviewPresence.percent)}</strong><small>{m.aiOverviewPresence.count} of {total} locations</small></div><Ring count={m.aiOverviewPresence.count} total={total} color={COLORS.ai} /></article>
    <article className="executive-kpi"><div><span>AI BUSINESS CITATION</span><strong>{percent(m.businessAiCoverage.percent)}</strong><small>{m.businessAiCoverage.count} of {total} locations</small></div><Ring count={m.businessAiCoverage.count} total={total} color={COLORS.ai} /></article>
  </section>;
}

function GeographicMatrix({ data, evidence, mapDataUrl }: Pick<ExecutiveReportProps, 'data' | 'evidence' | 'mapDataUrl'>) {
  const urls = new Map(evidence.pins.map(p => [p.id, p.originalEvidenceUrl]));
  const points = data.pins;
  const localLegend = [
    { label: '#1', detail: 'Rank', pin: points.find(p => p.localState === 'ranked' && p.rank === 1) },
    { label: '#2–3', detail: 'Rank', pin: points.find(p => p.localState === 'ranked' && p.rank !== null && p.rank >= 2 && p.rank <= 3) },
    { label: '#4–10', detail: 'Rank', pin: points.find(p => p.localState === 'ranked' && p.rank !== null && p.rank >= 4 && p.rank <= 10) },
    { label: 'None', detail: 'Absent from captured local list', pin: points.find(p => p.localState === 'outside') },
    { label: 'Other Box', detail: 'Another business’s OneBox', pin: points.find(p => p.localState === 'other_onebox') },
  ].flatMap(({ pin, ...entry }) => pin ? [{ ...entry, style: pin.localStyle }] : []);
  const byRow = new Map<number, Pin[]>(), byColumn = new Map<number, Pin[]>();
  points.forEach(p => { byRow.set(p.row, [...(byRow.get(p.row) ?? []), p]); byColumn.set(p.col, [...(byColumn.get(p.col) ?? []), p]); });
  return <section className="executive-geography" aria-labelledby="executive-geography-title">
    <div className="executive-section-head"><div><span className="executive-kicker">GEOGRAPHIC PROOF</span><h2 id="executive-geography-title">One market. Two routes to visibility.</h2></div><p>{data.scan.gridSize} × {data.scan.gridSize} locations <i /> {Number(data.scan.spacingMiles.toFixed(1))} mi spacing</p></div>
    <div className="executive-map-frame">
      <svg className="executive-map" viewBox="0 0 1440 1000" role="img" aria-label={`Observed local rank and AI citation at ${points.length} locations across ${data.scan.market}. Each numbered point links to its source capture.`}>
        <image href={mapDataUrl} x="0" y="0" width="1440" height="1000" />
        <rect x="0" y="0" width="1440" height="1000" fill="#f8fafb" opacity=".11" />
        {[...byRow.values(), ...byColumn.values()].map((group, index) => {
          const sorted = [...group].sort((a,b) => a.row-b.row || a.col-b.col), a = sorted[0], b = sorted.at(-1)!;
          return <line key={index} x1={a.xNormalized*1440} y1={a.yNormalized*1000} x2={b.xNormalized*1440} y2={b.yNormalized*1000} stroke="#566f84" strokeWidth="2" strokeOpacity=".3" strokeDasharray="5 8" />;
        })}
        {[...byColumn].map(([column, group]) => <g key={`column-${column}`} transform={`translate(${group[0].xNormalized*1440},35)`} className="executive-map-index"><rect x="-33" y="-19" width="66" height="38" rx="8" fill="#fffffff2" stroke="#d7e0e8" strokeWidth="2"/><text x="0" y="10" textAnchor="middle">C{column+1}</text></g>)}
        {[...byRow].map(([row, group]) => <g key={`row-${row}`} transform={`translate(${Math.min(...points.map(p=>p.xNormalized))*1440-116},${group[0].yNormalized*1000})`} className="executive-map-index"><rect x="-33" y="-19" width="66" height="38" rx="8" fill="#fffffff2" stroke="#d7e0e8" strokeWidth="2"/><text x="0" y="10" textAnchor="middle">R{row+1}</text></g>)}
        {points.map(p => {
          const x=p.xNormalized*1440, y=p.yNormalized*1000;
          const other = p.localState === 'other_onebox', word=p.rank===null;
          return <a key={p.id} href={safeLink(urls.get(p.id) ?? data.scan.sourceUrl)} target="_blank" rel="noopener noreferrer" aria-label={`${pinLabel(p.id)}: local ${displayRank(p)}; ${p.citedInAi ? 'business cited in AI' : p.aiAnswer ? 'AI appeared without the business' : 'no AI Overview'}`}>
            <g transform={`translate(${x},${y})`}>
              <ellipse cx="0" cy="4" rx={other?65:45} ry="43" fill="#152336" opacity=".12" />
              {p.aiAnswer && <rect x={other?-68:-48} y="-48" width={other?136:96} height="96" rx={other?24:48} fill="white" stroke={COLORS.ai} strokeWidth="6" />}
              <rect x={other?-61:-41} y="-41" width={other?122:82} height="82" rx={other?19:41} fill={p.localStyle.fill} stroke={p.localStyle.border} strokeWidth="4" />
              {other ? <text textAnchor="middle" fill={p.localStyle.textColor} className="executive-map-word"><tspan x="0" y="-4">Other</tspan><tspan x="0" y="24">Box</tspan></text> : <text textAnchor="middle" x="0" y={word?10:14} fill={p.localStyle.textColor} className={word?'executive-map-word':'executive-map-number'}>{displayRank(p)}</text>}
              {p.citedInAi && <g transform={`translate(${other?56:35},-35)`}><circle r="17" fill={COLORS.ai} stroke="white" strokeWidth="4" /><path d="m-7 0 5 5 9-10" stroke="white" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>}
            </g>
          </a>;
        })}
        <g className="executive-map-compass" transform="translate(1375,130)"><path d="M0 28V-9m-8 10L0-12 8 1" fill="none" stroke="#243348" strokeWidth="3" /><text x="0" y="-24" textAnchor="middle">N</text></g>
      </svg>
      <div className="executive-map-caption"><strong>{data.scan.market}</strong><span>© OpenStreetMap contributors</span></div>
    </div>
    <div className="executive-map-legend" aria-label="Map legend">
      <div className="executive-local-key">{localLegend.map(entry => <span key={entry.label}><b className="legend-rank" style={{ background: entry.style.fill, color: entry.style.textColor, borderColor: entry.style.border }}>{entry.label}</b>{entry.detail}</span>)}</div>
      <div className="executive-ai-key"><span><i className="legend-aio-ring" />AI Overview appeared</span><span><i className="legend-aio-check">✓</i>Business cited in AI</span><strong>Numbers show local rank. AI markers show a separate search surface.</strong></div>
    </div>
  </section>;
}

function SurfaceBreakdown({ data }: { data: ExecutiveReportData }) {
  const cells = [
    {id:'both', label:'Both surfaces', note:'Local top three + AI citation', className:'both'},
    {id:'ai_only', label:'AI beyond top three', note:'AI citation without a top-three rank', className:'ai-only'},
    {id:'local_only', label:'Local top three only', note:'Top-three rank without an AI citation', className:'local-only'},
    {id:'neither', label:'Neither surface', note:'No top-three rank or AI citation', className:'neither'},
  ];
  const gaps=data.pins.filter(p=>p.overlap==='neither');
  return <section className="executive-breakdown" aria-labelledby="executive-breakdown-title">
    <div className="executive-section-head"><div><span className="executive-kicker">SURFACE BREAKDOWN</span><h2 id="executive-breakdown-title">See the coverage. Find the gaps.</h2></div></div>
    <div className="executive-surface-layout"><div className="executive-quadrant">{cells.map(cell=><article className={`quadrant-cell ${cell.className}`} key={cell.id}><strong>{countOf(data,cell.id)}</strong><div><h3>{cell.label}</h3><p>{cell.note}</p></div></article>)}</div><aside className="executive-union"><span>VISIBLE ON AT LEAST ONE SURFACE</span><div><strong>{data.metrics.eitherSurface.count}</strong><b>/ {data.pins.length}</b></div><p>Distinct locations with a local top-three result, an AI citation, or both.</p><small>Measured gaps: {gaps.map(p=>pinLabel(p.id)).join(', ')}</small></aside></div>
  </section>;
}

function RankDistribution({ data }: { data: ExecutiveReportData }) {
  const names:Record<string,string>={top3:'Top 3',ranks4to5:'Ranks 4–5',ranks6to9:'Ranks 6–9',ranks10to20:'Ranks 10–20',not_found:'None',other_onebox:'Other Box'};
  return <section className="executive-distribution" aria-label="Local rank distribution"><div className="executive-distribution-head"><strong>Local rank distribution</strong><span>Every location accounted for</span></div><div className="executive-stack">{data.rankBands.map(b=><div key={b.id} style={{flex:b.count,background:COLORS[b.id as keyof typeof COLORS]??'#687483'}}><span>{b.count}</span></div>)}</div><div className="executive-stack-legend">{data.rankBands.map(b=><span key={b.id}><i style={{background:COLORS[b.id as keyof typeof COLORS]??'#687483'}}/>{names[b.id]??b.label}<strong>{b.count}</strong></span>)}</div></section>;
}

function Spotlight({ item }: { item: ExecutiveSpotlight }) {
  return <article className="executive-proof-card"><div className="executive-proof-top"><span>{pinLabel(item.locationId)}</span><strong>{item.title}</strong></div><div className="executive-proof-content"><a className="executive-proof-image" href={safeLink(item.receiptUrl)} target="_blank" rel="noopener noreferrer">{item.imageDataUrl ? <img data-proof-image src={item.imageDataUrl} alt={item.imageAlt??'Original captured mobile search result'} /> : <div className="executive-receipt-fallback"><svg viewBox="0 0 30 42" aria-hidden="true"><rect x="2" y="2" width="26" height="38" rx="4"/><path d="m12 15 10 6-10 6Z"/></svg><strong>Original capture</strong><span>Open the source recording</span></div>}<small>{item.captureLabel??'Original device evidence'}</small></a><div className="executive-proof-copy"><div className="executive-proof-facts"><span>{item.localLabel}</span><span>{item.aiLabel}</span></div><blockquote>“{item.excerpt}”</blockquote><div className="executive-receipt-link">{item.qrDataUrl&&<a data-qr-destination={safeLink(item.receiptUrl)} href={safeLink(item.receiptUrl)} target="_blank" rel="noopener noreferrer"><img src={item.qrDataUrl} alt={`QR code for ${pinLabel(item.locationId)} source capture`} /></a>}<a href={safeLink(item.receiptUrl)} target="_blank" rel="noopener noreferrer"><strong>Open capture <Arrow /></strong><small>Sign in to view</small></a></div></div></div></article>;
}

function GrowthPlan({ data }: { data: ExecutiveReportData }) {
  const gaps=data.pins.filter(p=>p.overlap==='neither');
  const steps=[
    {n:'01',title:`Maintain ${data.metrics.aiOutsideTop3.count} AI-only locations`,text:'Review the service claims, business details and contact paths shown in these AI answers. Repeat the same grid and query to check whether inclusion holds.'},
    {n:'02',title:`Prioritize ${gaps.length} measured gaps`,text:`Start in the ${gaps.map(p=>sector(p,data.scan.gridSize).toLowerCase()).join(', ')} sectors. Compare the captured winners at ${gaps.map(p=>pinLabel(p.id)).join(', ')}; check profile relevance and service-area content.`},
    {n:'03',title:'Connect visibility to outcomes',text:'Use tagged website links and call tracking to connect future visits with enquiries and bookings. This scan measures appearance, not calls or revenue.'},
  ];
  return <section className="executive-plan"><div className="executive-section-head"><div><span className="executive-kicker">GROWTH ACTION PLAN</span><h2>Three focused next steps.</h2></div></div><div className="executive-plan-grid">{steps.map(s=><article key={s.n}><span>{s.n}</span><h3>{s.title}</h3><p>{s.text}</p></article>)}</div></section>;
}

export function ExecutiveReport({ data, evidence, logoDataUrl, mapDataUrl, spotlights, captureBadge, dashboardUrl }: ExecutiveReportProps) {
  const m=data.metrics;
  return <main className="executive-report" aria-label="Two-page executive visibility report">
    <nav className="executive-toolbar" aria-label="Report tools"><a href={safeLink(dashboardUrl)}>← Interactive dashboard</a><span>Executive report · 2 pages</span><button type="button" data-executive-print>Save / print PDF</button></nav>
    <div className="executive-pages">
      <article className="executive-page executive-page-one">
        <Header logo={logoDataUrl} page={1}/>
        <section className="executive-title"><div><h1>{data.scan.business}</h1><p className="executive-query">“{data.scan.query}”</p></div><div className="executive-context"><strong>{data.scan.market}</strong><span>Scan created {data.scan.dateLabel}</span><span className="executive-capture-badge">{captureBadge??'Chrome Search · mobile capture'}</span></div></section>
        <section className="executive-banner" aria-label="Executive finding"><div className="executive-banner-number"><strong>{m.aiOutsideTop3.count}</strong><span>LOCATIONS</span></div><div><span className="executive-kicker">THE AI VISIBILITY ADVANTAGE</span><h2>AI sees you beyond the top three.</h2><p>Your business was cited in AI at <strong>{m.aiOutsideTop3.count} locations outside the local top three</strong> — extending observed visibility to <strong>{m.eitherSurface.count} of {data.pins.length} locations</strong> across the two surfaces.</p></div></section>
        <Metrics data={data}/>
        <GeographicMatrix data={data} evidence={evidence} mapDataUrl={mapDataUrl}/>
        <Footer page={1}/>
      </article>
      <article className="executive-page executive-page-two">
        <Header logo={logoDataUrl} page={2}/>
        <SurfaceBreakdown data={data}/>
        <RankDistribution data={data}/>
        <section className="executive-proof" aria-labelledby="executive-proof-title"><div className="executive-section-head"><div><span className="executive-kicker">MOBILE RECEIPT PROOF</span><h2 id="executive-proof-title">The result behind the numbers.</h2></div><span className="executive-proof-source">Captured search evidence</span></div><div className="executive-proof-grid">{spotlights.slice(0,2).map(item=><Spotlight key={item.locationId} item={item}/>)}</div><p className="executive-proof-note">AI card order describes the business cards in the captured answer. It is separate from local rank.</p></section>
        <GrowthPlan data={data}/>
        <section className="executive-method"><strong>Measurement note</strong><p>Based on {data.pins.length} observed locations. Average rank {m.averageObservedRank.display} uses {m.averageObservedRank.denominator} ranked locations and excludes {m.averageObservedRank.unranked} unranked locations. This scan records search visibility; calls and bookings are not measured.</p></section>
        <Footer page={2}/>
      </article>
    </div>
  </main>;
}
