'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownToLine, ArrowUpRight, BriefcaseBusiness, ChartNoAxesColumnIncreasing, FileText, Info, Phone, RefreshCw, Search } from 'lucide-react';
import type { CourseProofCaseStudy } from '@/lib/courseProofContent';
import styles from './WebinarProofCaseStudy.module.css';

const ENDPOINT = '/api/course/proof/bjb';
const TABS = [
  { id: 'calls', label: 'Call pages', icon: Phone },
  { id: 'visibility', label: 'Search visibility', icon: Search },
  { id: 'cases', label: 'Signed cases', icon: BriefcaseBusiness },
  { id: 'value', label: 'Value context', icon: ChartNoAxesColumnIncreasing },
] as const;
type Tab = (typeof TABS)[number]['id'];
const number = (value: number) => new Intl.NumberFormat('en-US').format(value);
const money = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
const percentage = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value) + '%';

/** The client bundle contains the reader only. Figures are returned by the entitled course API. */
export default function WebinarProofCaseStudy() {
  const [data, setData] = useState<CourseProofCaseStudy | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let current = true, timedOut = false;
    setError(''); setData(null);
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 20000);
    async function load() {
      try {
        const response = await fetch(ENDPOINT, { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
        if (response.status === 401) throw new Error('Your session has expired. Sign in again to open the case study.');
        if (response.status === 403) throw new Error('Course access is required. Reload the page to check this account’s access.');
        if (!response.ok) throw new Error('The case study could not load. Please try again.');
        const payload = await response.json() as CourseProofCaseStudy;
        if (!payload?.id || !payload.callPages?.rows || !payload.scanVisibility?.rows || !payload.signedCases?.rows || !payload.valueContext?.rows) throw new Error('The case study is temporarily unavailable. Please try again.');
        if (current) setData(payload);
      } catch (cause) {
        if (!current || (controller.signal.aborted && !timedOut)) return;
        setError(timedOut ? 'The case study took too long to load. Please try again.' : cause instanceof Error ? cause.message : 'The case study could not load.');
      } finally { window.clearTimeout(timeout); }
    }
    void load();
    return () => { current = false; window.clearTimeout(timeout); controller.abort(); };
  }, [attempt]);

  return <section id="webinar-call-results" className={styles.root} aria-label="Brock’s webinar case study">
    {data ? <WebinarProofCaseStudyContent data={data} /> : <div className={styles.loadingShell}>
      <span className={styles.eyebrow}>The webinar case study</span>
      <h2>Brock’s webinar case study</h2>
      {error ? <div className={styles.loadError} role="alert"><p>{error}</p><div><button type="button" className={styles.button} onClick={() => setAttempt((value) => value + 1)}><RefreshCw size={15} aria-hidden="true" /> Try again</button><a href="/webinars/green-grids-dead-phones" className={styles.quietLink}>Reload course</a></div></div> : <p className={styles.loadingCopy} role="status"><span className={styles.loadingDot} /> Loading the supplied case-study figures…</p>}
    </div>}
  </section>;
}

