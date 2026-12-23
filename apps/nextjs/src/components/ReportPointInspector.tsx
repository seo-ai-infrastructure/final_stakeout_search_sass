'use client';

import { useId, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, MapPin, Play, RotateCcw, Search, Smartphone } from 'lucide-react';
import { aiFlagLines, pinAi } from '@stakeout/core/aiFlags';
import { isLocalPackSurface, noLocalResults, oneBoxOf } from '@stakeout/core/localRank';
import { reportOneBox, reportPackReading, reportPackStyle } from '@/lib/reportMapStyle';
import { OneBoxBadge } from './OneBoxBeacon';
import { aiPosition } from '@/lib/marketInsights';
import { tidyAiText } from '@/lib/aiText';
import { usePinEvidence } from './EvidencePanel';
import type { GridPinData, GridScanData } from './GeoGridDashboard';
import styles from './ReportPointInspector.module.css';
import { ForecastPanel } from './ForecastPanel';

export type ReportPointInspectorProps = {
  scan: GridScanData;
  pin: GridPinData | null;
  onSelect: (id: string) => void;
  onOpenEvidence: () => void;
  shared?: boolean;
  shareToken?: string;
  localComparison?: { name: string; rank: number | null };
  /** Admins: puts this one point back in line, at no charge. A finished point keeps its result until the new one is in. */
  onSearchAgain?: (id: string) => void;
  searchingAgain?: boolean;
};

function localObservation(pin: GridPinData, targetType: string, targetBusiness: string, comparison?: ReportPointInspectorProps['localComparison']) {
  const meta = pin.proxyMeta;
  const label = meta?.rankFrom === 'map_pack' ? 'Map pack rank'
    : targetType === 'mobile_maps' || targetType === 'mobile_apple' ? 'Maps rank'
    : meta?.finderShown === true ? 'Local Finder rank' : 'Local rank';
  if (pin.status !== 'COMPLETED') return { label, value: '—', note: 'Not available' };
  if (isLocalPackSurface(targetType)) {
    const reading = reportPackReading(pin, comparison?.rank, targetBusiness);
    const visual = reportPackStyle(pin.status, reading);
    return {
      label: comparison ? `Pack rank · ${comparison.name}` : label,
      value: reading.kind === 'ranked' ? `#${reading.rank}` : visual.text,
      note: reading.kind === 'ranked' ? 'Observed position'
        : reading.kind === 'own_onebox' || reading.kind === 'other_onebox'
          ? (comparison ? (reading.kind === 'own_onebox' ? 'Held the panel' : 'Did not hold the panel') : 'Single listing')
          : visual.detail,
    };
  }
  if (meta?.noLocal || noLocalResults(meta)) return { label, value: 'N/A', note: 'No local results shown' };
  const oneBox = oneBoxOf(meta, pin.rankFound);
  if (oneBox) return { label: 'Single business', value: oneBox === 'won' ? '#1' : 'Other', note: 'Single-business result' };
  const rank = pin.rankFound;
  return typeof rank === 'number' && Number.isInteger(rank) && rank > 0
    ? { label, value: `#${rank}`, note: 'Observed position' }
    : { label, value: 'Not found', note: 'In captured local results' };
}

function surfaceLabel(targetType: string) {
  return ({ mobile_chrome: 'Google Search · Mobile', mobile_google: 'Google app · Mobile', mobile_maps: 'Google Maps · Mobile', mobile_apple: 'Apple Maps · Mobile', desktop_aimode: 'Google AI Mode · Desktop' } as Record<string, string>)[targetType] ?? 'Search device';
}

function networkLabel(network?: string) {
  return ({ mobile: 'Mobile network', residential: 'Residential network', mix: 'Mixed network scan' } as Record<string, string>)[network ?? ''] ?? 'Network not recorded';
}

function sourceLink(source: string): { label: string; href: string | null } {
  try {
    const raw = source.trim();
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(url.protocol) || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || url.username || url.password) return { label: source, href: null };
    return { label: url.hostname.replace(/^www\./, '') + (url.pathname === '/' ? '' : url.pathname), href: url.href };
  } catch {
    return { label: source, href: null };
  }
}

