'use client';

import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, FileArchive, FileText, MapPin, Play, Printer, Search, Share2 } from 'lucide-react';
import { appleStartUrl } from '@stakeout/core/appleMaps';
import { appleCapturedResults, appleCaptureObservation, appleRankObservation, appleReportCsv, appleReportSummary } from '@/lib/appleMapsReport';
import type { GridScanData } from './GeoGridDashboard';
import { AppleMapsRankMap, applePointArea, appleRankTone } from './AppleMapsRankMap';
import styles from './AppleMapsReport.module.css';
import atlas from './AppleReportLayout.module.css';

type Props = {
  scan: GridScanData;
  shared?: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
  onShare?: () => void;
  shareUrl?: string;
  onRevokeShare?: () => void;
  error?: string;
  statusActions?: ReactNode;
};

function scanDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone: 'America/New_York' }).format(date) : 'Date unavailable';
}

function displayStatus(value: string) {
  return value.replaceAll('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
}

export function AppleMapsReport({ scan, shared = false, selected, onSelect, onShare, shareUrl, onRevokeShare, error, statusActions }: Props) {
  const summary = useMemo(() => appleReportSummary(scan.pins, scan.keyword), [scan.pins, scan.keyword]);
  const points = useMemo(() => [...scan.pins].sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx), [scan.pins]);
  const point = points.find((pin) => pin.id === selected) ?? null;
  const pointIndex = point ? points.findIndex((pin) => pin.id === point.id) : -1;
  const session = point?.appleSearchArea === 'unverified' ? appleCaptureObservation(point, scan.keyword) : null;
  const currentSearchUrl = point && !session && Number.isFinite(point.lat) && Number.isFinite(point.lng)
    && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180 && scan.keyword.trim()
    ? appleStartUrl(point.lat, point.lng, scan.keyword, {}) : null;
  const observation = point ? appleRankObservation(point, scan.keyword) : null;
  const savedResults = point ? appleCapturedResults(point, scan.keyword) : [];
  const [loadedVideoId, setLoadedVideoId] = useState<string | null>(null);
  const [videoErrorId, setVideoErrorId] = useState<string | null>(null);
  const [copyState, setCopyState] = useState('');
  const [expandedList, setExpandedList] = useState<string | null>(null);
  const gridLabel = points.length > 1 && scan.gridSize * scan.gridSize === points.length
    ? scan.gridSize + ' × ' + scan.gridSize + ' grid'
    : points.length + (points.length === 1 ? ' search point' : ' search points');
  const receipt = useRef<HTMLElement>(null);
  const shareInput = useRef<HTMLInputElement>(null);
  const brand = shared && scan.brand ? scan.brand : null;
  const brandAccent = brand?.accent && /^#[\da-f]{6}$/i.test(brand.accent) ? brand.accent : null;
  const accent = brandAccent || '#007AFF';
  // The darker blue keeps white button labels readable; branded reports retain their agency color.
  const style = { '--apple-accent': accent, '--apple-button-accent': brandAccent || '#006EDB' } as CSSProperties;
  const completedUnknown = Math.max(0, summary.completed - summary.observed);
  const scope = [summary.completed + ' of ' + scan.pins.length + (scan.pins.length === 1 ? ' search completed' : ' searches completed'), summary.failed ? summary.failed + ' failed' : '', summary.pending ? summary.pending + ' pending' : ''].filter(Boolean).join(' · ');

  function downloadCsv() {
    const url = URL.createObjectURL(new Blob(['\uFEFF', appleReportCsv(scan)], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `apple-maps-${scan.targetBusiness.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report'}-${scan.id.slice(-8)}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyShare() {
    if (!shareUrl) return;
    try { await navigator.clipboard.writeText(shareUrl); setCopyState('Link copied'); }
    catch { shareInput.current?.focus(); shareInput.current?.select(); setCopyState('Select and copy the link above.'); }
  }

  function inspect(id: string) {
    onSelect(id);
    window.requestAnimationFrame(() => {
      receipt.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
      receipt.current?.focus({ preventScroll: true });
    });
  }

  return <article className={styles.root+' '+atlas.report} style={style} aria-label="Apple Maps visibility report"><div className={atlas.shell}>
    {!shared && scan.viewingFor && <div className={styles.qualityNote}>Quality control · Viewing the report for {scan.viewingFor}. <a href="/admin/scans">All scans</a></div>}
    <header className={styles.header+' '+atlas.header}>
      <div className={styles.heading}>
        <div className={styles.eyebrow+' '+atlas.eyebrow}><span className={styles.appIcon+' '+atlas.appIcon} aria-hidden="true"><MapPin size={23} /></span><div><span className={styles.productName+' '+atlas.productName}>Apple Maps</span><span className={styles.publisher+' '+atlas.publisher}>{brand?.name || 'Stakeout Search'} · Visibility report</span></div></div>
        <h1>{scan.targetBusiness}</h1>
        <div className={styles.query+' '+atlas.query}><div className={styles.searchPill+' '+atlas.searchPill}><Search size={19} aria-hidden="true" /><span className={styles.srOnly}>Search keyword: </span><strong>{scan.keyword}</strong></div><div className={styles.queryMeta}><span>{gridLabel}</span>{points.length>1&&Number.isFinite(scan.spacingKm)&&<span>{(scan.spacingKm / 1.609344).toFixed(1)} mi between points</span>}</div></div>
      </div>
      <div className={styles.headerAside}>
        {brand?.logo && <img src={brand.logo} alt={brand.name} className={styles.brandLogo} />}
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={downloadCsv}><ArrowDownToLine size={15} aria-hidden="true" /> CSV</button>
          <button type="button" className={styles.button} onClick={() => window.print()}><Printer size={15} aria-hidden="true" /> Print / PDF</button>
          {!shared && onShare && <button type="button" className={styles.primaryButton} onClick={onShare}><Share2 size={15} aria-hidden="true" /> Share report</button>}
        </div>
      </div>
    </header>

    <div className={styles.snapshot}><time dateTime={scan.createdAt}>{scanDate(scan.createdAt)}</time><span className={styles.scanStatus}>{displayStatus(scan.status)}</span><span>{scope}</span></div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!shared && shareUrl && <div className={styles.sharePanel}>
      <label htmlFor={'apple-share-' + scan.id}>Client report link</label>
      <div className={styles.shareControls}><input ref={shareInput} id={'apple-share-' + scan.id} value={shareUrl} readOnly onFocus={(event) => event.target.select()} /><button type="button" className={styles.button} onClick={copyShare}>{copyState === 'Link copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{copyState === 'Link copied' ? 'Copied' : 'Copy link'}</button>{onRevokeShare && <button type="button" className={styles.textButton} onClick={onRevokeShare}>Revoke link</button>}</div>
      {copyState && <span className={styles.copyStatus} role="status">{copyState}</span>}
    </div>}
    {statusActions && <div className={styles.statusActions}>{statusActions}</div>}

    <div className={styles.workspace+' '+atlas.workspace}>
      <section className={styles.mapSection+' '+atlas.mapSection} aria-labelledby={'apple-map-heading-' + scan.id}>
        <div className={styles.sectionHeading}><div><h2 id={'apple-map-heading-' + scan.id}>Visibility by location</h2></div><p>{scan.pins.length} search {scan.pins.length === 1 ? 'point' : 'points'}</p></div>
        <AppleMapsRankMap scan={scan} selected={selected} onSelect={inspect} />
      </section>

      <aside ref={receipt} tabIndex={-1} className={styles.receipt+' '+atlas.placeSheet} aria-label="Selected point evidence">
        <div className={styles.receiptHeading}><span>Point receipt{pointIndex>=0&&<> · {pointIndex+1} of {points.length}</>}</span><div className={styles.pointNavigation}><button type="button" aria-label="Previous search point" disabled={pointIndex <= 0} onClick={() => onSelect(points[pointIndex - 1].id)}><ChevronLeft size={17} aria-hidden="true" /></button><button type="button" aria-label="Next search point" disabled={pointIndex < 0 || pointIndex >= points.length - 1} onClick={() => onSelect(points[pointIndex + 1].id)}><ChevronRight size={17} aria-hidden="true" /></button></div></div>
        {point && observation ? <>
          <div className={styles.pointTitle}><div><p>Row {point.rowIdx + 1} · Column {point.colIdx + 1}</p><h2>{applePointArea(point)}</h2></div><span className={styles.rankBadge} data-tone={appleRankTone(point, scan.keyword)}>{observation.label}</span></div>
          <p className={styles.pointCoordinates}>{session && 'Configured phone GPS · '}{Number.isFinite(point.lat) && Number.isFinite(point.lng) ? point.lat.toFixed(5) + ', ' + point.lng.toFixed(5) : 'Coordinates unavailable'}</p>
          {currentSearchUrl && <a className={atlas.liveSearch} href={currentSearchUrl} target="_blank" rel="noopener noreferrer">Open current search in Apple Maps <ArrowUpRight size={14} aria-hidden="true"/></a>}
          <p className={styles.resultDescription}>{observation.detail}.</p>
          {session && <p className={styles.listNote}>The map shows the configured phone location. This search is excluded from geographic rankings.</p>}
          <dl className={styles.receiptFacts}><div><dt>Search status</dt><dd>{displayStatus(point.status)}</dd></div>{session && <div><dt>Phone session rank</dt><dd>{session.label}</dd></div>}<div><dt>Saved businesses</dt><dd>{observation.depth === null ? 'Unavailable' : observation.depth}</dd></div></dl>

          <section className={styles.resultSection} aria-label="Captured Apple Maps businesses">
            <div className={styles.listHeading}><h3>Captured results</h3>{savedResults.length > 0 && <span>{savedResults.length} {savedResults.length === 1 ? 'business' : 'businesses'}</span>}</div>
            <p className={styles.listNote}>Businesses in the order they appeared on the phone.</p>
            {savedResults.length ? <ol className={styles.resultsList} id={'apple-places-'+point.id}>{savedResults.map((result) => <li key={result.position} data-truncated={result.position>5&&expandedList!==point.id} className={result.isTarget ? styles.targetResult : undefined}><span className={styles.resultPosition}>{result.position}</span><span>{result.name}{result.isTarget && <small>Tracked business</small>}</span></li>)}</ol> : <p className={styles.emptyCopy}>{(session ?? observation).noResults ? 'Apple Maps returned no results for this search.' : 'A saved business list is unavailable for this point.'}{observation.state === 'ranked' && !savedResults.length ? ' The recorded rank is shown above.' : ''}</p>}
            {savedResults.length>5&&<button type="button" className={atlas.morePlaces} aria-expanded={expandedList===point.id} aria-controls={'apple-places-'+point.id} onClick={()=>setExpandedList(expandedList===point.id?null:point.id)}>{expandedList===point.id?'Show first 5 places':'Show all '+savedResults.length+' places'}<ChevronDown size={14} aria-hidden="true"/></button>}
          </section>

          <section className={styles.recordingSection} aria-label="Original point recording">
            <h3>Original recording</h3>
            {point.videoUrl ? <>
              {loadedVideoId === point.id ? <div className={styles.videoWrap}>{videoErrorId === point.id ? <p className={styles.emptyCopy}>The recording could not load in this player. <a href={point.videoUrl} target="_blank" rel="noopener noreferrer">Open the original recording</a>.</p> : <video key={point.id} src={point.videoUrl} controls playsInline preload="none" onError={() => setVideoErrorId(point.id)} aria-label={`Apple Maps search recording at row ${point.rowIdx + 1}, column ${point.colIdx + 1}`}>Your browser does not support this recording.</video>}</div> : <button type="button" className={styles.loadRecording} onClick={() => { setLoadedVideoId(point.id); setVideoErrorId(null); }}><span><Play size={20} aria-hidden="true" /></span><strong>Load recording</strong><small>Watch the search on the phone</small></button>}
              <p className={styles.printRecording}>An original recording is available in the interactive report.</p>
            </> : <p className={styles.emptyCopy}>No recording is available for this point.</p>}
            {!shared&&point.metaJsonUrl&&<a className={atlas.captureLink} href={point.metaJsonUrl} target="_blank" rel="noopener noreferrer"><FileText size={15} aria-hidden="true"/>Open point receipt</a>}
            {!shared&&point.dumpsTarUrl&&<a className={atlas.captureLink} href={point.dumpsTarUrl} target="_blank" rel="noopener noreferrer"><FileArchive size={15} aria-hidden="true"/>Download original UI captures</a>}
          </section>
          <a className={atlas.backToMap} href={'#apple-map-heading-'+scan.id}><MapPin size={14} aria-hidden="true"/> Back to map</a>
        </> : <div className={styles.selectPrompt}><MapPin size={25} aria-hidden="true" /><h2>Select a search point</h2><p>Review its captured ranking, business results and original recording.</p></div>}
      </aside>

      <div className={atlas.stats}><div className={styles.sectionHeading}><h2>Ranking summary</h2></div>
    <section className={styles.summary} aria-label="Apple Maps ranking summary">
      <div className={styles.metric+' '+atlas.metric}><h2>Top 3 coverage</h2><strong>{summary.top3Rate === null ? '—' : Math.round(summary.top3Rate) + '%'}</strong><p>{summary.top3} of {summary.observed} observed {summary.observed === 1 ? 'point' : 'points'}</p></div>
      <div className={styles.metric+' '+atlas.metric}><h2>Found points</h2><strong>{summary.observed ? <>{summary.found}<small> / {summary.observed}</small></> : '—'}</strong><p>{summary.observed ? 'Business appeared in captured results' : 'No confirmed grid rankings yet'}</p></div>
      <div className={styles.metric+' '+atlas.metric}><h2>Average rank</h2><strong>{summary.average === null ? '—' : '#' + summary.average.toFixed(1)}</strong><p>Across {summary.found} {summary.found === 1 ? 'point' : 'points'} where found</p></div>
      <div className={styles.metric+' '+atlas.metric}><h2>Best rank</h2><strong>{summary.best === null ? '—' : '#' + summary.best}</strong><p>Best observed Apple Maps position</p></div>
    </section>
    <p className={styles.method}>Top 3 coverage = points ranked #1–3 ÷ points with a confirmed result. {summary.unavailable ? `${summary.unavailable} ${summary.unavailable === 1 ? 'point without a confirmed result is' : 'points without a confirmed result are'} excluded${completedUnknown ? `, including ${completedUnknown} completed ${completedUnknown === 1 ? 'search' : 'searches'} with unavailable ranking data` : ''}. ` : ''}Only searches with an established search area contribute a grid rank.</p>

      </div>

      <section className={styles.pointsSection} aria-labelledby={'apple-points-heading-' + scan.id}>
        <div className={styles.sectionHeading}><div><h2 id={'apple-points-heading-' + scan.id}>Every search point</h2></div><p>{summary.observed} confirmed {summary.observed === 1 ? 'result' : 'results'}</p></div>
        <div className={styles.tableScroll} tabIndex={0} aria-label="Scrollable list of Apple Maps search points"><table className={styles.pointsTable}>
          <thead><tr><th scope="col">Point</th><th scope="col">Grid location</th><th scope="col">Grid rank</th><th scope="col">Saved results</th><th scope="col">Recording</th><th scope="col"><span className={styles.srOnly}>Review point</span></th></tr></thead>
          <tbody>{points.map((pin) => { const result = appleRankObservation(pin, scan.keyword); return <tr key={pin.id} data-selected={pin.id === selected}>
            <th scope="row">R{pin.rowIdx + 1} · C{pin.colIdx + 1}</th><td>{applePointArea(pin)}<small>{displayStatus(pin.status)}</small></td><td><span className={styles.tableRank} data-tone={appleRankTone(pin, scan.keyword)} title={result.detail}>{result.label}</span>{result.state === 'unavailable' && <small>{pin.appleSearchArea === 'unverified' ? 'Area unverified' : 'Unconfirmed'}</small>}</td><td>{result.depth === null ? '—' : result.depth === 0 ? 'No results' : result.depth}</td><td>{pin.videoUrl ? 'Available' : 'Unavailable'}</td><td><button type="button" className={styles.inspectButton} onClick={() => inspect(pin.id)} aria-label={`Inspect row ${pin.rowIdx + 1}, column ${pin.colIdx + 1}`}>Inspect</button></td>
          </tr>; })}</tbody>
        </table>{points.length === 0 && <p className={styles.emptyCopy}>No search points are available yet.</p>}</div>
        <p className={styles.tableNote}>NF means the business was not found in the captured Apple Maps results. A dash means no confirmed ranking is available. Pending and failed searches are never counted as not found.</p>
      </section>
    </div>
    <footer className={styles.footer}><span>{brand?.name || 'Stakeout Search'} · Apple Maps report</span><span>Recorded search results · {scanDate(scan.createdAt)}</span></footer>
  </div></article>;
}
