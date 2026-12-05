'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnalyticsWindow, OverviewProspect, ProspectOverview } from '@/lib/prospectAnalytics';
import type { PipelineFilter } from '@/lib/prospectCore';
import ProspectDashboardCharts from './ProspectDashboardCharts';
import { activityDate, countLabel, pluralLabel, rolePositionLabel, shortDate, windowLabel } from './prospectDashboardView';
import styles from './ProspectDashboard.module.css';

const STATUS: Record<string, string> = { unlocked: 'Unlocked', contacted: 'Contacted', replied: 'Replied', won: 'Won', skip: 'Skipped' };
const FILTERS: [PipelineFilter, string][] = [['all', 'All'], ['not_sent', 'Ready to contact'], ['hot', 'Engaged'], ['contacted', 'Contacted'], ['replied', 'Replied or won']];
type View = { window: AnalyticsWindow; filter: PipelineFilter; query: string; page: number };
type Loaded = { data: ProspectOverview; view: View; key: string };
type Props = { onOpen: (id: string, scanId: string) => void; onBuy: () => void; onFind?: () => void; /** Changes after a prospect is edited elsewhere. */ stamp: number };

function requestUrl(view: View): string {
  return `/api/prospects?${new URLSearchParams({ overview: '1', window: view.window, filter: view.filter, query: view.query, page: String(view.page), pageSize: '7' })}`;
}
function responseError(value: unknown, fallback: string): string {
  return value && typeof value === 'object' && 'error' in value && typeof value.error === 'string' ? value.error : fallback;
}
function isOverview(value: unknown): value is ProspectOverview {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<ProspectOverview>;
  return Boolean(data.scope && data.totals && data.pagination && data.filterCounts && data.creation && data.contactedEngagement && data.engaged && Array.isArray(data.prospects));
}

