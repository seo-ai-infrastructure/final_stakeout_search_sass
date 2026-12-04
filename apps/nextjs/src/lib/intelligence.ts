/**
 * Stakeout Intelligence: the briefings at /intelligence. One entry per briefing. A briefing with
 * no `sections` is a placeholder: its page says what is being tested and that the full briefing is
 * being written. Nothing here is a finding until its numbers come from the scan data.
 */
export type BriefingCategory = 'variance' | 'surface' | 'predictive';

export const CATEGORIES: { key: BriefingCategory; label: string; soon?: boolean }[] = [
  { key: 'variance', label: 'Variance & Split-Tests' },
  { key: 'surface', label: 'Surface Audits' },
  { key: 'predictive', label: 'Predictive Models', soon: true },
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
  /** The body: a heading and its paragraphs. */
  sections?: { heading: string; paragraphs: string[] }[];
};

export const BRIEFINGS: Briefing[] = [
  {
    id: 'SI-001',
    slug: 'canary-in-the-grid-aio-variance',
    category: 'variance',
    title: 'Canary in the Grid: Are 1-to-3 Pin AI Overviews Google Split-Tests or Ranking Signals?',
    question:
      'When a keyword shows an AI Overview at only one to three points of a grid, is Google testing, or does it say something about the business? This briefing sorts every tracked grid by how many of its points showed an AI Overview, and follows the one-to-three point grids on re-test.',
    spec: 'Dataset being compiled',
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
    slug: 'cited-from-the-top-of-the-pyramid',
    category: 'surface',
    title: 'Cited From the Top of the Pyramid: Getting a Business and Its Phone Number Linked in the AI Overview',
    question:
      'What does it take for an AI Overview to name a business, link it, and show its phone number? The changes made, what the phones showed before and after, and the order to do it in.',
    spec: 'Test in progress',
  },
];

export const briefingBySlug = (slug: string) => BRIEFINGS.find((b) => b.slug === slug) ?? null;
export const isPlaceholder = (b: Briefing) => !b.sections?.length;

/** The Stakeout Test Lab: a three-month operator group with private testing and its own device pool. The $197 Agency plan is included for the three months. */
/**
 * Sold in cohorts of 12, each with its own device pool. `left` is the open cohort's free seats, set
 * by hand (4 of 12 on 4 Dec 2026). A full cohort never stops anyone applying: the next one opens.
 */
export const TEST_LAB = { price: '$597', months: 3, cohort: 1, seats: 12, left: 4, apply: 'mailto:support@stakeoutsearch.com?subject=R%26D%20Test%20Lab%20application' };
