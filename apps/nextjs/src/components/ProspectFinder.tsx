'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DiscoveryCandidate, DiscoveryRange, DiscoveryResponse, DiscoverySource } from '@/lib/prospectDiscoveryCore';
import { PROSPECT_STAGES, prospectDate } from './ProspectDetailDrawer';
import base from './Prospects.module.css';
import styles from './ProspectFinder.module.css';

const CoverageMap = dynamic(() => import('./ProspectCoverageMap'), { ssr: false, loading: () => <p className={styles.mapLoading}>Loading the map…</p> });
const plural = (count: number, word: string) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
function todayInNewYork() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (name: string) => parts.find((entry) => entry.type === name)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
type Filters = { range: DiscoveryRange; start: string; end: string; keyword: string; area: string; page: number; scan: string };
const defaultFilters = (): Filters => { const end = todayInNewYork(); return { range: '30', start: new Date(Date.parse(`${end}T12:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10), end, keyword: '', area: '', page: 1, scan: '' }; };

function Sources({ candidate, expanded = false, onOpen }: { candidate: DiscoveryCandidate; expanded?: boolean; onOpen: (candidate: DiscoveryCandidate, source?: DiscoverySource) => void }) {
  return <details className={styles.sources} open={expanded || undefined}>
    <summary><span>Sources</span><span>Seen in {plural(candidate.sourceCount, 'scan')}</span><b aria-hidden="true">+</b></summary>
    <ol>{candidate.sources.map((source) => <li key={`${source.scanId}:${source.key}`}>
      <p className={styles.sourceDate}>Completed {prospectDate(source.completedAt)} · ET</p><strong>“{source.keyword}”</strong>
      <p>{source.areaName} searched · {plural(source.points, 'completed point')}</p>
      <div className={styles.sourceSignals}><span>LSA · {plural(source.lsaPoints, 'point')}</span><span>Google Ads · {plural(source.adPoints, 'point')}</span></div>
      <p>{source.averagePosition === null ? 'Not seen in local results in this area.' : `Average local position in this area: ${source.averagePosition.toFixed(1)}.`}</p>
      <div className={styles.sourceActions}><a href={`/scans/${encodeURIComponent(source.scanId)}`} target="_blank" rel="noopener noreferrer">Open source scan</a>{source.prospectId && <button type="button" onClick={() => onOpen(candidate, source)}>Open saved brief</button>}</div>
    </li>)}</ol>
    <p className={styles.sourceHelp}>Each source keeps its own query and date. Repeated searches add observations, not verified unique businesses or locations. Saved briefs and their activity remain attached to their original source scan.</p>
  </details>;
}

function EvidencePreview({ candidate, onClose, onOpen }: { candidate: DiscoveryCandidate; onClose: () => void; onOpen: (candidate: DiscoveryCandidate, source?: DiscoverySource) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    element?.showModal(); document.body.style.overflow = 'hidden';
    return () => { element?.close(); document.body.style.overflow = overflow; if (origin?.isConnected) origin.focus({ preventScroll: true }); };
  }, []);
  const open = (entry: DiscoveryCandidate, source?: DiscoverySource) => { onClose(); onOpen(entry, source); };
  return <dialog ref={dialog} className={`${base.confirm} ${styles.evidenceDialog}`} aria-labelledby="prospect-evidence-title" onCancel={onClose}>
    <div className={styles.previewHeading}><p className={base.eyebrow}>Free scan evidence</p><button type="button" className={base.iconButton} onClick={onClose} aria-label="Close evidence preview">×</button></div>
    <h2 id="prospect-evidence-title">{candidate.name}</h2><p>Seen in searches run around {candidate.areaName}.</p>
    <dl className={styles.evidence}><div><dt>LSA observations</dt><dd>{plural(candidate.lsaPoints, 'search point')}</dd></div><div><dt>Google Ads observations</dt><dd>{plural(candidate.adPoints, 'search point')}</dd></div></dl>
    <Sources candidate={candidate} expanded onOpen={open} />
    <p className={base.help}>The prospect brief uses one full source scan. This evidence view does not create a brief or use a credit.</p>
    <div className={base.actions}><button type="button" className={base.button} onClick={onClose}>Back to matches</button><button type="button" className={base.primaryButton} onClick={() => open(candidate)}>{candidate.primarySource.prospectId ? 'Review prospect' : 'Unlock brief'}</button></div>
  </dialog>;
}

export default function ProspectFinder({ active, initialScanId, stamp, balance, busy, onOpen, onBuy, onTag, onBalance }: {
  active: boolean; initialScanId: string; stamp: number; balance: number | null; busy: string;
  onOpen: (candidate: DiscoveryCandidate, source?: DiscoverySource) => void; onBuy: () => void;
  onTag: (body: Record<string, unknown>) => Promise<boolean>; onBalance: (balance: number | null) => void;
}) {
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [data, setData] = useState<DiscoveryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [coverageView, setCoverageView] = useState<'list' | 'map'>('list');
  const [preview, setPreview] = useState<DiscoveryCandidate | null>(null);
  const areaLabel = useRef('');
  const appliedLegacy = useRef('');
  const balanceChanged = useRef(onBalance);
  balanceChanged.current = onBalance;
  const today = todayInNewYork();
  const invalidDates = filters.range === 'custom' ? !filters.start || !filters.end ? 'Choose both a start and an end date.' : filters.start > filters.end ? 'The start date must be on or before the end date.' : filters.end > today ? 'The end date cannot be in the future.' : filters.start < '2000-01-01' ? 'Choose a start date in 2000 or later.' : '' : '';
  useEffect(() => {
    if (initialScanId && appliedLegacy.current !== initialScanId) { appliedLegacy.current = initialScanId; setFilters((previous) => ({ ...previous, range: 'all', area: '', keyword: '', page: 1, scan: initialScanId })); }
  }, [initialScanId]);
  useEffect(() => {
    if (!active || invalidDates) { setLoading(false); return; }
    const controller = new AbortController();
    const params = new URLSearchParams({ discovery: '1', range: filters.range, page: String(filters.page) });
    if (filters.range === 'custom') { params.set('start', filters.start); params.set('end', filters.end); }
    if (filters.keyword) params.set('keyword', filters.keyword);
    if (filters.area) params.set('area', filters.area);
    if (filters.scan) params.set('scan', filters.scan);
    setLoading(true); setError('');
    fetch(`/api/prospects?${params}`, { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Coverage could not be loaded. Try again.');
      if (controller.signal.aborted) return;
      const next = result as DiscoveryResponse;
      setData(next); balanceChanged.current(next.balance);
      const selected = next.areas.find((area) => area.id === next.selectedAreaId);
      if (selected) areaLabel.current = selected.name;
      if (!filters.area && next.selectedAreaId) setFilters((previous) => ({ ...previous, area: next.selectedAreaId!, page: next.pagination.page }));
    }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Coverage could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, filters, invalidDates, stamp, retry]);
  const update = useCallback((next: Partial<Filters>) => setFilters((previous) => ({ ...previous, ...next, page: next.page ?? 1 })), []);
  const selectArea = (id: string) => { const selected = data?.areas.find((area) => area.id === id); if (selected) areaLabel.current = selected.name; update({ area: id }); };
  const reset = () => { setFilters(defaultFilters()); areaLabel.current = ''; if (typeof window !== 'undefined') { const url = new URL(window.location.href); url.searchParams.delete('scan'); window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`); } };
  const selected = data?.areas.find((area) => area.id === (filters.area || data.selectedAreaId));
  const missingSelection = Boolean(filters.area && data && !selected);
  const rangeLabel = filters.range === 'all' ? 'All available dates' : filters.range === 'custom' ? `${filters.start} to ${filters.end}` : `Last ${filters.range} days`;
  const hasCoverage = Boolean(data?.areas.length);
  const unavailable = loading || Boolean(invalidDates) || Boolean(error);
  const keywordOptions = data?.keywords ?? [];
  const selectedKeywordMissing = filters.keyword && !keywordOptions.some((entry) => entry.value === filters.keyword);

  return <div className={styles.finder}>
    <header className={styles.intro}><div><p className={base.eyebrow}>Date. Area. Your next conversation.</p><h2>Find prospects by area.</h2><p>Choose when and where searches were run. Explore the businesses that appeared, with the evidence behind each match.</p></div><div className={styles.finderBalance}><span>Briefs available</span><strong>{balance === null ? 'Admin' : balance.toLocaleString('en-US')}</strong><button type="button" className={base.textButton} onClick={onBuy}>Add briefs</button></div></header>
    {filters.scan && <div className={styles.legacyScope}><p>Viewing one source scan{data?.sourceScans.find((scan) => scan.id === filters.scan)?.keyword ? ` · “${data.sourceScans.find((scan) => scan.id === filters.scan)!.keyword}”` : ''}. Dates and areas below apply to that scan.</p><button type="button" className={base.textButton} onClick={reset}>Explore all scans</button></div>}
    <section className={`${base.panel} ${styles.filterPanel}`} aria-labelledby="finder-scope-title">
      <div className={styles.sectionHeading}><h3 id="finder-scope-title"><span className={styles.step}>1</span>Set your search window</h3><button type="button" className={base.textButton} onClick={reset}>Reset filters</button></div>
      <div className={styles.controls}>
        <label>Date range<select className={base.field} value={filters.range} onChange={(event) => update({ range: event.target.value as DiscoveryRange })} aria-describedby="finder-date-help"><option value="30">Last 30 days</option><option value="7">Last 7 days</option><option value="all">All available</option><option value="custom">Custom dates</option></select></label>
        <label>Search topic <span>optional</span><select className={base.field} value={filters.keyword} onChange={(event) => update({ keyword: event.target.value })}><option value="">All searches</option>{selectedKeywordMissing && <option value={filters.keyword}>{filters.keyword}</option>}{keywordOptions.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}</select></label>
        <p id="finder-date-help">Completed search points in your selected dates · ET.<span>These dates are separate from when briefs were created.</span></p>
      </div>
      {filters.range === 'custom' && <div className={styles.customDates}><label>Start date<input type="date" className={base.field} value={filters.start} max={today} min="2000-01-01" onChange={(event) => update({ start: event.target.value })} aria-invalid={Boolean(invalidDates)} aria-describedby={invalidDates ? 'finder-date-error' : undefined} /></label><label>End date<input type="date" className={base.field} value={filters.end} max={today} min="2000-01-01" onChange={(event) => update({ end: event.target.value })} aria-invalid={Boolean(invalidDates)} aria-describedby={invalidDates ? 'finder-date-error' : undefined} /></label><p>Both dates are included.</p></div>}
      {invalidDates && <p id="finder-date-error" className={base.error} role="alert">{invalidDates}</p>}
    </section>
    {error && <div className={base.error} role="alert"><p>{error}</p><button type="button" className={base.button} onClick={() => setRetry((value) => value + 1)}>Try again</button></div>}
    <section className={`${base.panel} ${styles.coveragePanel}`} aria-labelledby="finder-coverage-title" aria-busy={loading}>
      <div className={styles.sectionHeading}><div><h3 id="finder-coverage-title"><span className={styles.step}>2</span>Areas searched</h3><p>Coverage is where searches were run, not business addresses.</p></div><div className={styles.viewToggle} role="group" aria-label="Coverage view"><button type="button" aria-pressed={coverageView === 'list'} onClick={() => setCoverageView('list')}>List</button><button type="button" aria-pressed={coverageView === 'map'} onClick={() => setCoverageView('map')}>Map</button></div></div>
      <div className={styles.coverageToolbar}><label>Area<select className={base.field} value={filters.area || data?.selectedAreaId || ''} onChange={(event) => selectArea(event.target.value)} disabled={!hasCoverage || unavailable}>{!filters.area && !data?.selectedAreaId && <option value="">Choose an area</option>}{missingSelection && <option value={filters.area} disabled>{areaLabel.current || 'Selected area'} · no coverage in this view</option>}{data?.areas.map((area) => <option key={area.id} value={area.id}>{area.name} · {plural(area.points, 'search point')}</option>)}</select></label>{data && !unavailable && <p className={styles.coverageTotals} aria-live="polite"><strong>{plural(data.totals.areas, 'area')} available</strong><span>{plural(data.totals.points, 'completed search point')} · {plural(data.totals.scans, 'scan')}</span></p>}</div>
      {loading && <p className={styles.loading} role="status">Reading stored scan coverage…</p>}
      {!invalidDates && !error && hasCoverage && (coverageView === 'list' ? <div className={styles.areaList} aria-label="Available searched areas">{data!.areas.map((area) => <button type="button" key={area.id} className={styles.areaOption} aria-pressed={selected?.id === area.id} onClick={() => selectArea(area.id)}><span>{area.name}<b aria-hidden="true">{selected?.id === area.id ? '✓' : '+'}</b></span><p><strong>{area.points.toLocaleString('en-US')}</strong> completed search points</p><small>{plural(area.scans, 'scan')} · {plural(area.keywords, 'search topic')}</small></button>)}</div> : <CoverageMap areas={data!.areas} selectedId={selected?.id ?? null} onSelect={selectArea} onUseList={() => setCoverageView('list')} />)}
      {!loading && !error && (!hasCoverage || invalidDates) && <div className={styles.empty}><h3>{invalidDates ? 'Choose a valid date range.' : 'No completed searches in this window.'}</h3><p>{invalidDates || 'Try a wider date range or another search topic. Managed-client scans are excluded unless you change their setting below.'}</p><button type="button" className={base.button} onClick={reset}>Reset filters</button></div>}
      {data && !invalidDates && !error && data.sourceScans.length > 0 && <details className={styles.scanSettings}><summary>Manage source scans{data.excludedClientScans > 0 ? ` · ${plural(data.excludedClientScans, 'client scan')} excluded` : ''}</summary><p>A scan marked as your client is excluded from finding new prospects. Your saved briefs remain in the dashboard.</p><ul>{data.sourceScans.map((scan) => <li key={scan.id}><div><strong>“{scan.keyword}”</strong><p>{scan.business}{scan.place ? ` · ${scan.place}` : ''}{scan.completedAt ? ` · ${prospectDate(scan.completedAt)}` : ''}</p><a href={`/scans/${encodeURIComponent(scan.id)}`} target="_blank" rel="noopener noreferrer">Open scan</a></div><label><input type="checkbox" checked={scan.client} disabled={Boolean(busy) || loading} onChange={(event) => { void onTag({ client: { scanId: scan.id, on: event.target.checked } }); }} />This is my client</label></li>)}</ul></details>}
    </section>

    <section className={styles.results} aria-labelledby="finder-results-title" aria-busy={loading}>
      <div className={styles.resultsHeading}><div><p className={base.eyebrow}>3 · Explore the matches</p><h3 id="finder-results-title">{selected?.name || areaLabel.current || 'Choose an area'}</h3><p>{rangeLabel} · {filters.keyword || 'all searches'}{selected && !unavailable ? ` · ${plural(selected.points, 'completed point')} · ${plural(selected.scans, 'scan')}` : ''}</p></div>{data && !unavailable && <div className={styles.candidateCount} aria-live="polite"><strong>{data.pagination.total.toLocaleString('en-US')}</strong><span>candidate matches</span></div>}</div>
      {!unavailable && Boolean(data?.candidates.length) && <div className={styles.candidateGrid}>{data!.candidates.map((candidate) => {
        const source = candidate.primarySource;
        return <article key={candidate.id} className={`${styles.candidate} ${source.prospectId ? styles.saved : ''}`}>
          <div className={styles.candidateTopline}><span>{source.prospectId ? PROSPECT_STAGES[candidate.status || 'unlocked'] || 'Saved brief' : candidate.list === 'spender' ? 'Advertising · limited local visibility' : 'Local visibility opportunity'}</span><button type="button" className={styles.chainTag} aria-pressed={candidate.chain} disabled={Boolean(busy)} title={candidate.chain ? 'Remove chain tag' : 'Tag this business as a chain'} onClick={() => { void onTag({ chain: { key: candidate.key, on: !candidate.chain } }); }}>{candidate.chain ? 'Chain' : 'Tag chain'}</button></div>
          <h4>{candidate.name}</h4><p>Seen in searches run around {candidate.areaName}</p>
          <dl className={styles.evidence}><div><dt>LSA observations</dt><dd>{plural(candidate.lsaPoints, 'search point')}</dd></div><div><dt>Google Ads observations</dt><dd>{plural(candidate.adPoints, 'search point')}</dd></div></dl>
          <Sources candidate={candidate} onOpen={onOpen} />
          <p className={styles.briefSource}>{source.prospectId ? 'Saved brief source' : 'Brief source'}: “{source.keyword}” · {prospectDate(source.completedAt)}. {plural(source.fullScanPoints, 'point')} in the full source scan.</p>
          <div className={base.actions}><button type="button" className={base.button} onClick={() => setPreview(candidate)}>Review evidence</button><button type="button" className={base.primaryButton} disabled={Boolean(busy)} onClick={() => onOpen(candidate)}>{busy === `unlock:${source.scanId}:${source.key}` ? 'Opening…' : source.prospectId ? 'Review prospect' : 'Unlock · 1 brief'}</button></div>
        </article>;
      })}</div>}
      {!unavailable && data && !data.candidates.length && <div className={`${base.panel} ${styles.empty}`}><h3>{missingSelection ? 'Your selected area has no coverage in this view.' : selected ? 'No candidate matches in this area.' : 'Choose an area to see matches.'}</h3><p>{missingSelection ? 'Your selection is unchanged. Choose an available area, widen the dates, or select another topic.' : selected ? 'Candidates must meet the source scan’s existing visibility or advertising criteria. Try another area or a wider date range.' : 'Available areas reflect your dates and search topic.'}</p><button type="button" className={base.button} onClick={reset}>Reset filters</button></div>}
      {data && !unavailable && data.pagination.pages > 1 && <div className={styles.pagination}><p>Showing {(data.pagination.page - 1) * data.pagination.pageSize + 1}–{Math.min(data.pagination.page * data.pagination.pageSize, data.pagination.total)} of {data.pagination.total.toLocaleString('en-US')} matches</p><div><button type="button" className={base.button} disabled={data.pagination.page <= 1} onClick={() => update({ page: data.pagination.page - 1 })}>Previous</button><span>Page {data.pagination.page} of {data.pagination.pages}</span><button type="button" className={base.button} disabled={data.pagination.page >= data.pagination.pages} onClick={() => update({ page: data.pagination.page + 1 })}>Next</button></div></div>}
    </section>
    <p className={styles.footnote}>Candidates are grouped by matching business names in a searched area; identity is not independently verified. Repeated scans add observations. Each brief uses its own source scan and keeps its own purchase and activity history.</p>
    {preview && <EvidencePreview candidate={preview} onClose={() => setPreview(null)} onOpen={onOpen} />}
  </div>;
}
