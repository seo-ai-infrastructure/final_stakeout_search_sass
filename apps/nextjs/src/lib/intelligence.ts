/**
 * Stakeout Intelligence: one entry per briefing. Published bodies can be inline sections, a
 * custom React component, or a standalone static article. Entries without a body describe
 * work in progress; their research questions are not published findings.
 */
export type BriefingCategory = 'variance' | 'surface' | 'predictive';
export type BriefingStatus = 'published' | 'inprogress';

export const CATEGORIES: { key: BriefingCategory; label: string; soon?: boolean }[] = [
  { key: 'variance', label: 'Variance & Split-Tests' },
  { key: 'surface', label: 'Surface Audits' },
  { key: 'predictive', label: 'Predictive Models' },
];
export const categoryLabel = (k: BriefingCategory) => CATEGORIES.find((c) => c.key === k)?.label ?? k;

export type Briefing = {
  id: string;
  slug: string;
  category: BriefingCategory;
  title: string;
  /** Short display title; the full research title remains available on the article. */
  shortTitle?: string;
  /** Concise, source-grounded introduction for cards and search metadata. */
  standfirst?: string;
  /** Publishing organization or a named author only when attribution is established. */
  author?: string;
  /** Approximate reading time, including figures; never an observation from the dataset. */
  readMinutes?: number;
  methodLabel?: string;
  methodSummary?: string;
  sampleLabel?: string;
  /** A finding from the published study, with its relevant denominator. */
  keyFinding?: string;
  /** Existing section IDs, including sections in custom or standalone article bodies. */
  toc?: { id: string; label: string }[];
  evidenceLinks?: { label: string; href: string; description?: string }[];
  limitations?: string[];
  /** What the briefing sets out to test, in a sentence or two. */
  question: string;
  /** Shown beside the title in the index: the sample once it is counted, else its state. */
  spec: string;
  /** ISO date once published. */
  published?: string;
  /** YouTube id of the walk-through, once recorded. */
  youtube?: string;
  /** The dataset box: label and value pairs, once counted. */
  dataset?: [string, string][];
  /** The executive verdict: three short findings, once the data is in. */
  verdict?: string[];
  /** The whole briefing has an explicit Next route rendering public/intelligence/<slug>/index.html. */
  external?: boolean;
  /** The body is its own component (components/marketing/briefings), for a briefing with charts and tables. */
  custom?: boolean;
  /** Its figures need the full page width: the side card moves below the article. */
  wide?: boolean;
  /** The body: a heading and its paragraphs. */
  sections?: { heading: string; paragraphs: string[] }[];
};

