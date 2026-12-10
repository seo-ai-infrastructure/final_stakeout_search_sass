import Link from 'next/link';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import { SiteHeader, SiteFooter } from './SiteChrome';
import './marketing.css';
import s from './Intelligence.module.css';
import IntelligenceReader from './IntelligenceReader';
import HuntingtonForecast, { ForecastMini } from './briefings/HuntingtonForecast';
import {
  BRIEFINGS, CATEGORIES, TEST_LAB_PATH, briefingStatus, categoryLabel,
  type Briefing, type BriefingCategory,
} from '@/lib/intelligence';

/** The original study components retain their figures, tables, and source data. */
const BODIES: Record<string, () => React.ReactNode> = {
  'huntington-call-click-forecast': HuntingtonForecast,
};
const studyHref = (b: Briefing) => '/intelligence/' + b.slug;
const dateLabel = (iso?: string) => iso
  ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  : 'Research in progress';

function StudyMeta({ b, date = true }: { b: Briefing; date?: boolean }) {
  return <div className={s.studyMeta}>
    <span className={s.studyId}>{b.id}</span>
    <span>{categoryLabel(b.category)}</span>
    {date && b.published && <time dateTime={b.published}>{dateLabel(b.published)}</time>}
  </div>;
}

function StudyFigure({ b }: { b: Briefing }) {
  if (b.slug === 'local-ai-visibility') return <figure className={s.aioFigure}>
    <div className={s.figureHeading}><span>Own-site citation explicitly absent</span><span>Target-card appearances</span></div>
    <div className={s.fraction}><strong>325</strong><span>/ 459</span></div>
    <p className={s.figureMeaning}>target-card appearances with an absent own-website citation record</p>
    <div className={s.proportion} role="img" aria-label="325 of 459 target-business card appearances had an explicitly absent own-website citation record, or 70.8 percent."><span style={{ width: `${325 / 459 * 100}%` }} /></div>
    <div className={s.proportionLabels}><span><i />Explicitly absent</span><strong>70.8%</strong></div>
    <figcaption>Selected majority-AIO archive. Of the same 459 card appearances, 95 had verified own-site citations and 39 remained unverified. <a href={studyHref(b) + '#methods'}>Read the methods and denominators</a>.</figcaption>
  </figure>;

  if (b.slug === 'aio-position-zero') return <figure className={s.aioFigure}>
    <div className={s.figureHeading}><span>Business named in the opening</span><span>Chrome · AI Overview</span></div>
    <div className={s.fraction}><strong>319</strong><span>/ 889</span></div>
    <p className={s.figureMeaning}>known openings named a business</p>
    <div className={s.proportion} role="img" aria-label="319 of 889 known Chrome AI Overview openings named a business, or 35.9 percent."><span style={{ width: `${319 / 889 * 100}%` }} /></div>
    <div className={s.proportionLabels}><span><i />Business named</span><strong>35.9%</strong></div>
    <figcaption>889 known openings out of 896 Chrome AI Overviews. Seven opening outcomes were missing. <a href={studyHref(b) + '#population'}>See the denominators</a> or <a href={studyHref(b) + '#receipt'}>inspect the 64-point case</a>.</figcaption>
  </figure>;

  if (b.slug === 'huntington-call-click-forecast') return <figure className={s.forecastFigure}>
    <div className={s.figureHeading}><span>The total concealed the misses</span><span>16 test weeks</span></div>
    <div className={s.forecastTotals}><div><strong>20.97</strong><span>Forecast call clicks</span></div><div><strong>21</strong><span>Recorded call clicks</span></div></div>
    <div className={s.miniChart}><ForecastMini /></div>
    <div className={s.chartLegend}><span><i className={s.legendBar} />Recorded</span><span><i className={s.legendLine} />Forecast</span></div>
    <figcaption>The busiest week recorded 6 call clicks; the model forecast 1.52. A close total did not mean accurate weekly forecasts.</figcaption>
  </figure>;

  return <div className={s.findingVisual}><span className={s.eyebrow}>Published finding</span><p>{b.keyFinding ?? b.question}</p></div>;
}

