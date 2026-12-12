import React from 'react';
import type { mapPrivateChromeReport } from './mapChromeReport';
import { executiveHeadline, executiveLocalLabel, gridSector } from './executiveReportModel';

export type ExecutiveReportData = ReturnType<typeof mapPrivateChromeReport>['data'];
export type ExecutiveReportEvidence = ReturnType<typeof mapPrivateChromeReport>['evidence'];

export type ExecutiveSpotlight = {
  locationId: string;
  title: string;
  localLabel: string;
  aiLabel: string;
  /** An actual captured excerpt; context is rendered as prose when this is empty. */
  excerpt: string;
  context?: string;
  receiptUrl: string;
  recordingAvailable?: boolean;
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
  basemapStatus?: 'available' | 'unavailable';
  basemapMessage?: string;
  spotlights: ExecutiveSpotlight[];
  /** Pass only a verified description of the capture method. */
  captureBadge?: string;
  dashboardUrl: string;
};

const COLORS = {
  top3: '#118466', ranks4to5: '#2c72aa', ranks6to9: '#ad6d14', ranks10to20: '#ad5b28',
  not_found: '#a64b45', other_onebox: '#9b7315', not_applicable: '#647386', unknown: '#a7b1bc', ai: '#7651ba',
};
type Pin = ExecutiveReportData['pins'][number];
const pinLabel = (id: string) => id.replace(/^R(\d+)C(\d+)$/, 'R$1 · C$2');
const percent = (value: number | null) => value === null ? '—' : `${Number(value.toFixed(1))}%`;
const countOf = (data: ExecutiveReportData, id: string) => data.overlap.find(x => x.id === id)?.count ?? 0;
const pinList = (pins: Pin[], limit = 4) => pins.slice(0, limit).map(pin => pinLabel(pin.id)).join(', ')
  + (pins.length > limit ? ` + ${pins.length - limit} more` : '');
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
    {total > 0 && count > 0 && <circle cx="32" cy="32" r={radius} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${circumference * Math.min(1, count / total)} ${circumference}`} transform="rotate(-90 32 32)" />}
    <text x="32" y="36" textAnchor="middle" fill={color} style={total >= 100 ? { fontSize: 11 } : undefined}>{total ? <>{count}<tspan className="ring-total">/{total}</tspan></> : '—'}</text>
  </svg>;
}

function Metrics({ data }: { data: ExecutiveReportData }) {
  const m = data.metrics, rank = m.averageObservedRank;
  const rankMax = data.pins.some(pin => pin.rank !== null && pin.rank > 10) ? 20 : 10;
  const label = (metric: { count: number; denominator: number }) => metric.denominator ? `${metric.count} / ${metric.denominator} measured` : 'No measured result';
  return <section className="executive-metrics" aria-label="Key scan metrics">
    <article className="executive-kpi"><div><span>LOCAL TOP THREE</span><strong>{percent(m.localTop3.percent)}</strong><small>{label(m.localTop3)}</small></div><Ring count={m.localTop3.count} total={m.localTop3.denominator} color={COLORS.top3} /></article>
    <article className="executive-kpi executive-kpi-rank"><div><span>AVG. OBSERVED RANK</span><strong>{rank.display}</strong><small>{rank.denominator ? `${rank.denominator} numeric ranks` : 'No numeric rank'}</small></div><div className="executive-rank-gauge" aria-label="Lower rank is better"><span>LOWER IS BETTER</span><div>{rank.value !== null && <i style={{ left: `${Math.max(0, Math.min(100, (rank.value - 1) / (rankMax - 1) * 100))}%` }} />}</div><p><b>#1</b><b>#{rankMax}</b></p></div></article>
    <article className="executive-kpi"><div><span>AI OVERVIEW PRESENCE</span><strong>{percent(m.aiOverviewPresence.percent)}</strong><small>{label(m.aiOverviewPresence)}</small></div><Ring count={m.aiOverviewPresence.count} total={m.aiOverviewPresence.denominator} color={COLORS.ai} /></article>
    <article className="executive-kpi"><div><span>AI BUSINESS CITATION</span><strong>{percent(m.businessAiCoverage.percent)}</strong><small>{label(m.businessAiCoverage)}</small></div><Ring count={m.businessAiCoverage.count} total={m.businessAiCoverage.denominator} color={COLORS.ai} /></article>
  </section>;
}

function GeographicMatrix({ data, evidence, mapDataUrl, basemapStatus, basemapMessage }: Pick<ExecutiveReportProps, 'data' | 'evidence' | 'mapDataUrl' | 'basemapStatus' | 'basemapMessage'>) {
  const urls = new Map(evidence.pins.map(p => [p.id, p.originalEvidenceUrl]));
  const points = data.pins;
  const dense = data.scan.gridSize > 7;
  const localLegend = [
    { label: '#1', detail: 'Rank', pin: points.find(p => p.localMeasured && p.localState === 'ranked' && p.rank === 1) },
    { label: '#2–3', detail: 'Rank', pin: points.find(p => p.localMeasured && p.localState === 'ranked' && p.rank !== null && p.rank >= 2 && p.rank <= 3) },
    { label: '#4–10', detail: 'Rank', pin: points.find(p => p.localMeasured && p.localState === 'ranked' && p.rank !== null && p.rank >= 4 && p.rank <= 10) },
    { label: '#11–20', detail: 'Exact rank', pin: points.find(p => p.localMeasured && p.rank !== null && p.rank > 10) },
    { label: '20+', detail: 'Outside captured list', pin: points.find(p => p.localMeasured && p.localState === 'outside') },
    { label: dense ? 'SB' : 'Single Business', detail: dense ? 'Single Business panel' : 'One business panel', pin: points.find(p => p.localMeasured && ['own_onebox', 'other_onebox'].includes(p.localState)) },
    { label: '—', detail: 'No local result', pin: points.find(p => p.localMeasured && p.localState === 'none') },
    { label: '?', detail: 'Unavailable', pin: points.find(p => !p.localMeasured) },
  ].flatMap(({ pin, ...entry }) => pin ? [{ ...entry, style: pin.localStyle }] : []);
  const byRow = new Map<number, Pin[]>(), byColumn = new Map<number, Pin[]>();
  points.forEach(p => { byRow.set(p.row, [...(byRow.get(p.row) ?? []), p]); byColumn.set(p.col, [...(byColumn.get(p.col) ?? []), p]); });
  let minimumSpacing = Infinity;
  for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
    const gap = Math.hypot((points[a].xNormalized - points[b].xNormalized) * 1440, (points[a].yNormalized - points[b].yNormalized) * 1000);
    if (gap > 1) minimumSpacing = Math.min(minimumSpacing, gap);
  }
  const scale = Math.min(1, minimumSpacing / (dense ? 111 : 151));
  const labelScale = dense ? Math.max(.66, scale) : 1;
  const minX = Math.min(...points.map(p => p.xNormalized)) * 1440;
  const minY = Math.min(...points.map(p => p.yNormalized)) * 1000;
  const indexX = Math.max(35, minX - 100 * Math.min(1, Math.max(.6, scale)));
  const indexY = Math.max(28, minY - 92 * Math.min(1, Math.max(.6, scale)));
  const fallback = basemapStatus === 'unavailable';
  return <section className="executive-geography" aria-labelledby="executive-geography-title">
    <div className="executive-section-head"><div><span className="executive-kicker">GEOGRAPHIC PROOF</span><h2 id="executive-geography-title">One market. Two routes to visibility.</h2></div><p>{data.scan.gridSize} × {data.scan.gridSize} grid<br />{points.length} recorded locations · {Number(data.scan.spacingMiles.toFixed(1))} mi spacing</p></div>
    <div className={`executive-map-frame${fallback ? ' executive-map-unavailable' : ''}`}>
      <svg className="executive-map" viewBox="0 0 1440 1000" role="img" aria-label={`Observed local rank and AI citation at ${points.length} recorded locations across ${data.scan.market}. ${fallback ? 'Basemap unavailable; saved coordinates are shown on a neutral grid.' : 'Each point links to its source evidence.'}`}>
        <rect x="0" y="0" width="1440" height="1000" fill="#f1f5f7" />
        {!fallback && <image href={mapDataUrl} x="0" y="0" width="1440" height="1000" />}
        <rect x="0" y="0" width="1440" height="1000" fill="#f8fafb" opacity=".11" />
        {[...byRow.values(), ...byColumn.values()].map((group, index) => {
          const sorted = [...group].sort((a,b) => a.row-b.row || a.col-b.col), a = sorted[0], b = sorted.at(-1)!;
          return <line key={index} x1={a.xNormalized*1440} y1={a.yNormalized*1000} x2={b.xNormalized*1440} y2={b.yNormalized*1000} stroke="#566f84" strokeWidth="2" strokeOpacity=".3" strokeDasharray="5 8" />;
        })}
        {[...byColumn].map(([column, group]) => <g key={`column-${column}`} transform={`translate(${group[0].xNormalized*1440},${indexY}) scale(${labelScale})`} className="executive-map-index"><rect x="-33" y="-19" width="66" height="38" rx="8" fill="#fffffff2" stroke="#d7e0e8" strokeWidth="2"/><text x="0" y="10" textAnchor="middle">C{column+1}</text></g>)}
        {[...byRow].map(([row, group]) => <g key={`row-${row}`} transform={`translate(${indexX},${group[0].yNormalized*1000}) scale(${labelScale})`} className="executive-map-index"><rect x="-33" y="-19" width="66" height="38" rx="8" fill="#fffffff2" stroke="#d7e0e8" strokeWidth="2"/><text x="0" y="10" textAnchor="middle">R{row+1}</text></g>)}
        {points.map(p => {
          const x=p.xNormalized*1440, y=p.yNormalized*1000;
          const single = p.localMeasured && ['other_onebox', 'own_onebox'].includes(p.localState), wide = single && !dense;
          const label = executiveLocalLabel(p), symbol = label === 'Unavailable' ? '?' : label === 'No local result' ? '—' : single ? 'SB' : label;
          const ai = !p.aiPresenceMeasured ? 'AI unavailable' : !p.aiAnswer ? 'no AI Overview' : !p.aiCitationMeasured ? 'AI answer present; business inclusion unverified' : p.citedInAi ? 'business cited in AI' : 'AI appeared without the business';
          return <a key={p.id} href={safeLink(urls.get(p.id) ?? data.scan.sourceUrl)} target="_blank" rel="noopener noreferrer" aria-label={`${pinLabel(p.id)}: local ${label}; ${ai}`}>
            <g transform={`translate(${x},${y}) scale(${scale})`}>
              <ellipse cx="0" cy="4" rx={wide?65:45} ry="43" fill="#152336" opacity=".12" />
              {p.aiAnswer && <rect x={wide?-68:-48} y="-48" width={wide?136:96} height="96" rx={single?24:48} fill="white" stroke={COLORS.ai} strokeWidth="6" />}
              <rect x={wide?-61:-41} y="-41" width={wide?122:82} height="82" rx={single?19:41} fill={p.localStyle.fill} stroke={p.localStyle.border} strokeWidth="4" />
              {wide ? <text textAnchor="middle" fill={p.localStyle.textColor} className="executive-map-word"><tspan x="0" y="-5">Single</tspan><tspan x="0" y="22">Business</tspan></text> : <text textAnchor="middle" x="0" y="14" fill={p.localStyle.textColor} className={`executive-map-number${dense ? ' executive-map-number-dense' : ''}`} style={symbol === '20+' ? { fontSize: dense ? 39 : 33 } : undefined}>{symbol}</text>}
              {p.citedInAi && <g transform={`translate(${wide?56:35},-35)`}><circle r="17" fill={COLORS.ai} stroke="white" strokeWidth="4" /><path d="m-7 0 5 5 9-10" stroke="white" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>}
            </g>
          </a>;
        })}
        <g className="executive-map-compass" transform="translate(1375,100)"><path d="M0 28V-9m-8 10L0-12 8 1" fill="none" stroke="#243348" strokeWidth="3" /><text x="0" y="-24" textAnchor="middle">N</text></g>
      </svg>
      <div className="executive-map-caption"><strong>{data.scan.market}</strong><span>{fallback ? 'Basemap unavailable · saved coordinates' : '© OpenStreetMap contributors'}</span></div>
    </div>
    {fallback && <p className="executive-basemap-note">{basemapMessage || 'Street tiles could not be loaded. The location grid uses the saved scan coordinates.'}</p>}
    <div className="executive-map-legend" aria-label="Map legend">
      <div className="executive-local-key">{localLegend.map(entry => <span key={entry.label}><b className="legend-rank" style={{ background: entry.style.fill, color: entry.style.textColor, borderColor: entry.style.border }}>{entry.label}</b>{entry.detail}</span>)}</div>
      <div className="executive-ai-key"><span><i className="legend-aio-ring" />AI Overview appeared</span><span><i className="legend-aio-check">✓</i>Business cited in AI</span><strong>Numbers are local ranks. 20+ means outside the captured list; it is not a numeric rank.</strong></div>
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
  const gaps=data.pins.filter(p=>p.overlap==='neither'), m=data.metrics;
  return <section className="executive-breakdown" aria-labelledby="executive-breakdown-title">
    <div className="executive-section-head"><div><span className="executive-kicker">SURFACE BREAKDOWN</span><h2 id="executive-breakdown-title">See the coverage. Find the gaps.</h2></div><span className="executive-comparison-note">{m.comparison.denominator} comparable locations</span></div>
    <div className="executive-surface-layout"><div className="executive-quadrant">{cells.map(cell=><article className={`quadrant-cell ${cell.className}`} key={cell.id}><strong>{countOf(data,cell.id)}</strong><div><h3>{cell.label}</h3><p>{cell.note}</p></div></article>)}</div><aside className="executive-union"><span>VISIBLE ON AT LEAST ONE SURFACE</span><div><strong>{m.eitherSurface.denominator ? m.eitherSurface.count : '—'}</strong><b>/ {m.eitherSurface.denominator || '—'}</b></div><p>Distinct locations in the common measured group.</p><small>{gaps.length ? `Measured gaps: ${pinList(gaps,3)}` : m.comparison.denominator ? 'No gap in the comparable locations.' : 'No fully measured location to classify.'}</small></aside></div>
    {m.unavailable.count > 0 && <p className="executive-excluded"><strong>{m.unavailable.count} unavailable for comparison</strong> · At least one surface is unmeasured; these locations are excluded from the four groups above.</p>}
  </section>;
}

function RankDistribution({ data }: { data: ExecutiveReportData }) {
  const names:Record<string,string>={top3:'Top 3',ranks4to5:'Ranks 4–5',ranks6to9:'Ranks 6–9',ranks10to20:'Ranks 10–20',not_found:'20+',other_onebox:'Single Business',not_applicable:'No local result',unknown:'Unavailable'};
  return <section className="executive-distribution" aria-label="Local rank distribution"><div className="executive-distribution-head"><strong>Local rank distribution</strong><span>{data.pins.length} recorded locations accounted for</span></div><div className="executive-stack">{data.rankBands.map(b=><div key={b.id} style={{flex:b.count,background:COLORS[b.id as keyof typeof COLORS]??'#687483'}} aria-label={`${names[b.id]??b.label}: ${b.count}`}><span>{b.percent !== null && b.percent >= 5 ? b.count : ''}</span></div>)}</div><div className="executive-stack-legend">{data.rankBands.map(b=><span key={b.id}><i style={{background:COLORS[b.id as keyof typeof COLORS]??'#687483'}}/>{names[b.id]??b.label}<strong>{b.count}</strong></span>)}</div></section>;
}

function Spotlight({ item }: { item: ExecutiveSpotlight }) {
  return <article className="executive-proof-card"><div className="executive-proof-top"><span>{pinLabel(item.locationId)}</span><strong>{item.title}</strong></div><div className="executive-proof-content"><a className="executive-proof-image" href={safeLink(item.receiptUrl)} target="_blank" rel="noopener noreferrer">{item.imageDataUrl ? <img data-proof-image src={item.imageDataUrl} alt={item.imageAlt??'Original captured mobile search result'} /> : <div className="executive-receipt-fallback"><svg viewBox="0 0 30 42" aria-hidden="true"><rect x="2" y="2" width="26" height="38" rx="4"/><path d="m12 15 10 6-10 6Z"/></svg><div><strong>{item.recordingAvailable ? 'Recording attached' : 'Saved search evidence'}</strong><span>{item.recordingAvailable ? 'Review the original capture.' : 'Inspect the available source record.'} No reviewed still is attached.</span></div></div>}<small>{item.captureLabel??'Saved source evidence'}</small></a><div className="executive-proof-copy"><div className="executive-proof-facts"><span>{item.localLabel}</span><span>{item.aiLabel}</span></div>{item.excerpt ? <blockquote>“{item.excerpt}”</blockquote> : <p className="executive-proof-context">{item.context??'Open the saved source evidence for this coordinate. No clean target quotation is attached.'}</p>}<div className="executive-receipt-link">{item.qrDataUrl&&<a data-qr-destination={safeLink(item.receiptUrl)} href={safeLink(item.receiptUrl)} target="_blank" rel="noopener noreferrer"><img src={item.qrDataUrl} alt={`QR code for ${pinLabel(item.locationId)} source evidence`} /></a>}<a href={safeLink(item.receiptUrl)} target="_blank" rel="noopener noreferrer"><strong>Open evidence <Arrow /></strong><small>Account access required</small></a></div></div></div></article>;
}

function GrowthPlan({ data }: { data: ExecutiveReportData }) {
  const gaps=data.pins.filter(p=>p.overlap==='neither'), m=data.metrics;
  const sectors=[...new Set(gaps.map(p=>gridSector(p,data.scan.gridSize)))].slice(0,3).join(', ');
  const aiStep = data.scan.aiTrackingEnabled === false ? {
    title:'Include AI in the next scan',
    text:'AI tracking was disabled for this capture. Repeat the query and coordinates with AI observations enabled to measure answer presence and business inclusion.',
  } : m.aiOutsideTop3.count ? {
    title:`Maintain ${m.aiOutsideTop3.count} AI-only locations`,
    text:'Review the service claims, business details and contact paths shown in these AI answers. Repeat the same grid and query to check whether inclusion holds.',
  } : m.businessAiCoverage.count ? {
    title:'Protect observed AI inclusion',
    text:`Review the ${m.businessAiCoverage.count} cited locations for accurate service and contact details. Repeat the scan to check whether those citations persist.`,
  } : m.aiOverviewPresence.count ? {
    title:m.aioUncited.count ? 'Review the uncited AI answers' : 'Complete the AI evidence',
    text:m.aioUncited.count ? 'Inspect which businesses and sources appear in the saved AI answers. Check your service information and contact paths against the captured evidence.' : 'AI answers appeared, but business inclusion is not fully measured. Review or repeat those captures before drawing a citation conclusion.',
  } : m.aiOverviewPresence.denominator ? {
    title:'Establish the AI baseline',
    text:'No AI Overview appeared in the measured locations. Repeat this query and grid to monitor changes; use the available local results to guide current priorities.',
  } : {
    title:'Restore the AI observations',
    text:'AI presence is unavailable in this scan. Review capture status and repeat the missing observations before comparing the two search surfaces.',
  };
  const localStep = gaps.length ? {
    title:`Prioritize ${gaps.length} measured gaps`,
    text:`Start with ${sectors} locations: ${pinList(gaps,3)}. Compare captured winners, business-profile relevance and service information.`,
  } : m.unavailable.count ? {
    title:`Complete ${m.unavailable.count} unmeasured locations`,
    text:'Review failed or incomplete captures before treating these locations as visibility gaps. Repeat the missing observations using the same query and coordinates.',
  } : {
    title:'Protect the measured coverage',
    text:'Every comparable location has a local top-three result or AI citation. Review the local-only and AI-only areas, then repeat the same grid to monitor coverage.',
  };
  const steps=[aiStep,localStep,{title:'Connect visibility to outcomes',text:'Use tagged website links and call tracking to connect future visits with enquiries and bookings. This scan measures appearance, not calls or revenue.'}];
  return <section className="executive-plan"><div className="executive-section-head"><div><span className="executive-kicker">GROWTH ACTION PLAN</span><h2>Three focused next steps.</h2></div></div><div className="executive-plan-grid">{steps.map((s,index)=><article key={index}><span>{String(index+1).padStart(2,'0')}</span><h3>{s.title}</h3><p>{s.text}</p></article>)}</div></section>;
}

export function ExecutiveReport({ data, evidence, logoDataUrl, mapDataUrl, basemapStatus, basemapMessage, spotlights, captureBadge, dashboardUrl }: ExecutiveReportProps) {
  const m=data.metrics, headline=executiveHeadline(data), difference=m.comparison.coverageDifferencePp;
  const longTitle=data.scan.business.length>65 || data.scan.query.length>90;
  const headlineSize=data.scan.business.length>120 ? 14 : data.scan.business.length>80 ? 17 : data.scan.business.length>45 ? 21 : undefined;
  return <main className="executive-report" aria-label="Two-page executive visibility report">
    <nav className="executive-toolbar" aria-label="Report tools"><a href={safeLink(dashboardUrl)}>← Interactive dashboard</a><span>Executive report · 2 pages</span><button type="button" data-executive-print>Save / print PDF</button></nav>
    <div className="executive-pages">
      <article className={`executive-page executive-page-one${longTitle ? ' executive-long-title' : ''}`}>
        <Header logo={logoDataUrl} page={1}/>
        <section className="executive-title"><div><h1 style={headlineSize ? {fontSize:`${headlineSize}pt`} : undefined}>{data.scan.business}</h1><p className="executive-query">“{data.scan.query}”</p></div><div className="executive-context"><strong>{data.scan.market}</strong><span>Scan created {data.scan.dateLabel}</span><span className="executive-capture-badge">{captureBadge??'Chrome Search · mobile capture'}</span></div></section>
        <section className={`executive-banner${!m.comparison.denominator ? ' executive-banner-incomplete' : ''}`} aria-label="Executive finding"><div className="executive-banner-number"><strong>{headline.value}</strong><span>{headline.label}</span></div><div><span className="executive-kicker">{headline.kicker}</span><h2>{headline.title}</h2><p>{headline.detail}</p></div></section>
        <Metrics data={data}/>
        <div className="executive-measurement-status">{data.scan.aiTrackingEnabled === false && <span className="executive-ai-disabled"><strong>AI tracking was disabled.</strong> Local observations are available; AI coverage is unmeasured.</span>}<span>{m.completed} / {data.pins.length} recorded locations completed{m.unavailable.count ? ` · ${m.unavailable.count} excluded from the surface comparison` : ''}</span>{difference !== null && <span>AI citation − local top three: <strong>{difference > 0 ? '+' : ''}{Number(difference.toFixed(1))} pp</strong> on {m.comparison.denominator} comparable locations</span>}</div>
        <GeographicMatrix data={data} evidence={evidence} mapDataUrl={mapDataUrl} basemapStatus={basemapStatus} basemapMessage={basemapMessage}/>
        <Footer page={1}/>
      </article>
      <article className="executive-page executive-page-two">
        <Header logo={logoDataUrl} page={2}/>
        <SurfaceBreakdown data={data}/>
        <RankDistribution data={data}/>
        <section className="executive-proof" aria-labelledby="executive-proof-title"><div className="executive-section-head"><div><span className="executive-kicker">MOBILE RECEIPT PROOF</span><h2 id="executive-proof-title">The result behind the numbers.</h2></div><span className="executive-proof-source">Captured search evidence</span></div>{spotlights.length ? <div className="executive-proof-grid">{spotlights.slice(0,2).map(item=><Spotlight key={item.locationId} item={item}/>)}</div> : <div className="executive-proof-empty"><strong>No source receipt is available to spotlight.</strong><p>The scan metrics use the saved observations shown above. No target excerpt, local list or recording is attached to a completed location for this brief.</p><a href={safeLink(dashboardUrl)}>Review available scan evidence <Arrow /></a></div>}<p className="executive-proof-note">AI card order is shown only when verified in the saved business-card evidence. It is separate from local rank.</p></section>
        <GrowthPlan data={data}/>
        <section className="executive-method"><strong>Measurement note</strong><p>{data.pins.length} recorded locations{data.scan.plannedPins !== data.pins.length ? ` of ${data.scan.plannedPins} planned` : ''}; {m.completed} completed, {m.failed} failed. KPI denominators: local {m.localTop3.denominator}, AI presence {m.aiOverviewPresence.denominator}, AI citation {m.businessAiCoverage.denominator}. The surface comparison excludes {m.unavailable.count} locations without both outcomes. Average rank uses {m.averageObservedRank.denominator} numeric ranks; {m.averageObservedRank.unranked} unranked and {data.pins.length-m.localTop3.denominator} unavailable local observations are excluded. Calls and bookings are not measured.</p></section>
        <Footer page={2}/>
      </article>
    </div>
  </main>;
}