export const BRIEFINGS: Briefing[] = [
  {
    id: 'SI-005',
    slug: 'local-ai-visibility',
    category: 'surface',
    title: 'Local AI Visibility: Business Inclusion, Display Order and Source Attribution',
    shortTitle: 'Local AI visibility: inclusion, order and attribution',
    standfirst: 'A descriptive analysis of 69 majority-AIO scans. Among 459 target-business card appearances, 325 (70.8%) had an explicitly absent own-website citation record; 39 remained unverified.',
    author: 'Stakeout Search Intelligence',
    readMinutes: 20,
    methodLabel: 'Retrospective descriptive archive analysis',
    methodSummary: 'Mobile Chrome scans qualified when AI Overviews appeared at more than half of completed pins and at least nine pins were completed. Business-card inclusion, display order, prose naming, website attribution and local placement are measured separately.',
    sampleLabel: '69 primary scans · 1,782 completed captures · 1,650 AI Overviews',
    keyFinding: '325 of 459 target-business card appearances (70.8%) had an explicitly absent own-website citation record. Another 95 had a verified citation and 39 remained unverified.',
    toc: [
      { id: 'abstract', label: 'Abstract' },
      { id: 'methods', label: 'Methods & analytical subsets' },
      { id: 'results', label: 'Results' },
      { id: 'discussion', label: 'Measurement implications' },
      { id: 'limitations', label: 'Limitations' },
      { id: 'data-references', label: 'Evidence & references' },
    ],
    evidenceLinks: [
      { label: 'Inspect the study methods', href: '/intelligence/local-ai-visibility#methods', description: 'Eligibility, analytical subsets, missingness and descriptive sensitivity analyses.' },
      { label: 'Read the evidence and references', href: '/intelligence/local-ai-visibility#data-references', description: 'Data availability and the primary sources supporting the study context.' },
    ],
    question: 'How do business-card inclusion, displayed order, prose mentions, own-website citations and conventional local placement relate within archived mobile Google AI Overviews?',
    spec: 'N = 69 primary scans · 1,782 completed captures · 1,650 AI Overviews',
    published: '2026-12-10',
    external: true,
    dataset: [
      ['Primary scans', '69'],
      ['Completed captures', '1,782'],
      ['AI Overview observations', '1,650'],
      ['Readable business rosters', '973 from 41 scans'],
      ['Parsed target-presence captures', '1,047 from 47 scans'],
    ],
  },
  {
    id: 'SI-001',
    slug: 'aio-position-zero',
    category: 'surface',
    title: 'AIO Position Zero: Who gets named before the cards?',
    shortTitle: 'Who gets named before the cards?',
    standfirst: 'An audit of 1,794 archived captures across nine industries. Of 889 known Chrome AI Overview openings, 319 named a business.',
    author: 'Stakeout Search Intelligence',
    readMinutes: 12,
    methodLabel: 'Archived mobile search audit',
    methodSummary: 'A fixed archive of mobile search captures, corrected opening transcripts, screenshots and original recordings. Chrome AI Overview outcomes are counted separately from Maps captures.',
    sampleLabel: '1,794 captures · 149 scans · 9 industries',
    keyFinding: '319 of 889 known Chrome AI Overview openings named a business (35.9%). The observed card order alone did not explain which business appeared in the opening.',
    toc: [
      { id: 'verdict', label: 'Executive verdict' },
      { id: 'population', label: 'Population & denominators' },
      { id: 'receipt', label: 'Explore the recorded grid' },
      { id: 'comparison', label: 'Same-location comparison' },
      { id: 'gallery', label: 'Capture gallery' },
      { id: 'pool', label: 'The business pool' },
      { id: 'sources-pool', label: 'Sources & report flags' },
      { id: 'playbook', label: 'Practical implications' },
      { id: 'method', label: 'Method & provenance' },
    ],
    evidenceLinks: [
      { label: 'Explore the archived grid', href: '/intelligence/aio-position-zero#receipt', description: 'Recorded locations, opening text and available capture evidence.' },
      { label: 'Inspect the evidence ledger', href: '/intelligence/aio-position-zero#sources', description: 'Original recordings, source reports and the briefing evidence JSON.' },
    ],
    limitations: [
      'The known-opening denominator is 889; seven of the 896 observed Chrome AI Overviews have a missing opening outcome.',
      'These observational comparisons do not establish Google’s internal selection rule or a causal effect on leads.',
      'Hardware model, Android version, 5G mode, account state and execution order were not established consistently across the archive.',
      'Phone-only additions were not re-audited for this briefing.',
    ],
    question: '1,794 completed captures. Nine industries. The same question: who gets introduced before the business cards? Explore the grids, read the opening, and inspect what the phone actually showed.',
    spec: 'N = 1,794 captures · 149 scans · 9 industries',
    published: '2026-12-04',
    external: true,
  },
  {
    id: 'SI-004',
    slug: 'huntington-call-click-forecast',
    category: 'predictive',
    title: '20.97 Forecast, 21 Recorded... And Dead Wrong: How Error Cancellation Hides Weekly Variance in Local Lead Models',
    shortTitle: 'Local call-click forecasts: a close total hid large weekly misses',
    standfirst: 'One law office, 63 target weeks and 16 test weeks. A three-source model forecast 20.97 call clicks against 21 recorded, while a plain historical average had the lowest weekly error.',
    author: 'Stakeout Search Intelligence',
    readMinutes: 7,
    methodLabel: 'Walk-forward forecasting study',
    methodSummary: 'Regularized Poisson models were tested chronologically against naive baselines using Google Business Profile, Search Console and GA4. A separate 25-point mobile scan supplies visibility context, not call attribution.',
    sampleLabel: '63 target weeks · 16 tested · 1 office',
    keyFinding: 'The three-source model’s weekly mean absolute error was 1.12 call clicks. The average of eligible earlier weeks performed better at 1.04, despite the model’s near-exact 16-week total.',
    toc: [
      { id: 'forecast-data', label: 'Data & forecast setup' },
      { id: 'forecast-benchmarks', label: 'Compare the benchmarks' },
      { id: 'forecast-weekly-error', label: 'Where the weekly misses hide' },
      { id: 'forecast-grid', label: 'What the map grid adds' },
      { id: 'forecast-reporting', label: 'The client report' },
      { id: 'forecast-method', label: 'Method & limitations' },
    ],
    evidenceLinks: [
      { label: 'Compare all four forecast methods', href: '/intelligence/huntington-call-click-forecast#forecast-benchmarks', description: 'Totals, mean absolute error and root mean squared error over the same 16 weeks.' },
      { label: 'Review the test method', href: '/intelligence/huntington-call-click-forecast#forecast-method', description: 'Source windows, chronological cutoffs, regularization and limits of this one-office test.' },
      { label: 'Google Business Profile metric definitions', href: 'https://support.google.com/business/answer/9918094', description: 'What the platform’s views, website clicks and call-click metrics represent.' },
    ],
    limitations: [
      'Sixteen test weeks at one low-volume office do not establish a general forecasting advantage.',
      'Call clicks are taps on the profile’s phone button; answered calls, consultations and signed cases require separate intake records.',
      'The historical test was reconstructed from data retrieved on December 4, 2026; those figures may differ from the data available at the original forecast cutoffs.',
      'The map captures cannot attribute a call click to a particular location, query or AI answer.',
    ],
    question: 'Out-of-sample evaluation of L2-regularized Poisson regression against naive baselines, across 63 weeks of Google Business Profile, Search Console and GA4 data for one law office.',
    spec: 'N = 63 target weeks · 16 tested · one office',
    published: '2026-12-04',
    custom: true,
    wide: true,
    dataset: [
      ['Office', 'Huntington, New York (one location)'],
      ['Profile history', '540 days · June 11, 2025 to December 2, 2026'],
      ['Sources', 'Google Business Profile · Search Console · GA4'],
      ['Target weeks', '63 in all · the last 16 tested'],
      ['Model', 'Regularized Poisson regression'],
      ['Scored by', 'Mean absolute error, in clicks per week'],
    ],
    verdict: [
      'Across 16 weeks the three-source model forecast 20.97 call clicks. Google recorded 21.',
      'It missed the busiest week (1.52 forecast, 6 recorded) and forecast 4.76 clicks across four October weeks that recorded none.',
      'The plain average of earlier weeks had the smallest weekly miss, 1.04 clicks. Adding Search Console and GA4 to the profile model did not improve it.',
    ],
  },
  {
    id: 'SI-002',
    slug: 'mobile-ai-overview-trigger-rates',
    category: 'surface',
    title: 'Mobile AI Overview Trigger Rates Across High-Ticket Legal and Home Service Corridors',
    shortTitle: 'When do mobile AI Overviews appear?',
    standfirst: 'A planned comparison of AI Overview occurrence across legal and home-service searches. The dataset is being compiled; no findings are published yet.',
    methodLabel: 'Surface audit in preparation',
    sampleLabel: 'Dataset being compiled',
    question:
      'How often does a local keyword produce an AI Overview on a phone, and how much does that change between legal and home service searches? Counted from mobile Chrome captures, by vertical.',
    spec: 'Dataset being compiled',
  },
  {
    id: 'SI-003',
    slug: 'canary-in-the-grid-aio-variance',
    category: 'variance',
    title: 'Canary in the Grid: Are 1-to-3 Pin AI Overviews Google Split-Tests or Ranking Signals?',
    shortTitle: 'Why do AI Overviews appear at only a few pins?',
    standfirst: 'A planned re-test of grids where AI Overviews appear at only one to three points. The study will examine observed variation without assuming its cause.',
    methodLabel: 'Repeat-scan study in preparation',
    sampleLabel: 'Dataset being compiled',
    question:
      'When a keyword shows an AI Overview at only one to three points of a grid, is Google testing, or does it say something about the business? This briefing sorts every tracked grid by how many of its points showed an AI Overview, and follows the one-to-three point grids on re-test.',
    spec: 'Dataset being compiled',
  },
];

export const briefingBySlug = (slug: string) => BRIEFINGS.find((b) => b.slug === slug) ?? null;
export const isPlaceholder = (b: Briefing) => !b.sections?.length && !b.custom && !b.external;
export const briefingStatus = (b: Briefing): BriefingStatus => isPlaceholder(b) ? 'inprogress' : 'published';

/** The Stakeout Test Lab's page: the offer, the options and the checkout live there. */
export const TEST_LAB_PATH = '/lab';
