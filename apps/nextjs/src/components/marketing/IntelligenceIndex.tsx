import Link from 'next/link';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import { SiteHeader, SiteFooter } from './SiteChrome';
import { IntelligenceCoverEvidence } from './IntelligenceCoverEvidence';
import { BRIEFINGS, briefingStatus, type Briefing, type BriefingCategory } from '@/lib/intelligence';
import './marketing.css';
import s from './IntelligenceIndex.module.css';

const AIO_PATH = '/intelligence/aio-position-zero';
const FORECAST_PATH = '/intelligence/huntington-call-click-forecast';
const LOCAL_AI_PATH = '/intelligence/local-ai-visibility';
const TOPICS: { key: BriefingCategory; label: string }[] = [
  { key: 'surface', label: 'AI Overviews' },
  { key: 'predictive', label: 'Forecasting' },
  { key: 'variance', label: 'Variance & tests' },
];

/** Published SI-004 rounded weekly values; 20.97 is the study's reported forecast total. */
const RECORDED = [2, 3, 0, 1, 1, 6, 2, 1, 0, 0, 0, 0, 2, 1, 1, 1];
const FORECAST = [1.13, 1.27, 1.61, 1.93, 1.83, 1.52, 1.41, 1.84, 1.52, 1.29, 0.98, 0.96, 0.89, 0.88, 0.97, 0.96];
const href = (b: Briefing) => '/intelligence/' + b.slug;
const dateLabel = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d={diagonal ? 'M5 19 19 5M5 5h14v14' : 'M4 12h16m-6-6 6 6-6 6'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function LocalAiCover({ study }: { study: Briefing }) {
  const outcomes = [
    { label: 'Explicitly absent', count: 325, color: '#DE2529' },
    { label: 'Verified', count: 95, color: '#a7adb5' },
    { label: 'Unverified', count: 39, color: '#e4c354' },
  ];
  return <article className={s.cover} aria-labelledby="local-ai-cover-title">
    <div className={s.coverHeading}>
      <p className={s.kicker}><span className={s.rule} />Featured study <span className={s.kickerDetail}>/ AI Overviews</span></p>
      <h2 id="local-ai-cover-title"><a href={href(study)}>{study.shortTitle ?? study.title}</a></h2>
    </div>
    <figure className={s.coverEvidence} style={{ margin: 0 }} aria-labelledby="local-ai-citation-title">
      <p id="local-ai-citation-title" className={s.chartScope}>Own-website citation status · Target-card appearances</p>
      <div className={s.forecastTotals}><div><strong>70.8%</strong><span>325 of 459 explicitly absent</span></div></div>
      <div style={{ marginTop: 28 }}>
        {outcomes.map(outcome => <div key={outcome.label} style={{ marginTop: 18 }}>
          <p style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, margin: '0 0 7px', fontSize: 13, lineHeight: 1.5 }}><span>{outcome.label}</span><span>{outcome.count} / 459 · {(outcome.count / 459 * 100).toFixed(1)}%</span></p>
          <div aria-hidden="true" style={{ height: 9, background: '#343c44' }}><div style={{ width: `${outcome.count / 459 * 100}%`, height: '100%', background: outcome.color }} /></div>
        </div>)}
      </div>
      <figcaption style={{ marginTop: 24, color: 'var(--muted)', fontSize: 12, lineHeight: 1.65 }}>459 target-card appearances within 1,047 parsed AI Overview captures in the selected majority-AIO archive. Unverified citation records remain separate from explicit absences.</figcaption>
    </figure>
    <div className={s.coverIntro}><p>{study.standfirst ?? study.question}</p></div>
    <div className={s.coverActions}>
      <a href={href(study)} className={s.primaryLink}>Read the study <Arrow /></a>
      <a href={href(study) + '#methods'} className={s.textLink}>Read the methods <Arrow diagonal /></a>
    </div>
    <div className={s.coverByline}><span>{study.id}</span>{study.published && <time dateTime={study.published}>{dateLabel(study.published)}</time>}{study.readMinutes && <span>{study.readMinutes} min read</span>}</div>
  </article>;
}