/** Complete server analytics stay independent from pipeline search and pagination. */
export default function ProspectDashboard({ onOpen, onBuy, onFind, stamp }: Props) {
  const [window, setWindow] = useState<AnalyticsWindow>('all');
  const [filter, setFilter] = useState<PipelineFilter>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [awaitingRefresh, setAwaitingRefresh] = useState(false);
  const [notice, setNotice] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const pipelineHeading = useRef<HTMLHeadingElement>(null);
  const savedFocus = useRef<string | null>(null);
  const view = useMemo<View>(() => ({ window, filter, query, page }), [window, filter, query, page]);
  const key = useMemo(() => requestUrl(view), [view]);

  useEffect(() => {
    if (search.trim() === query) return;
    const timer = globalThis.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 240);
    return () => globalThis.clearTimeout(timer);
  }, [search, query]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true); setError('');
    (async () => {
      try {
        const response = await fetch(key, { cache: 'no-store', signal: controller.signal });
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error(responseError(body, response.status === 401 ? 'Sign in again to load your pipeline.' : 'The dashboard could not be loaded.'));
        if (!isOverview(body)) throw new Error('Dashboard data is incomplete. Please retry.');
        if (!active) return;
        setLoaded({ data: body, view, key }); setAwaitingRefresh(false);
      } catch (caught) {
        if (active && !controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'The dashboard could not be loaded.');
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [key, view, refresh, stamp]);
  useEffect(() => {
    if (loading || !loaded || !savedFocus.current || awaitingRefresh) return;
    const id = savedFocus.current; savedFocus.current = null;
    const focused = document.activeElement;
    if (focused !== document.body && !(focused instanceof HTMLSelectElement && focused.dataset.stageId === id)) return;
    const controls = rootRef.current?.querySelectorAll<HTMLSelectElement>('[data-stage-id]');
    const target = controls ? [...controls].find((control) => control.dataset.stageId === id && control.getClientRects().length > 0) : null;
    (target ?? pipelineHeading.current)?.focus({ preventScroll: true });
  }, [loaded, loading, awaitingRefresh]);

  const moveToPipeline = (nextFilter: PipelineFilter) => {
    setSearch(''); setQuery(''); setFilter(nextFilter); setPage(1);
    pipelineHeading.current?.scrollIntoView({ block: 'start', behavior: globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    pipelineHeading.current?.focus({ preventScroll: true });
  };
  const changeStatus = async (prospect: OverviewProspect, status: string) => {
    if (status === prospect.status || saving) return;
    setSaving(prospect.id); setActionError(''); setNotice('');
    try {
      const response = await fetch(`/api/prospects/${encodeURIComponent(prospect.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
      if (!response.ok) throw new Error(responseError(await response.json().catch(() => null), 'The stage was not saved.'));
      savedFocus.current = prospect.id;
      setAwaitingRefresh(true); setLoading(true); setNotice('Stage saved. No outreach was sent.');
      setRefresh((value) => value + 1);
    } catch (caught) { setActionError(caught instanceof Error ? caught.message : 'The stage was not saved.'); }
    finally { setSaving(null); }
  };
  const retry = () => setRefresh((value) => value + 1);

  if (!loaded) return <div className={styles.root} ref={rootRef}>
    {error ? <div className={styles.errorState} role="alert"><h2>Your pipeline could not be loaded.</h2><p>{error}</p><button type="button" className={styles.secondaryButton} onClick={retry}>Retry dashboard</button></div> : <div className={styles.initialLoading} role="status"><p>Loading your prospect pipeline…</p><div className={styles.loadingMetrics} aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <span key={i} />)}</div><div className={styles.loadingCharts} aria-hidden="true"><span /><span /></div></div>}
  </div>;

  const data = loaded.data;
  const totals = data.totals;
  const stale = loaded.key !== key;
  const rowDisabled = loading || stale || awaitingRefresh || Boolean(saving);
  const openContacted = data.contactedEngagement.rows.find((row) => row.kind === 'open')?.prospects;
  const activeProspect = data.engaged.prospects[0];
  const percentage = totals.unlocked ? `${Math.round(totals.contacted / totals.unlocked * 100)}% of briefs` : 'no briefs in this cohort';
  const filterLabel = FILTERS.find(([value]) => value === loaded.view.filter)?.[1] ?? 'All';
  const first = data.pagination.total ? (data.pagination.page - 1) * data.pagination.pageSize + 1 : 0;
  const last = first ? first + data.prospects.length - 1 : 0;

  return <div className={styles.root} ref={rootRef}>
    {error ? <div className={styles.refreshError} role="alert"><div><strong>{awaitingRefresh ? 'Stage saved; the dashboard refresh failed.' : 'This view could not be refreshed.'}</strong><p>{error} Showing the last loaded {windowLabel(data.scope.window).toLowerCase()} data.</p></div><button type="button" className={styles.secondaryButton} onClick={retry}>Retry</button></div> : null}
    {actionError ? <p className={styles.actionError} role="alert">{actionError}</p> : null}
    {notice ? <p className={styles.saveNotice} role="status">{notice}</p> : null}
    <section aria-labelledby="prospect-snapshot-title" aria-busy={loading}>
      <div className={styles.sectionTop}><h2 id="prospect-snapshot-title">Pipeline snapshot</h2><div className={styles.cohortControl}><label htmlFor="prospect-cohort">Briefs created in</label><select id="prospect-cohort" value={window} onChange={(event) => { setWindow(event.target.value as AnalyticsWindow); setPage(1); }}><option value="all">All time</option><option value="30">Last 30 days</option><option value="7">Last 7 days</option></select></div></div>
      {loading || (stale && !error) ? <p className={styles.updating} role="status">Updating this view. {stale ? `Showing the last loaded ${windowLabel(data.scope.window).toLowerCase()} cohort until it is ready.` : 'Your last loaded values remain visible.'}</p> : null}
      <dl className={styles.metricStrip}>
        <Metric label="Briefs created" value={totals.unlocked} note="saved prospect briefs" />
        <Metric label="Contacted" value={totals.contacted} note={percentage} />
        <Metric label="Opened a brief" value={totals.opened} note={openContacted === undefined ? 'recorded brief opens' : `${countLabel(openContacted)} of ${countLabel(totals.contacted)} contacted`} />
        <Metric label="Replied" value={totals.replied} note="includes won prospects" />
        <Metric label="Won" value={totals.won} note="marked by your team" />
      </dl>
      <p className={styles.sectionFootnote}>Charts use the complete selected creation cohort. Engagement is lifetime activity; outreach stages are set manually.</p>
    </section>
    <ProspectDashboardCharts overview={data} onContacted={() => moveToPipeline('contacted')} />

    <section className={styles.focusGrid} aria-label="Follow-up overview">
      <div className={`${styles.panel} ${styles.engagementPanel}`}>
        <div className={styles.panelTop}><h2><span className={styles.observedDot} aria-hidden="true" />Recent engagement</h2><span className={styles.subtleCount}>{pluralLabel(data.engaged.total, 'prospect')}</span></div>
        {activeProspect ? <EngagementCard prospect={activeProspect} onOpen={onOpen} /> : <div className={styles.emptyEngagement}><h3>No unreplied brief activity in this cohort.</h3><p>Prospects leave this queue when marked replied, won, or skipped. Their recorded activity stays in the pipeline.</p><button type="button" className={styles.secondaryButton} onClick={() => moveToPipeline('not_sent')}>View contact queue</button></div>}
        {data.engaged.total > 1 ? <button type="button" className={styles.textButton} onClick={() => moveToPipeline('hot')}>View all {countLabel(data.engaged.total)} engaged prospects</button> : null}
      </div>
      <div className={`${styles.panel} ${styles.readyPanel}`}>
        <div className={styles.readyHeading}><h2>Ready to contact</h2><strong>{countLabel(data.filterCounts.not_sent)}</strong></div>
        <p>Briefs unlocked.<br />Not marked contacted yet.</p>
        <button type="button" className={styles.secondaryButton} onClick={() => moveToPipeline('not_sent')}>View contact queue</button>
        <div className={styles.creditLine}><span><strong>{countLabel(data.held)}</strong> briefs available</span><button type="button" className={styles.textButton} onClick={onBuy}>Add briefs</button></div>
      </div>
    </section>

    <section className={`${styles.panel} ${styles.pipelinePanel}`} aria-labelledby="prospect-pipeline-title" aria-busy={loading}>
      <div className={styles.pipelineHeading}><div><h2 id="prospect-pipeline-title" tabIndex={-1} ref={pipelineHeading}>Your pipeline</h2><p>{pluralLabel(totals.unlocked, 'prospect')} in the {windowLabel(data.scope.window).toLowerCase()} creation cohort</p></div><div className={styles.searchField}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><label className={styles.srOnly} htmlFor="prospect-pipeline-search">Search business, keyword, or search area</label><input id="prospect-pipeline-search" type="search" placeholder="Search business, keyword, or area…" value={search} onChange={(event) => setSearch(event.target.value)} autoComplete="off" /></div></div>
      <div className={styles.pipelineFilters} role="group" aria-label="Filter prospects">{FILTERS.map(([value, label]) => <button type="button" key={value} className={`${styles.filterChip} ${filter === value ? styles.activeFilter : ''}`} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}>{label}<span>{countLabel(data.filterCounts[value])}</span></button>)}</div>
      {loading || stale || search.trim() !== query ? <p className={styles.pipelineContext} role="status">{search.trim() !== query ? 'Updating search. ' : ''}Loaded view: {filterLabel}{loaded.view.query ? ` · “${loaded.view.query}”` : ''} · {windowLabel(data.scope.window)}.</p> : null}
      {data.prospects.length ? <>
        <div className={styles.tableWrapper}><table className={styles.pipelineTable}><thead><tr><th scope="col">Business</th><th scope="col">Observed signals</th><th scope="col">Stage</th><th scope="col">Last brief activity</th><th scope="col"><span className={styles.srOnly}>Review prospect</span></th></tr></thead><tbody>{data.prospects.map((prospect) => <tr key={prospect.id}>
          <td><button type="button" className={styles.leadName} onClick={() => onOpen(prospect.id, prospect.scanId)}>{prospect.name}</button><p className={styles.rowMeta}>{prospect.place || 'Search area not recorded'} · “{prospect.keyword || 'Query not recorded'}”</p></td>
          <td><ObservedSignals prospect={prospect} /><p className={`${styles.rowActivity} ${prospect.opens || prospect.plays ? styles.observedActivity : ''}`}><ActivityLabel prospect={prospect} /></p></td>
          <td><StageSelect prospect={prospect} disabled={rowDisabled} saving={saving === prospect.id} onChange={changeStatus} /></td>
          <td><LastActivity prospect={prospect} /></td>
          <td><button type="button" className={styles.rowReview} onClick={() => onOpen(prospect.id, prospect.scanId)} aria-label={`Review ${prospect.name}`}>Review</button></td>
        </tr>)}</tbody></table></div>
        <div className={styles.mobileProspects}>{data.prospects.map((prospect) => <article key={prospect.id} className={styles.mobileProspect}><div className={styles.mobileTop}><div><button type="button" className={styles.leadName} onClick={() => onOpen(prospect.id, prospect.scanId)}>{prospect.name}</button><p className={styles.rowMeta}>{prospect.place || 'Search area not recorded'} · “{prospect.keyword || 'Query not recorded'}”</p></div><StageSelect prospect={prospect} disabled={rowDisabled} saving={saving === prospect.id} onChange={changeStatus} /></div><div className={styles.mobileSignals}><ObservedSignals prospect={prospect} /><p className={`${styles.rowActivity} ${prospect.opens || prospect.plays ? styles.observedActivity : ''}`}><ActivityLabel prospect={prospect} /></p></div><div className={styles.mobileBottom}><LastActivity prospect={prospect} /><button type="button" className={styles.rowReview} onClick={() => onOpen(prospect.id, prospect.scanId)}>Review prospect</button></div></article>)}</div>
      </> : <div className={styles.emptyPipeline}><h3>{totals.unlocked ? 'No prospects match this view.' : 'No saved briefs in this cohort yet.'}</h3><p>{totals.unlocked ? 'Try another search or change the pipeline filter.' : 'Choose another creation window or find a prospect to add to your pipeline.'}</p>{totals.unlocked ? <button type="button" className={styles.secondaryButton} onClick={() => { setSearch(''); setQuery(''); setFilter('all'); setPage(1); }}>Clear search &amp; filters</button> : onFind ? <button type="button" className={styles.accentButton} onClick={onFind}>Find prospects</button> : null}</div>}
      <div className={styles.pipelineFooter}><p>{first ? `Showing ${countLabel(first)}–${countLabel(last)} of ${countLabel(data.pagination.total)}` : 'Showing 0 prospects'}</p><div className={styles.pagination}><button type="button" className={styles.secondaryButton} disabled={loading || data.pagination.page <= 1} onClick={() => { setPage(data.pagination.page - 1); pipelineHeading.current?.focus({ preventScroll: true }); }}>Previous</button><span>Page {countLabel(data.pagination.page)} of {countLabel(Math.max(1, data.pagination.pages))}</span><button type="button" className={styles.secondaryButton} disabled={loading || data.pagination.page >= data.pagination.pages} onClick={() => { setPage(data.pagination.page + 1); pipelineHeading.current?.focus({ preventScroll: true }); }}>Next</button></div></div>
    </section>
    <p className={styles.pageFootnote}>Shared-link activity records visits and playback, not verified people or buying intent. Ad counts refer to search points in the source scan. Loaded {activityDate(data.scope.generatedAt)}.</p>
  </div>;
}

function Metric({ label, value, note }: { label: string; value: number; note: string }) {
  return <div><dt>{label}</dt><dd className={styles.metricNumber}>{countLabel(value)}</dd><dd className={styles.metricNote}>{note}</dd></div>;
}
function EngagementCard({ prospect, onOpen }: { prospect: OverviewProspect; onOpen: Props['onOpen'] }) {
  const otherPlays = Math.max(0, prospect.plays - prospect.worstPlays - prospect.bestPlays);
  return <>
    <div className={styles.engagedIdentity}><span className={styles.businessAvatar} aria-hidden="true">{prospect.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('')}</span><div><h3>{prospect.name}</h3><p>{prospect.place ? `${prospect.place} search area · ` : ''}“{prospect.keyword}”</p></div></div>
    <dl className={styles.businessActivityGrid}>
      <div><dt>Brief opens</dt><dd>{countLabel(prospect.opens)}</dd><dd className={styles.activityStatNote}>recorded events</dd></div>
      <div><dt>Near end / bottom</dt><dd>{countLabel(prospect.reads)}</dd><dd className={styles.activityStatNote}>approximate signal</dd></div>
      <div><dt>Lowest-ranking video</dt><dd>{countLabel(prospect.worstPlays)}<small>×</small></dd><dd className={styles.activityStatNote}>Furthest position<br /><b>{rolePositionLabel(prospect.recordings, 'worst')}</b></dd></div>
      <div><dt>Highest-ranking video</dt><dd>{countLabel(prospect.bestPlays)}<small>×</small></dd><dd className={styles.activityStatNote}>Furthest position<br /><b>{rolePositionLabel(prospect.recordings, 'best')}</b></dd></div>
    </dl>
    {otherPlays ? <p className={styles.otherPlays}>{pluralLabel(otherPlays, 'additional recorded play')} without a highest/lowest label. Review the prospect for its source details.</p> : null}
    <div className={styles.engagementBottom}><p className={styles.engagementLatest}><span>Latest activity · {activityDate(prospect.lastActivity)}</span><span>{prospect.lastDevice === 'phone' ? 'Phone' : prospect.lastDevice === 'desktop' ? 'Desktop' : 'Device not recorded'}</span></p><button type="button" className={styles.accentButton} onClick={() => onOpen(prospect.id, prospect.scanId)}>Review prospect</button></div>
  </>;
}
function StageSelect({ prospect, disabled, saving, onChange }: { prospect: OverviewProspect; disabled: boolean; saving: boolean; onChange: (prospect: OverviewProspect, status: string) => Promise<void> }) {
  return <div className={styles.stageField}><select className={styles.stageSelect} data-stage-id={prospect.id} aria-label={`Manual stage for ${prospect.name}`} value={prospect.status} disabled={disabled} onChange={(event) => void onChange(prospect, event.target.value)}>{!(prospect.status in STATUS) ? <option value={prospect.status}>{prospect.status}</option> : null}{Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>{saving ? <span role="status">Saving…</span> : null}</div>;
}
function ObservedSignals({ prospect }: { prospect: OverviewProspect }) {
  return <div className={styles.scanObservations}>{prospect.localServicesAdPoints ? <span>LSA · {pluralLabel(prospect.localServicesAdPoints, 'scan point')}</span> : null}{prospect.googleAdPoints ? <span>Google Ads · {pluralLabel(prospect.googleAdPoints, 'scan point')}</span> : null}{!prospect.localServicesAdPoints && !prospect.googleAdPoints ? <span>No ads observed in this scan</span> : null}</div>;
}
function ActivityLabel({ prospect }: { prospect: OverviewProspect }) {
  return prospect.opens || prospect.reads || prospect.plays ? <>Opened {countLabel(prospect.opens)} · Near-end signals {countLabel(prospect.reads)} · Video plays {countLabel(prospect.plays)}</> : <>No brief activity recorded</>;
}
function LastActivity({ prospect }: { prospect: OverviewProspect }) {
  return prospect.lastActivity ? <span className={styles.activityTime}>{activityDate(prospect.lastActivity)}</span> : <div><span className={styles.quietText}>Not recorded</span><p className={styles.rowMeta}>Brief created {shortDate(prospect.unlockedAt)}</p></div>;
}