/** Separated from fetching so the presentation can be checked against the exact supplied dataset. */
export function WebinarProofCaseStudyContent({ data }: { data: CourseProofCaseStudy }) {
  const [tab, setTab] = useState<Tab>('calls');
  const prefix = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const { callPages: calls, scanVisibility: visibility, signedCases: cases, valueContext: value } = data;

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') next = (index + TABS.length - 1) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    else return;
    event.preventDefault(); setTab(TABS[next].id); tabs.current[next]?.focus();
  }

  return <>
    <header className={styles.header}>
      <div className={styles.headerCopy}>
        <div className={styles.eyebrow}><span className={styles.sectionMark}>CASE STUDY</span><span>{data.provenance.label}</span></div>
        <h2>{data.title}</h2>
        <p className={styles.client}>{data.client}</p>
        <p className={styles.intro}>{data.summary}</p>
      </div>
      <a className={styles.download} href={ENDPOINT + '?download=original'}><ArrowDownToLine size={16} aria-hidden="true" /><span>Download original<small>HTML case-study file</small></span></a>
    </header>

    <div className={styles.metrics} aria-label="Separate case-study measures">
      <div className={styles.metric}><div className={styles.metricLabel}><Phone size={15} aria-hidden="true" /><span>Reported calls</span></div><strong>{number(calls.reportedCalls)}</strong><p>{calls.period}</p><span className={styles.metricFoot}>Source headline · page-level detail below</span></div>
      <div className={styles.metric}><div className={styles.metricLabel}><BriefcaseBusiness size={15} aria-hidden="true" /><span>Reported retainers</span></div><strong>{number(cases.reportedRetainers)}</strong><p>{cases.period}</p><span className={styles.metricFoot}>Separate intake window</span></div>
      <div className={styles.metric}><div className={styles.metricLabel}><Search size={15} aria-hidden="true" /><span>AI Overview appeared</span></div><strong>{number(visibility.aio.shown)}<small> / {number(visibility.aio.total)}</small></strong><p>{visibility.period}</p><span className={styles.metricFoot}>One keyword snapshot · trigger coverage</span></div>
    </div>
    <div className={styles.sourceNote}><Info size={15} aria-hidden="true" /><p>{data.provenance.periodNote}</p></div>

    <div className={styles.tabScroll}>
      <div role="tablist" aria-label="Explore the supplied case study" className={styles.tabs}>
        {TABS.map(({ id, label, icon: Icon }, index) => <button key={id} ref={(element) => { tabs.current[index] = element; }} id={prefix + '-tab-' + id} type="button" role="tab" aria-selected={tab === id} aria-controls={prefix + '-panel-' + id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)} onKeyDown={(event) => moveTab(event, index)}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </div>
    </div>

    <section id={prefix + '-panel-calls'} role="tabpanel" aria-labelledby={prefix + '-tab-calls'} tabIndex={0} hidden={tab !== 'calls'} className={styles.panel}>
      <div className={styles.panelHeader}><div><span className={styles.panelEyebrow}>Landing pages & call activity</span><h3>{calls.title}</h3><p>{calls.segment}</p></div><span className={styles.period}>{calls.period}</span></div>
      <div className={styles.reconciliation}><Info size={16} aria-hidden="true" /><p><strong>Headline and table totals differ.</strong> {calls.totalNote}</p></div>
      <p className={styles.scrollHint}>Scroll sideways to see every column.</p>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scrollable call-page figures"><table className={styles.callTable}>
        <caption className={styles.srOnly}>{calls.title}. {calls.period}. Supplied case-study figures.</caption>
        <thead><tr><th scope="col">Landing page</th><th scope="col">Page focus</th><th scope="col" className={styles.numeric}>Active users</th><th scope="col" className={styles.numeric}>Views</th><th scope="col" className={styles.numeric}>Reported calls</th><th scope="col" className={styles.numeric}>Calls ÷ active users</th><th scope="col" className={styles.numeric}>Avg. engagement</th></tr></thead>
        <tbody>{calls.rows.map((row) => <tr key={row.id}><th scope="row"><span className={styles.pageTitle}>{row.title}</span><code className={styles.pagePath}>{row.path}</code></th><td><span className={styles.intent}>{row.intent}</span></td><td className={styles.numeric}>{number(row.activeUsers)}</td><td className={styles.numeric}>{number(row.views)}</td><td className={styles.numeric}><strong className={styles.callCount}>{number(row.calls)}</strong></td><td className={styles.numeric}><span className={styles.rate}>{percentage(row.callRatePct)}</span></td><td className={styles.numeric}>{row.averageEngagement}</td></tr>)}</tbody>
        <tfoot><tr><th colSpan={4} scope="row">Sum of the displayed page rows</th><td className={styles.numeric}>{number(calls.tableCalls)}</td><td colSpan={2}>Source headline: {number(calls.reportedCalls)}</td></tr></tfoot>
      </table></div>
      <div className={styles.panelNotes}><p>{calls.rateNote}</p><p>{data.provenance.channelNote}</p></div>
    </section>

    <section id={prefix + '-panel-visibility'} role="tabpanel" aria-labelledby={prefix + '-tab-visibility'} tabIndex={0} hidden={tab !== 'visibility'} className={styles.panel}>
      <div className={styles.panelHeader}><div><span className={styles.panelEyebrow}>Search snapshots</span><h3>{visibility.title}</h3><p>{visibility.note}</p></div><span className={styles.period}>{visibility.period}</span></div>
      <div className={styles.visibilityIntro}><div><span className={styles.smallLabel}>Reported scan collection</span><strong>{number(visibility.reportedScanCount)} <span>tracked scans</span></strong><p>{visibility.receiptClaim}</p></div><div><span className={styles.smallLabel}>AI Overview trigger snapshot</span><strong>{number(visibility.aio.shown)} / {number(visibility.aio.total)} <span>points</span></strong><p>{visibility.aio.keyword}</p></div></div>
      <div className={styles.visibilityCards}>{visibility.rows.map((row) => <article className={styles.visibilityCard} key={row.keyword}>
        <div className={styles.visibilityCardHeader}><div><p>{row.grid}</p><h4>{row.keyword}</h4></div><div className={styles.visibilityScore}><strong>{percentage(row.solvPct)}</strong><span>Reported SoLV</span></div></div>
        <div className={styles.scoreTrack} aria-hidden="true"><span style={{ width: Math.max(0, Math.min(100, row.solvPct)) + '%' }} /></div>
        {row.changePoints !== null && <p className={styles.change}><ArrowUpRight size={13} aria-hidden="true" />{row.changePoints >= 0 ? '+' : ''}{number(row.changePoints)} percentage points in the supplied comparison</p>}
        {row.observations.length > 0 && <ul className={styles.observations}>{row.observations.map((observation, index) => <li key={index}>{observation}</li>)}</ul>}
      </article>)}</div>
      <p className={styles.panelNotes}>AI Overview appearance and a business’s ranking are separate observations. These supplied snapshots do not establish how an individual call originated.</p>
    </section>

    <section id={prefix + '-panel-cases'} role="tabpanel" aria-labelledby={prefix + '-tab-cases'} tabIndex={0} hidden={tab !== 'cases'} className={styles.panel}>
      <div className={styles.panelHeader}><div><span className={styles.panelEyebrow}>Intake context</span><h3>{cases.title}</h3><p>{cases.reconciliationNote}</p></div><span className={styles.period}>{cases.period}</span></div>
      <div className={styles.caseStats}><div><span>Reported retainers</span><strong>{number(cases.reportedRetainers)}</strong></div><div><span>Reported trucking retainers</span><strong>{number(cases.reportedTruckingRetainers)}</strong></div><div><span>Reported absent from website tracking</span><strong>{cases.reportedMissingShare}</strong></div></div>
      <div className={styles.reconciliation}><Info size={16} aria-hidden="true" /><p>{cases.attributionNote}</p></div>
      <p className={styles.scrollHint}>Scroll sideways to see every column.</p>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scrollable signed-case figures"><table className={styles.caseTable}>
        <caption className={styles.srOnly}>{cases.title}. {cases.period}. Reported intake details.</caption>
        <thead><tr><th scope="col">Market / corridor</th><th scope="col">Case type</th><th scope="col" className={styles.numeric}>Reported retainers</th><th scope="col">Tracking status reported</th><th scope="col">Source’s channel description</th></tr></thead>
        <tbody>{cases.rows.map((row) => <tr key={row.market}><th scope="row">{row.market}</th><td>{row.caseType}<small>{row.valueContext}</small></td><td className={styles.numeric}><strong className={styles.caseCount}>{number(row.cases)}{row.atLeast ? '+' : ''}</strong>{row.callCount !== null && <small>from {row.callCount} reported {row.callCount === 1 ? 'call' : 'calls'}</small>}</td><td>{row.trackingStatus}</td><td>{row.reportedChannel}</td></tr>)}</tbody>
      </table></div>
      <div className={styles.panelNotes}><p>Retainers and calls are different measures. A single call may involve more than one client; these totals use separate reporting windows.</p></div>
    </section>

    <section id={prefix + '-panel-value'} role="tabpanel" aria-labelledby={prefix + '-tab-value'} tabIndex={0} hidden={tab !== 'value'} className={styles.panel}>
      <div className={styles.panelHeader}><div><span className={styles.panelEyebrow}>Benchmark arithmetic</span><h3>{value.title}</h3><p>{value.comparisonNote}</p></div><span className={styles.period}>{value.period}</span></div>
      <div className={styles.benchmark}><div><span className={styles.smallLabel}>Supplied paid-call benchmark</span><strong>{money(value.benchmark.perCall)}<small> / call</small></strong><p>{money(value.benchmark.sampleSpend)} across {number(value.benchmark.sampleLeads)} leads in the supplied example.</p></div><div className={styles.benchmarkDetails}><p><span>Reported cost range</span><strong>{money(value.benchmark.reportedRange.low)}–{money(value.benchmark.reportedRange.high)}</strong></p><p><span>Reported spend context</span><strong>{money(value.benchmark.reportedSpend)}</strong></p></div></div>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scrollable call-cost comparison"><table className={styles.valueTable}>
        <caption className={styles.srOnly}>Illustrative call-cost equivalents using the supplied benchmark.</caption>
        <thead><tr><th scope="col">Supplied call measure</th><th scope="col" className={styles.numeric}>Calls</th><th scope="col" className={styles.numeric}>At {money(value.benchmark.perCall)} per call</th></tr></thead>
        <tbody>{value.rows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td className={styles.numeric}>{number(row.calls)}</td><td className={styles.numeric}><strong>{money(row.equivalent)}</strong></td></tr>)}</tbody>
      </table></div>
      <div className={styles.valueSections}><section className={styles.settlements}><h4>Case-value examples in the source</h4><p>{value.settlementNote}</p><div className={styles.settlementList}>{value.settlementExamples.map((example) => <div key={example.market}><span>{example.market}</span><strong>{money(example.amount)}</strong></div>)}</div></section><section className={styles.mobile}><span className={styles.smallLabel}>Separate audience context</span><h4>{percentage(value.mobile.percentage)} mobile</h4><p>{number(value.mobile.users)} of {number(value.mobile.total)} reported organic new users.</p><span className={styles.period}>{value.mobile.period}</span><p>{value.mobile.note}</p></section></div>
    </section>

    <details className={styles.provenance}><summary>About the supplied source</summary><p>{data.provenance.description}</p><p>Original file: {data.source.filename}. The read-only presentation keeps the source’s reported measures separate.</p></details>
    <footer className={styles.footer}><span><FileText size={14} aria-hidden="true" /> Supplied case-study figures</span><p>Read-only companion to the webinar. Reporting windows and source limitations are shown alongside each view.</p></footer>
  </>;
}