function FeaturedStudy({ b }: { b: Briefing }) {
  return <article className={s.featured}>
    <div className={s.featureCopy}>
      <StudyMeta b={b} />
      <p className={s.methodLabel}>{b.methodLabel}</p>
      <h2><a href={studyHref(b)}>{b.shortTitle ?? b.title}</a></h2>
      <p className={s.featureIntro}>{b.standfirst ?? b.question}</p>
      <p className={s.sampleLabel}>{b.sampleLabel ?? b.spec}</p>
      <div className={s.actions}>
        <a href={studyHref(b)} className={s.primaryLink}>Read the study</a>
        {b.slug === 'aio-position-zero'
          ? <a href={studyHref(b) + '#archive-explorer'} className={s.textLink}>Explore all 149 scans</a>
          : b.slug === 'huntington-call-click-forecast'
            ? <a href={studyHref(b) + '#forecast-benchmarks'} className={s.textLink}>Compare the benchmarks</a>
            : <a href={studyHref(b) + '#methods'} className={s.textLink}>Read the methods</a>}
      </div>
      {b.readMinutes && <p className={s.readTime}>About {b.readMinutes} minutes · Figures and methods included</p>}
    </div>
    <StudyFigure b={b} />
  </article>;
}

function PublishedStudyCard({ b }: { b: Briefing }) {
  return <article className={s.publishedCard}>
    <div className={s.publishedCardCopy}>
      <StudyMeta b={b} />
      <p className={s.methodLabel}>{b.methodLabel}</p>
      <h3><a href={studyHref(b)}>{b.shortTitle ?? b.title}</a></h3>
      <p>{b.standfirst ?? b.question}</p>
      <p className={s.sampleLabel}>{b.sampleLabel ?? b.spec}</p>
      <a href={studyHref(b)} className={s.outlineLink}>Read the study</a>
    </div>
    <StudyFigure b={b} />
  </article>;
}

function WorkInProgress({ studies }: { studies: Briefing[] }) {
  if (!studies.length) return null;
  return <section className={s.researchQueue} aria-labelledby="in-progress-heading">
    <div className={s.sectionHeading}><div><p className={s.eyebrow}>On the research desk</p><h2 id="in-progress-heading">Questions we’re working on.</h2></div><p>Studies in preparation. No findings published yet.</p></div>
    <div className={s.pendingGrid}>{studies.map(b => <article key={b.id} className={s.pendingCard}>
      <div className={s.pendingMeta}><span className={s.studyId}>{b.id}</span><span className={s.pendingBadge}>In progress</span></div>
      <p className={s.methodLabel}>{categoryLabel(b.category)}</p>
      <h3><a href={studyHref(b)}>{b.shortTitle ?? b.title}</a></h3>
      <p>{b.question}</p>
      <a href={studyHref(b)} className={s.textLink}>View the research question</a>
    </article>)}</div>
  </section>;
}