function LocalAiScope({ study }: { study: Briefing }) {
  return <section className={s.archiveStrip} aria-label="Local AI visibility primary cohort">
    <div className={s.archiveLabel}><span className={s.kicker}>Primary spatial cohort</span><p>Majority AIO · At least 9 completed pins</p></div>
    <dl className={s.archiveFacts}>{study.dataset?.slice(0, 3).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <a href={href(study) + '#methods'} aria-label="Inspect the Local AI Visibility methods and analytical subsets" className={s.archiveArrow}><Arrow diagonal /></a>
  </section>;
}

function InvestigationCover() {
  return <article className={s.cover} aria-labelledby="cover-title">
    <div className={s.coverHeading}>
      <p className={s.kicker}><span className={s.rule} />Featured investigation <span className={s.kickerDetail}>/ AI Overviews</span></p>
      <h2 id="cover-title"><a href={AIO_PATH}>Who gets named<br className={s.desktopBreak} /> before the cards?</a></h2>
    </div>
    <IntelligenceCoverEvidence className={s.coverEvidence} idPrefix="intelligence-cover" />
    <div className={s.coverIntro}>
      <p>We audited 1,794 archived mobile captures to examine which local businesses appear in the opening AI answer. Explore the findings alongside their source recordings.</p>
    </div>
    <div className={s.coverActions}>
      <a href={AIO_PATH} className={s.primaryLink}>Read the investigation <Arrow /></a>
      <a href={AIO_PATH + '#archive-explorer'} className={s.textLink}>Explore all 149 scans <Arrow diagonal /></a>
    </div>
    <div className={s.coverByline}><span>SI-001</span><time dateTime="2026-12-04">December 4, 2026</time><span>12 min read</span></div>
  </article>;
}

function ArchiveStrip() {
  return <section className={s.archiveStrip} aria-label="Featured AI Overview archive">
    <div className={s.archiveLabel}><span className={s.kicker}>Inside the AIO archive</span><p>Nov 7–Dec 3, 2026</p></div>
    <dl className={s.archiveFacts}>
      <div><dt>Archived captures</dt><dd>1,794</dd></div>
      <div><dt>Recorded scans</dt><dd>149</dd></div>
      <div><dt>Industries</dt><dd>9</dd></div>
    </dl>
    <a href={AIO_PATH + '#population'} aria-label="Inspect the AI Overview archive population and denominators" className={s.archiveArrow}><Arrow diagonal /></a>
  </section>;
}

function ForecastEvidence() {
  const x = (index: number) => 36 + index * 24.5;
  const y = (value: number) => 162 - value * 20;
  const path = FORECAST.map((value, index) => `${index ? 'L' : 'M'}${x(index)},${y(value)}`).join(' ');
  return <figure className={s.forecastEvidence}>
    <p className={s.chartScope}>Call clicks · 16 test weeks · One office</p>
    <div className={s.forecastTotals}><div><strong>20.97</strong><span>Forecast</span></div><span className={s.totalDivider}>/</span><div><strong>21</strong><span>Recorded</span></div></div>
    <svg className={s.forecastChart} viewBox="0 0 440 200" role="img" aria-labelledby="forecast-preview-title forecast-preview-description">
      <title id="forecast-preview-title">The close total concealed large weekly misses</title>
      <desc id="forecast-preview-description">Recorded call clicks and forecasts over sixteen test weeks. The busiest week recorded six call clicks against a forecast of 1.52. Four consecutive October weeks recorded zero. The article includes the full figures and benchmark comparison.</desc>
      {[0, 3, 6].map(value => <g key={value}><line x1="24" y1={y(value)} x2="422" y2={y(value)} className={s.chartGrid} /><text x="14" y={y(value) + 4} textAnchor="end" className={s.axisLabel}>{value}</text></g>)}
      {RECORDED.map((value, index) => <rect key={index} x={x(index) - 7.5} y={y(value)} width="15" height={value * 20} rx="1" className={index === 5 ? s.peakBar : s.recordedBar} />)}
      <path d={path} fill="none" className={s.forecastLine} />
      <circle cx={x(5)} cy={y(1.52)} r="4" className={s.forecastDot} />
      <text x={x(5) + 15} y="36" className={s.peakLabel}>6 recorded</text>
      <text x={x(5) + 15} y="52" className={s.peakSubLabel}>1.52 forecast</text>
      <text x="24" y="186" className={s.axisLabel}>Aug 10</text><text x="215" y="186" className={s.axisLabel}>Sep 28</text><text x="422" y="186" textAnchor="end" className={s.axisLabel}>Nov 23</text>
    </svg>
    <div className={s.chartLegend}><span><i className={s.barKey} />Recorded</span><span><i className={s.lineKey} />Forecast</span></div>
    <figcaption>Reported totals; the chart uses rounded weekly values. Call clicks are taps on the profile’s phone button.</figcaption>
  </figure>;
}

function ForecastFeature({ lead = false }: { lead?: boolean }) {
  return <article className={`${s.forecastFeature} ${lead ? s.forecastLead : ''}`} aria-labelledby="forecast-feature-title">
    <div className={s.forecastCopy}>
      <p className={s.kicker}><span className={s.rule} />{lead ? 'Featured study' : 'The forecasting study'} <span className={s.kickerDetail}>/ SI-004</span></p>
      <h2 id="forecast-feature-title"><a href={FORECAST_PATH}>An almost perfect total.<br /><em>The wrong weekly story.</em></a></h2>
      <p>A model forecast 20.97 call clicks. The office recorded 21. But week by week, a simple historical average performed better. Here’s what the headline number hid.</p>
      <a href={FORECAST_PATH} className={s.lightLink}>Read the forecasting study <Arrow /></a>
      <div className={s.forecastMeta}><time dateTime="2026-12-04">Dec 4, 2026</time><span>7 min read</span><span>Methods & benchmarks</span></div>
    </div>
    <ForecastEvidence />
  </article>;
}

function StudyRow({ study }: { study: Briefing }) {
  const localAi = study.slug === 'local-ai-visibility';
  const aio = study.slug === 'aio-position-zero';
  const forecast = study.slug === 'huntington-call-click-forecast';
  return <article className={s.studyRow}>
    <a href={href(study)} className={s.studyRowLink}>
      <div className={`${s.studyStamp} ${aio || localAi ? s.aioStamp : s.modelStamp}`} aria-hidden="true">
        {localAi ? <><strong>70.8<span>%</span></strong><span>Own-site citation absent</span><span>325 / 459 card appearances</span></> : aio ? <><strong>35.9<span>%</span></strong><span>Business named</span><div className={s.stampBar}><i /></div></> : forecast ? <><span className={s.modelStampTop}>Forecast / recorded</span><strong>20.97<span>/21</span></strong><span>A closer look</span></> : <><strong>{study.id}</strong><span>Original research</span></>}
      </div>
      <div className={s.studyRowCopy}>
        <p className={s.kicker}>{study.id}<span>/</span>{TOPICS.find(topic => topic.key === study.category)?.label}</p>
        <h3>{study.shortTitle ?? study.title}</h3>
        <p className={s.studyFinding}>{aio ? '319 of 889 known Chrome AI Overview openings named a business. Inspect the archive, then follow a 64-location case.' : forecast ? 'A near-exact total concealed weekly errors. Compare four methods across the same 16 test weeks.' : study.standfirst ?? study.question}</p>
      </div>
      <div className={s.studyRowMeta}>{study.published && <time dateTime={study.published}>{dateLabel(study.published)}</time>}{study.readMinutes && <span>{study.readMinutes} min read</span>}<span className={s.rowCta}>Read study <Arrow /></span></div>
    </a>
  </article>;
}

function ResearchDesk({ studies }: { studies: Briefing[] }) {
  if (!studies.length) return null;
  return <section id="research-desk" className={s.researchDesk} aria-labelledby="desk-heading">
    <div className={s.deskHeading}><h2 id="desk-heading">On the research desk.</h2><p>Studies in preparation. Findings will follow the completed analysis.</p></div>
    <div className={s.deskGrid}>{studies.map(study => <article key={study.id} className={s.deskItem}>
      <p className={s.kicker}><span className={s.pendingMarker} />In preparation<span>/ {study.id}</span></p>
      <h3><Link href={href(study)}>{study.shortTitle ?? study.title}</Link></h3>
      <p>{study.slug === 'mobile-ai-overview-trigger-rates' ? 'Comparing mobile AI Overview occurrence across legal and home-service searches.' : study.slug === 'canary-in-the-grid-aio-variance' ? 'Re-testing grids where AI Overviews appear at only one to three points, without assuming the cause.' : study.standfirst ?? study.question}</p>
      <Link href={href(study)} className={s.textLink}>View the research question <Arrow /></Link>
    </article>)}</div>
  </section>;
}

/** The index is separate from article layouts so its editorial treatment cannot alter study bodies. */
export default function IntelligenceIndex({ filter }: { filter: BriefingCategory | null }) {
  const published = BRIEFINGS.filter(b => briefingStatus(b) === 'published');
  const shown = filter ? BRIEFINGS.filter(b => b.category === filter) : BRIEFINGS;
  const shownPublished = shown.filter(b => briefingStatus(b) === 'published');
  const lead = shownPublished[0];
  const pending = shown.filter(b => briefingStatus(b) === 'inprogress');
  const latest = published.flatMap(b => b.published ? [b.published] : []).sort().at(-1);
  const edition = latest ? new Date(latest + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'Original research';

  return <div className={`mk ${s.publication}`}>
    <SiteHeader current="intelligence" />
    <main className={s.main} id="intelligence-main">
      <div className={s.container}>
        <header className={s.masthead}>
          <div className={s.folio}><p>Stakeout Search <span>/ Original research</span></p>{latest ? <time dateTime={latest}>{edition}</time> : <span>{edition}</span>}</div>
          <div className={s.mastheadLine}><h1>Intelligence<span>.</span></h1><p>Search moves.<br />We keep the receipts.</p></div>
          <div className={s.editionBar}><p>Local search. AI answers. What the evidence actually shows.</p><nav aria-label="Intelligence sections"><a href="#research">Browse research <Arrow /></a>{lead?.slug === 'local-ai-visibility' ? <a href={href(lead) + '#methods'}>Study methods <Arrow diagonal /></a> : <a href={AIO_PATH + '#archive-explorer'}>The capture archive <Arrow diagonal /></a>}</nav></div>
        </header>

        {filter === 'predictive' ? <ForecastFeature lead /> : filter === 'variance' ? <section className={s.pendingCover} aria-labelledby="pending-cover-heading"><p className={s.kicker}><span className={s.rule} />Variance & tests</p><h2 id="pending-cover-heading">Investigating<br /><em>the variation.</em></h2><p>Why does an AI Overview appear at only a few points in a grid? Our repeat-scan study is in preparation. Start with the question, or explore the published research.</p><div className={s.coverActions}><a href="#research-desk" className={s.primaryLink}>See what we’re studying <Arrow /></a><Link href="/intelligence" className={s.textLink}>All published research <Arrow /></Link></div></section> : lead?.slug === 'local-ai-visibility' ? <><LocalAiCover study={lead} /><LocalAiScope study={lead} /></> : <><InvestigationCover /><ArchiveStrip /></>}
        {!filter && <ForecastFeature />}

        <section id="research" className={s.library} aria-labelledby="library-heading">
          <div className={s.libraryHeading}><div><p className={s.kicker}>The library</p><h2 id="library-heading">Read the research.</h2></div><p>{published.length} published studies.<br />Sources, methods and limitations included.</p></div>
          <nav className={s.topics} aria-label="Research categories">
            <Link href="/intelligence#research" aria-current={!filter ? 'page' : undefined}>All studies <span>{published.length}</span></Link>
            {TOPICS.map(topic => <Link key={topic.key} href={'/intelligence?category=' + topic.key + '#research'} aria-current={filter === topic.key ? 'page' : undefined}>{topic.label}<span>{published.filter(b => b.category === topic.key).length || 'In progress'}</span></Link>)}
          </nav>
          <div className={s.studyList}>{shownPublished.length ? shownPublished.map(study => <StudyRow key={study.id} study={study} />) : <div className={s.emptyCategory}><p>No published findings in this category yet. The research question is below.</p><Link href="/intelligence#research" className={s.textLink}>Browse published studies <Arrow /></Link></div>}</div>
        </section>

        <ResearchDesk studies={pending} />

        <section className={s.standard} aria-labelledby="standard-heading">
          <div><p className={s.kicker}>The Stakeout standard</p><h2 id="standard-heading">Follow the claim.<br /><em>Inspect the evidence.</em></h2></div>
          <div className={s.standardCopy}><p>The source captures. The sample sizes. The methods and the misses. Our research keeps the evidence close enough to examine for yourself.</p><div className={s.standardLinks}><a href={LOCAL_AI_PATH + '#methods'}>Local AI visibility methods <Arrow diagonal /></a><a href={AIO_PATH + '#method'}>How the opening archive was audited <Arrow diagonal /></a><a href={FORECAST_PATH + '#forecast-benchmarks'}>Compare the forecasting methods <Arrow diagonal /></a><Link href="/demo">See Stakeout in action <Arrow /></Link></div></div>
        </section>
      </div>
    </main>
    <div className={s.footer}><SiteFooter /></div>
  </div>;
}
