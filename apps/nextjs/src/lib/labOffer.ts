/**
 * The Stakeout Test Lab: open on every plan. Pay three months of any Stakeout plan up front and the
 * three-month mastermind, private mobile telemetry testing, and Office beta access come with it.
 * Free of the database, so the page and tests can read it.
 */
import { ACCOUNT_PLANS, type AccountPlan } from '@stakeout/core/gbpPlans';

export const LAB = {
  name: 'Stakeout Test Lab',
  cohort: 1,
  /** Cohort 01's founding seats, and how many were spoken for before the page opened. */
  foundingSeats: 12,
  foundingTaken: 8,
  /** Final enrollment day, including the Office beta bonus: December 7, 2026, Eastern. */
  closes: '2026-12-07T23:45:00-05:00',
  closesLabel: 'Monday, December 7 at 11:45 PM Eastern',
} as const;

export const LAB_OFFICE_BETA = {
  name: 'Stakeout Office beta access',
  cohort: '2026-12-07',
  opensLabel: 'this week, December 7–13',
  receiptTiming: 'the week of December 7, 2026',
  description: 'Stakeout Office beta access includes seven specialist workflows for visibility, GBP, reporting, data science, conversion, AI visibility, and Map & OneBox analysis. Use your existing account, shared client setup and authorized sources to create saved briefs with evidence attached. Beta invitation details arrive by email.',
  checkoutDescription: 'Test Lab bonuses and Stakeout Office beta access included. The limited beta opens the week of December 7, 2026; invitation details arrive by email.',
} as const;

export type LabTier = 'scout' | 'agency' | 'scale' | 'max';

export type LabOption = {
  key: LabTier;
  /** The Stakeout plan, by the name on the pricing page. */
  name: string;
  /** Three months of the plan, paid at once. The lab comes with it at no extra cost. */
  cents: number;
  plan: string;
  months: number;
  /** The plan's monthly price. */
  monthlyCents: number;
  planValueCents: number;
  line: string;
  includes: string[];
  /** Seats, only where an option is limited. */
  cap?: number;
};

/** Included free with every qualifying three-month prepayment. */
export const LAB_BENEFITS = [
  {
    id: 'office-beta',
    kicker: 'LIMITED BETA · SEVEN SPECIALIST WORKFLOWS',
    title: LAB_OFFICE_BETA.name,
    description: LAB_OFFICE_BETA.description,
  },
  {
    id: 'mastermind',
    kicker: 'THREE MONTHS · SIX LIVE SESSIONS',
    title: 'Three-month mastermind',
    description: 'Meet every two weeks to break down experiments, review member campaigns, and work through what the results mean for your clients.',
  },
  {
    id: 'vault',
    kicker: 'CASE STUDIES · RESULTS · EVIDENCE',
    title: 'Private Intelligence Vault',
    description: 'Go inside the research: case studies, lab results, and the mobile search evidence behind the findings.',
  },
  {
    id: 'device-pool',
    kicker: 'PRIVATE TESTING · REAL DEVICES',
    title: 'Private mobile testing',
    description: 'Use the Lab’s device pool for private mobile search experiments and inspect what the phones actually show.',
  },
  {
    id: 'experiments',
    kicker: 'YOUR IDEAS · YOUR VOTE',
    title: 'A vote on the experiments',
    description: 'Put your ideas on the testing board and vote on what we investigate next. We run the selected experiments and share what happened.',
  },
  {
    id: 'recordings',
    kicker: 'EVERY MASTERMIND SESSION',
    title: 'All session recordings',
    description: 'Every live mastermind session is recorded, so you can catch up on a session you missed or revisit the details.',
  },
  {
    id: 'early-access',
    kicker: 'TRY IT FIRST',
    title: 'First access to what’s next',
    description: 'Try predictive machine learning, Apple Maps, Gemini, and voice search features as they become available to Lab members.',
  },
] as const;

/** Research previews, offered as they become available during the Lab. */
export const LAB_TRY_FIRST = [
  {
    id: 'predictive-ml',
    kicker: 'PREDICTIVE MACHINE LEARNING',
    title: 'Explore what could happen next.',
    description: 'Get early access to predictive machine learning experiments as we develop and test the models.',
  },
  {
    id: 'apple-maps',
    kicker: 'APPLE MAPS',
    title: 'Look beyond Google.',
    description: 'Try new ways to inspect local visibility in Apple Maps as the scan features become available.',
  },
  {
    id: 'gemini',
    kicker: 'GEMINI',
    title: 'See the AI answer.',
    description: 'Explore how businesses appear in Gemini responses with early access to new testing features.',
  },
  {
    id: 'voice',
    kicker: 'VOICE SEARCH',
    title: 'Test what people ask aloud.',
    description: 'Help test voice search features and examine the responses returned on mobile devices.',
  },
] as const;

/** Plain-language summary for any other offer surfaces. */
export const LAB_CORE = LAB_BENEFITS.map((benefit) => `${benefit.title}: ${benefit.description}`);

/** Every Stakeout plan, prepaid for three months, at three times its monthly price on the pricing page. */
const PLANS: [LabTier, AccountPlan][] = [['scout', 'P_SCOUT'], ['agency', 'P_AGENCY'], ['scale', 'P_SCALE'], ['max', 'P_MAX']];
export const LAB_OPTIONS: LabOption[] = PLANS.map(([key, id]) => {
  const p = ACCOUNT_PLANS[id], monthly = p.tiers[0].cents;
  return {
    key, name: p.name, plan: p.name, months: 3, monthlyCents: monthly, cents: monthly * 3, planValueCents: monthly * 3, line: p.blurb,
    // A plan with no set number of locations or seats (Agency Max) just leaves that part out.
    includes: [[`${p.points.toLocaleString('en-US')} phone sessions a month`, p.locations ? `${p.locations} locations` : '', p.seats ? `${p.seats} ${p.seats === 1 ? 'seat' : 'seats'}` : ''].filter(Boolean).join(' · ')],
  };
});

export const labOption = (k: unknown) => LAB_OPTIONS.find((o) => o.key === k) ?? null;
export const labOpen = (nowMs = Date.now()) => nowMs < Date.parse(LAB.closes);
export const usd = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', { maximumFractionDigits: cents % 100 ? 2 : 0 });