/** A persistent view of one captured point. Local rank, AI appearance and AI placement are independent observations. */
export function ReportPointInspector({ scan, pin, onSelect, onOpenEvidence, shareToken, localComparison, onSearchAgain, searchingAgain }: ReportPointInspectorProps) {
  const headingId = useId();
  const tabsId = useId();
  const [tab, setTab] = useState<'answer' | 'sources'>('answer');
  const [loadedVideo, setLoadedVideo] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [detailPin, setDetailPin] = useState<string | null>(null);
  const points = useMemo(() => [...scan.pins].sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx), [scan.pins]);
  const index = pin ? points.findIndex((point) => point.id === pin.id) : -1;
  const complete = pin?.status === 'COMPLETED';
  // Never turn a target-presence flag or a saved AI position into proof that an overview triggered.
  const triggered = complete && pin.hasAiOverview === true;
  const ai = triggered && pin ? pinAi(pin) : null;
  const canLoad = triggered && Boolean(pin?.hasBundle ?? pin?.dumpsTarUrl);
  const evidence = usePinEvidence(pin?.id, canLoad && (tab === 'sources' || detailPin === pin?.id), shareToken, pin);
  const local = pin ? localObservation(pin, scan.targetType, scan.targetBusiness, localComparison) : null;
  const panel = pin && reportOneBox(pin, scan.targetType, scan.targetBusiness);
  const legacyPlace = triggered && ai?.state === 'legacy' && pin?.insights?.v === 1 ? aiPosition(pin.insights.ai.named, scan.targetBusiness) : null;
  const recordedPosition = ai?.state === 'parsed' ? (ai.featured?.kind === 'card' ? ai.featured.card_position : null)
    : ai?.state === 'legacy' ? legacyPlace?.pos ?? pin?.proxyMeta?.aiPosition ?? null : null;
  const validPosition = typeof recordedPosition === 'number' && Number.isInteger(recordedPosition) && recordedPosition > 0;
  const aiValue = !triggered ? '—' : validPosition ? `#${recordedPosition}` : ai?.state === 'unparsed' || ai?.state === 'none' ? 'Unknown'
    : ai?.featured?.kind === 'inline' ? 'Inline' : ai?.visible ? 'Found' : 'Not found';
  const aiNote = !complete ? 'Not available' : !triggered ? 'No position recorded'
    : validPosition ? 'In the captured AI list' : ai?.state === 'unparsed' || ai?.state === 'none' ? 'Answer not read'
    : ai?.featured?.kind === 'inline' ? 'In answer prose' : ai?.visible ? 'No numbered placement' : 'In the captured answer';
  const trackedAi = scan.trackAiOverviews || triggered;
  const captured = triggered ? evidence.ev : null;
  const answerText = triggered ? (captured?.aiCopy?.intro.join(' ') || captured?.aiLayout?.answer.map((part) => part.text).join(' ')
    || captured?.aiOverview?.paragraphs.join(' ') || (pin?.aiOverviewText ? tidyAiText(pin.aiOverviewText).map((block) => block.text).join(' ') : '')) : '';
  const excerpt = answerText.length > 360 ? answerText.slice(0, 360).replace(/\s+\S*$/, '') + '…' : answerText;
  const sources = triggered ? [...new Set([...(captured?.aiCopy?.citations.map((source) => source.url) ?? []), ...(pin?.aiCitations ?? [])].map((source) => source.trim()).filter(Boolean))] : [];
  const flags = ai?.state === 'parsed' ? aiFlagLines(ai) : [];
  const step = (delta: number) => {
    if (!points.length) return;
    const next = index < 0 ? 0 : (index + delta + points.length) % points.length;
    onSelect(points[next].id);
  };

  return (
    <aside className={styles.inspector} aria-labelledby={headingId}>
      <header className={styles.header}>
        <h2 id={headingId}>Point receipt</h2>
        <div className={styles.navigation}>
          <button type="button" onClick={() => step(-1)} disabled={points.length < 2} aria-label="Previous map point"><ChevronLeft aria-hidden size={15} /><span>Prev</span></button>
          <button type="button" onClick={() => step(1)} disabled={points.length < 2} aria-label="Next map point"><span>Next</span><ChevronRight aria-hidden size={15} /></button>
        </div>
      </header>

      {!pin ? (
        <div className={styles.empty}>
          <MapPin size={28} aria-hidden />
          <h3>Select a map point</h3>
          <p>See the local result, AI answer and original recording captured at that location.</p>
          {points.length > 0 && <button type="button" className={styles.receiptButton} onClick={() => onSelect((points.find((point) => point.status === 'COMPLETED') ?? points[0]).id)}>Inspect a point<ArrowUpRight size={17} aria-hidden /></button>}
        </div>
      ) : (
        <>
          <div className={styles.pointHeading}>
            <h3>R{pin.rowIdx + 1}<span aria-hidden> · </span><span className={styles.srOnly}>, </span>C{pin.colIdx + 1}</h3>
            <span className={styles.pointCount}>{index >= 0 ? `${index + 1} of ${points.length}` : 'Selected point'}</span>
          </div>
          <p className={styles.business}><span>Tracked business</span>{scan.targetBusiness}</p>
          {panel && (
            <div className={styles.oneBox} data-own={panel.own}>
              <OneBoxBadge own={panel.own} />
              <div>
                <span>{panel.own ? 'Your business won the OneBox' : 'Competitor won the OneBox'}</span>
                <strong>{panel.holder}</strong>
              </div>
            </div>
          )}
          {!complete && <p className={styles.status} role="status">{pin.status === 'FAILED' ? 'This point failed. Any available recording is preserved below; rankings are unavailable.' : 'This point is still being processed. Results will appear when its capture completes.'}</p>}

          <dl className={styles.metrics}>
            <div><dt>{local?.label}</dt><dd className={local?.value.startsWith('#') ? styles.localRank : undefined} data-compact={(local?.value.length ?? 0) > 5}><span>{local?.value}</span><small>{local?.note}</small></dd></div>
            <div><dt>AI position</dt><dd className={triggered && (validPosition || ai?.visible) ? styles.aiRank : undefined} data-compact={aiValue.length > 5}><span>{aiValue}</span><small>{aiNote}</small></dd></div>
            <div><dt>AIO triggered</dt><dd><span>{!complete || !trackedAi ? '—' : triggered ? 'Yes' : 'No'}</span><small>{!complete ? 'Not available' : !trackedAi ? 'Not tracked' : 'At this point'}</small></dd></div>
          </dl>

          {complete && (
            <ForecastPanel scanId={scan.id} rowIdx={pin.rowIdx} colIdx={pin.colIdx} />
          )}

          <div className={styles.recording}>
            {pin.videoUrl ? loadedVideo === pin.id ? (
              <>
                <video key={pin.id} src={pin.videoUrl} controls playsInline preload="none" aria-label={`Original screen recording for row ${pin.rowIdx + 1}, column ${pin.colIdx + 1}`} onError={() => setVideoError(pin.id)} />
                {videoError === pin.id && <p className={styles.videoError}>The recording could not load. <a href={pin.videoUrl} target="_blank" rel="noreferrer">Open the original video</a>.</p>}
              </>
            ) : (
              <button type="button" className={styles.videoPlaceholder} onClick={() => { setVideoError(null); setLoadedVideo(pin.id); }} aria-label={`Load original recording for row ${pin.rowIdx + 1}, column ${pin.colIdx + 1}`}>
                <span className={styles.playIcon}><Play size={23} fill="currentColor" aria-hidden /></span>
                <strong>Original recording</strong><span>Load video</span>
              </button>
            ) : (
              <div className={styles.videoPlaceholder}><Play size={25} aria-hidden /><strong>{complete || pin.status === 'FAILED' ? 'No recording available' : 'Recording pending'}</strong><span>{complete || pin.status === 'FAILED' ? 'No video was saved for this point.' : 'Waiting for this point’s capture.'}</span></div>
            )}
          </div>

          <dl className={styles.context}>
            <div><dt><MapPin size={15} aria-hidden /><span className={styles.srOnly}>Location</span></dt><dd>{[pin.city, pin.stateCode, pin.zip].filter(Boolean).join(', ') || 'Captured coordinates'}<small>{Number.isFinite(pin.lat) && Number.isFinite(pin.lng) ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : 'Coordinates unavailable'}</small></dd></div>
            <div><dt><Search size={15} aria-hidden /><span className={styles.srOnly}>Query</span></dt><dd>{scan.keyword}</dd></div>
            <div><dt><Smartphone size={15} aria-hidden /><span className={styles.srOnly}>Device and network</span></dt><dd>{surfaceLabel(scan.targetType)}<small>{networkLabel(scan.network)}{pin.proxyMeta?.isp ? ` · ${pin.proxyMeta.isp}` : ''}</small></dd></div>
          </dl>

          <div className={styles.detailTabs} role="tablist" aria-label="Point AI evidence">
            {(['answer', 'sources'] as const).map((value) => <button key={value} type="button" role="tab" id={`${tabsId}-${value}`} aria-selected={tab === value} aria-controls={`${tabsId}-panel`} tabIndex={tab === value ? 0 : -1} onClick={() => setTab(value)} onKeyDown={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') { event.preventDefault(); const next = event.key === 'Home' ? 'answer' : event.key === 'End' ? 'sources' : value === 'answer' ? 'sources' : 'answer'; setTab(next); document.getElementById(`${tabsId}-${next}`)?.focus(); } }}>{value === 'answer' ? 'AI answer' : 'Sources'}</button>)}
          </div>
          <div className={styles.detailPanel} id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`} tabIndex={0}>
            {!complete ? <p>AI evidence is unavailable until this point completes.</p> : !triggered ? <p>{trackedAi ? 'No AI Overview was recorded at this point.' : 'AI Overviews were not tracked for this scan.'}</p> : tab === 'answer' ? (
              <>
                {excerpt ? <><span className={styles.eyebrow}>Captured answer · excerpt</span><p className={styles.answer}>{excerpt}</p></> : <p>{evidence.loading ? 'Loading the captured answer…' : ai?.state === 'unparsed' || ai?.state === 'none' ? 'An AI Overview triggered, but its answer could not be read.' : 'An AI Overview triggered. No answer text is available in this summary.'}</p>}
                {canLoad && !excerpt && detailPin !== pin.id && <button className={styles.textButton} type="button" onClick={() => setDetailPin(pin.id)}>Load captured answer<ArrowUpRight size={14} aria-hidden /></button>}
                {flags.length > 0 && <dl className={styles.flags} aria-label="Independent AI evidence for the tracked business">{flags.map((flag) => <div key={flag.key}><dt title={flag.detail ?? undefined}>{flag.label}</dt><dd data-positive={flag.on}>{flag.key === 'website' && ai?.websiteCited === 'unverified' ? 'Unverified' : flag.on ? 'Yes' : 'No'}</dd></div>)}</dl>}
                {ai?.state === 'legacy' && <p className={styles.legacyNote}>This earlier capture does not separate featured, named, listing and website evidence.</p>}
              </>
            ) : (
              <>
                {sources.length ? <ul className={styles.sources}>{sources.slice(0, 5).map((source) => { const link = sourceLink(source); return <li key={source}>{link.href ? <a href={link.href} target="_blank" rel="noreferrer nofollow">{link.label}<ArrowUpRight size={13} aria-hidden /></a> : <span>{link.label}</span>}</li>; })}</ul> : <p>{evidence.loading ? 'Loading recorded sources…' : 'No source links are available in this capture.'}</p>}
                {sources.length > 5 && <p className={styles.legacyNote}>{sources.length} recorded sources. Open the receipt to review all available evidence.</p>}
                <p className={styles.legacyNote}>Sources belong to this AI answer. A source link alone does not establish that your business was recommended.</p>
              </>
            )}
          </div>
          <button type="button" className={styles.receiptButton} onClick={onOpenEvidence}><ArrowUpRight size={18} aria-hidden />Open full receipt</button>
          {onSearchAgain && (complete || pin.status === 'FAILED') && (
            <div className={styles.searchAgain}>
              <button type="button" className={styles.textButton} disabled={searchingAgain} onClick={() => onSearchAgain(pin.id)}><RotateCcw size={14} aria-hidden />{searchingAgain ? 'Starting…' : 'Search this point again'}</button>
              <small>{complete ? 'No charge. If the new search fails, this result is kept.' : 'No charge.'}</small>
            </div>
          )}
        </>
      )}
    </aside>
  );
}
