/**
 * Stakeout Intelligence: the briefings at /intelligence. One entry per briefing. A briefing with
 * no `sections` is a placeholder: its page says what is being tested and that the full briefing is
 * being written. Nothing here is a finding until its numbers come from the scan data.
 */
export type BriefingCategory = 'variance' | 'surface' | 'predictive';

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
  /** The whole briefing is a page of its own, served from public/intelligence/<slug>/ (see next.config.mjs). */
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
    id: 'SI-001',
    slug: 'aio-position-zero',
    category: 'surface',
    title: 'AIO Position Zero: Who gets named before the cards?',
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
    question:
      'How often does a local keyword produce an AI Overview on a phone, and how much does that change between legal and home service searches? Counted from mobile Chrome captures, by vertical.',
    spec: 'Dataset being compiled',
  },
  {
    id: 'SI-003',
    slug: 'canary-in-the-grid-aio-variance',
    category: 'variance',
    title: 'Canary in the Grid: Are 1-to-3 Pin AI Overviews Google Split-Tests or Ranking Signals?',
    question:
      'When a keyword shows an AI Overview at only one to three points of a grid, is Google testing, or does it say something about the business? This briefing sorts every tracked grid by how many of its points showed an AI Overview, and follows the one-to-three point grids on re-test.',
    spec: 'Dataset being compiled',
  },
];

export const briefingBySlug = (slug: string) => BRIEFINGS.find((b) => b.slug === slug) ?? null;
export const isPlaceholder = (b: Briefing) => !b.sections?.length && !b.custom;

/** The Stakeout Test Lab's page: the offer, the options and the checkout live there. */
export const TEST_LAB_PATH = '/lab';
