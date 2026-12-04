/**
 * The Stakeout Test Lab: open on every plan. Pay three months of any Stakeout plan up front and the
 * three-month mastermind and private mobile telemetry testing come with it. Free of the database, so the page and tests can read it.
 */
import { ACCOUNT_PLANS, type AccountPlan } from '@stakeout/core/gbpPlans';

export const LAB = {
  name: 'Stakeout Test Lab',
  cohort: 1,
  /** Cohort 01's founding seats, and how many were spoken for before the page opened. */
  foundingSeats: 12,
  foundingTaken: 8,
  /** The doors close: Monday 7 December 2026, 12:01 AM Eastern, so Sunday night. */
  closes: '2026-12-07T00:01:00-05:00',
  closesLabel: 'Monday, December 7 at 12:01 AM Eastern (Sunday night)',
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

/** What every member gets, whichever plan they prepay. */
export const LAB_CORE = [
  'The three-month mastermind: a live session every two weeks (six), with teardowns of members’ campaigns',
  'Private mobile telemetry testing on the lab’s own device pool',
  'A vote on every new test the lab runs',
  'The private side of Stakeout Intelligence: every lab test, its results and the raw telemetry',
  'Try It First: Apple Maps, Gemini and voice search scans, opening to members from Monday',
  'Every session recorded',
];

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