export function IntelligenceHub({ receipts, filter }: { receipts: number | null; filter: BriefingCategory | null }) {
  const shown = filter ? BRIEFINGS.filter(b => b.category === filter) : BRIEFINGS;
  const shownPublished = shown.filter(b => briefingStatus(b) === 'published');
  const shownPending = shown.filter(b => briefingStatus(b) === 'inprogress');
  const lead = shownPublished[0];
  const archiveScope = lead?.slug === 'aio-position-zero';
  const localAiScope = lead?.slug === 'local-ai-visibility';
  const scopeFacts = localAiScope
    ? lead.dataset!.slice(0, 3)
    : filter === 'predictive'
    ? [['Target weeks', '63'], ['Test weeks', '16'], ['Office studied', '1']]
    : filter === 'variance'
      ? [['Published studies', String(shownPublished.length)], ['Study in progress', String(shownPending.length)]]
      : [['Archived captures', '1,794'], ['Scans in the archive', '149'], ['Industries', '9']];

  return <div className={`mk ${s.publication}`}>
    <SiteHeader current="intelligence" />
    <main className={s.hubMain}>
      <div className={s.container}>
        <header className={s.masthead}>
          <p className={s.eyebrow}>Stakeout / Research & field notes</p>
          <div className={s.mastheadGrid}>
            <div><h1>Search intelligence.<em>Open to inspection.</em></h1><p className={s.mastheadIntro}>Mobile search observations and local forecasting. The findings, the underlying evidence, and the limits of what each study can tell us.</p></div>
            <div className={s.editionNote}><span className={s.editionLabel}>{localAiScope ? 'Inside the latest study' : archiveScope ? 'Inside the AIO opening archive' : filter === 'predictive' ? 'Inside the forecasting study' : 'On the research desk'}</span><dl>{scopeFacts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{archiveScope ? <p>Fixed archive window<span className={s.editionDate}><time dateTime="2026-11-07">November 7</time>–<time dateTime="2026-12-03">December 3, 2026</time></span></p> : lead?.published ? <p>Published<time dateTime={lead.published}>{dateLabel(lead.published)}</time></p> : <p>Dataset being compiled. Findings will follow the completed analysis.</p>}</div>
          </div>
        </header>

        <nav className={s.categories} aria-label="Research categories">
          <Link href="/intelligence" aria-current={!filter ? 'page' : undefined}>All research <span>{BRIEFINGS.length}</span></Link>
          {CATEGORIES.map(c => c.soon
            ? <span className={s.unavailableCategory} key={c.key}>{c.label}<small>In preparation</small></span>
            : <Link key={c.key} href={'/intelligence?category=' + c.key} aria-current={filter === c.key ? 'page' : undefined}>{c.label}<span>{BRIEFINGS.filter(b => b.category === c.key).length}</span></Link>)}
        </nav>

        <section className={s.publishedSection} aria-labelledby="published-heading">
          <div className={s.sectionHeading}><div><p className={s.eyebrow}>{filter ? categoryLabel(filter) : 'Published research'}</p><h2 id="published-heading">{lead ? 'Start with the evidence.' : 'Research in preparation.'}</h2></div><p>{shownPublished.length} published {shownPublished.length === 1 ? 'study' : 'studies'}{filter ? ' in this category' : ''}</p></div>
          {lead ? <FeaturedStudy b={lead} /> : <div className={s.emptyCategory}><p>This category’s dataset is still being compiled. Explore its research question below, or read the published studies.</p><Link href="/intelligence" className={s.outlineLink}>View all research</Link></div>}
          {shownPublished.slice(1).map(b => <PublishedStudyCard key={b.id} b={b} />)}
        </section>

        <WorkInProgress studies={shownPending} />

        <section className={s.evidencePrinciples} aria-labelledby="evidence-principles-heading">
          <div><p className={s.eyebrow}>A number needs its context</p><h2 id="evidence-principles-heading">Keep the evidence<br /><em>within reach.</em></h2><p>Each published study states its population, method, and limits. An observation, a forecast, and a business outcome answer different questions.</p></div>
          <div className={s.principlesList}>
            <div><span>01</span><div><h3>Inspect what was observed.</h3><p>The archive audit separates captures, eligible Chrome results, and known AI Overview openings.</p><a href="/intelligence/aio-position-zero#population" className={s.textLink}>Population and denominators</a></div></div>
            <div><span>02</span><div><h3>Compare against a baseline.</h3><p>The forecasting study reports weekly error alongside totals and compares the model with simpler methods.</p><a href="/intelligence/huntington-call-click-forecast#forecast-benchmarks" className={s.textLink}>Forecast benchmarks</a></div></div>
            <div><span>03</span><div><h3>Read the limits before applying it.</h3><p>Neither observational search captures nor a one-office forecast establishes a causal effect on leads.</p><a href="/intelligence/huntington-call-click-forecast#forecast-method" className={s.textLink}>Method and limitations</a></div></div>
          </div>
        </section>
        {receipts !== null && <p className={s.platformNote}>{receipts.toLocaleString('en-US')}+ stored video receipts across the Stakeout platform. Rounded down to the nearest hundred; this is separate from each study’s sample.</p>}
      </div>
    </main>
    <SiteFooter />
  </div>;
}

function DatasetCard({ b }: { b: Briefing }) {
  const rows = b.dataset ?? [['Research status', b.spec], ...(b.methodLabel ? [['Method', b.methodLabel]] : [])];
  return <section id="dataset" className={s.dataset} aria-labelledby="dataset-title">
    <div className={s.datasetHeading}><p className={s.eyebrow}>Study record</p><h2 id="dataset-title">The dataset, in context.</h2></div>
    <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {b.methodSummary && <p className={s.methodSummary}>{b.methodSummary}</p>}
  </section>;
}

export function BriefingPage({ b }: { b: Briefing }) {
  const pending = briefingStatus(b) === 'inprogress';
  const related = BRIEFINGS.find(study => study.slug !== b.slug && briefingStatus(study) === 'published');
  const Body = BODIES[b.slug];
  const toc = [
    { id: 'summary', label: pending ? 'Research question' : 'Key findings' },
    { id: 'dataset', label: 'Dataset at a glance' },
    ...(b.toc ?? []),
    ...(b.limitations?.length ? [{ id: 'scope-and-limits', label: 'Scope of these findings' }] : []),
    ...(b.evidenceLinks?.length ? [{ id: 'evidence', label: 'Evidence & references' }] : []),
  ];
  const citation = `${b.author ?? 'Stakeout Search Intelligence'}. ${b.title}.${b.published ? ` Published ${dateLabel(b.published)}.` : ' Research in progress.'} ${'https://www.stakeoutsearch.com' + studyHref(b)}`;

  return <div className={`mk ${s.publication}`}>
    <SiteHeader current="intelligence" />
    <main className={`${s.container} ${s.articleMain}`}>
      <article id="intelligence-study">
        <header className={s.articleHero}>
          <nav aria-label="Breadcrumb" className={s.breadcrumb}><Link href="/intelligence">Search Intelligence</Link><span aria-hidden="true">/</span><Link href={'/intelligence?category=' + b.category}>{categoryLabel(b.category)}</Link><span aria-hidden="true">/</span><span>{b.id}</span></nav>
          <div className={s.articleKicker}><span className={s.studyId}>{b.id}</span><span>{b.methodLabel ?? categoryLabel(b.category)}</span>{pending && <span className={s.pendingBadge}>In progress</span>}</div>
          <h1>{b.title}</h1>
          <p className={s.standfirst}>{b.standfirst ?? b.question}</p>
          <div className={s.byline}><span>{b.author ?? 'Stakeout Search Intelligence'}</span>{b.published && <time dateTime={b.published}>Published {dateLabel(b.published)}</time>}{b.readMinutes && <span>About {b.readMinutes} min read</span>}</div>
          <p className={s.articleSample}>{b.sampleLabel ?? b.spec}</p>
        </header>

        <div className={`${s.articleLayout} ${b.wide ? s.wideArticle : ''}`}>
          <IntelligenceReader toc={toc} articleId="intelligence-study" canonical={'https://www.stakeoutsearch.com' + studyHref(b)} citation={citation} />
          <div className={s.articleContent}>
            <section id="summary" className={s.summary} aria-labelledby="summary-title">
              <p className={s.eyebrow}>{pending ? 'The research question' : 'The findings, first'}</p>
              <h2 id="summary-title">{pending ? 'What this study will examine.' : 'What the data showed.'}</h2>
              {b.verdict?.length ? <ol>{b.verdict.map((verdict, i) => <li key={verdict}><span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><p>{verdict}</p></li>)}</ol> : <p className={s.summaryQuestion}>{b.keyFinding ?? b.question}</p>}
            </section>
            <DatasetCard b={b} />

            {b.youtube && <figure className={s.walkthrough}><iframe src={'https://www.youtube-nocookie.com/embed/' + b.youtube} title={b.title + ': walkthrough'} allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen loading="lazy" /><figcaption>A walkthrough of the study and its evidence.</figcaption></figure>}

            {pending ? <section className={s.pendingNotice}><span className={s.pendingBadge}>Dataset being compiled</span><h2>The question is open.</h2><p>The findings, figures, and evidence will be published here once the dataset is counted. This page describes the research question; it does not report a result.</p><Link href="/intelligence" className={s.outlineLink}>Read published research</Link></section> : <div className={s.body}>{Body ? <Body /> : b.external ? <p><a href={studyHref(b)}>Open the full study and its evidence.</a></p> : b.sections?.map(section => <section key={section.heading}><h2>{section.heading}</h2>{section.paragraphs.map(text => <p key={text.slice(0, 80)}>{text}</p>)}</section>)}</div>}

            {Boolean(b.limitations?.length) && <section id="scope-and-limits" className={s.limitations} aria-labelledby="limits-title"><p className={s.eyebrow}>Interpret with care</p><h2 id="limits-title">The scope of these findings.</h2><ul>{b.limitations!.map(limit => <li key={limit}>{limit}</li>)}</ul></section>}
            {Boolean(b.evidenceLinks?.length) && <section id="evidence" className={s.evidenceLinks} aria-labelledby="evidence-title"><p className={s.eyebrow}>Keep investigating</p><h2 id="evidence-title">Evidence & references.</h2><ol>{b.evidenceLinks!.map((link, i) => <li key={link.href}><span>{String(i + 1).padStart(2, '0')}</span><div><a href={link.href}>{link.label}</a>{link.description && <p>{link.description}</p>}</div></li>)}</ol></section>}
          </div>
        </div>
      </article>

      {related && <section className={s.relatedResearch} aria-labelledby="related-heading"><div className={s.sectionHeading}><div><p className={s.eyebrow}>Continue the investigation</p><h2 id="related-heading">Another published study.</h2></div></div><PublishedStudyCard b={related} /></section>}
      <aside className={s.secondaryCta} aria-label="Stakeout services"><div><p className={s.eyebrow}>From research to your work</p><h2>Put the questions to work in your market.</h2><p>Stakeout Office brings seven specialist workflows to saved scans, connected listings and authorized Google reporting sources. Explore agency partner fulfillment, or see the Test Lab’s three-month prepay offer with Office beta access and current enrollment details.</p></div><div className={s.actions}><Link href="/services" className={s.outlineLink}>Partner fulfillment</Link><Link href={TEST_LAB_PATH + '#options'} className={s.textLink}>Test Lab + Office beta</Link></div></aside>
    </main>
    <SiteFooter />
  </div>;
}
