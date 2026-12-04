/**
 * The Stakeout Test Lab: one page, one ladder. Every option is a prepaid Stakeout plan with the lab
 * attached. Free of the database, so the page and tests can read it.
 */
export const LAB = {
  name: 'Stakeout Test Lab',
  cohort: 1,
  /** Cohort 01's founding seats, and how many were spoken for before the page opened. */
  foundingSeats: 12,
  foundingTaken: 8,
  /** The doors close: Monday 7 December 2026, 11:59 PM Eastern. */
  closes: '2026-12-07T23:59:59-05:00',
  closesLabel: 'Monday, December 7 at 11:59 PM Eastern',
} as const;

export type LabTier = 'partner' | 'max' | 'principal';

export type LabOption = {
  key: LabTier;
  name: string;
  cents: number;
  /** The Stakeout plan the price prepays, and for how long. */
  plan: string;
  months: number;
  /** What that plan costs month by month over the same time. */
  planValueCents: number;
  line: string;
  includes: string[];
  /** Seats, where the option takes the founder's own time. */
  cap?: number;
};

const LAB_CORE = [
  'A live session every two weeks for three months (six), with teardowns of members’ campaigns',
  'A vote on every new test the lab runs',
  'The private side of Stakeout Intelligence: every lab test, its results and the raw telemetry',
  'Try It First: Apple Maps, Gemini and voice search scans, opening to members from Monday',
  'Private testing on the lab’s own device pool',
  'Every session recorded',
];

export const LAB_OPTIONS: LabOption[] = [
  {
    key: 'partner',
    name: 'Partner',
    cents: 79700,
    plan: 'Agency',
    months: 3,
    planValueCents: 3 * 19700,
    line: 'Three months of the Agency plan, prepaid, with the lab attached.',
    includes: ['The $197-a-month Agency plan for three months', ...LAB_CORE, 'The Green Grids, Dead Webinar course', 'Founding price lock and the Lab Partner badge'],
  },
  {
    key: 'max',
    name: 'Partner Max',
    cents: 149700,
    plan: 'Agency Max',
    months: 3,
    planValueCents: 3 * 49700,
    line: 'Three months of Agency Max, prepaid, for agencies with a large portfolio.',
    includes: ['The $497-a-month Agency Max plan for three months', 'Everything in Partner', 'A test run on one of your own clients each month', 'A second seat for a teammate'],
  },
  {
    key: 'principal',
    name: 'Principal',
    cents: 197000,
    plan: 'Agency',
    months: 12,
    planValueCents: 12 * 19700,
    line: 'A full year of the Agency plan at the yearly price, with the lab and a private setup.',
    includes: ['The Agency plan for twelve months (two months free)', 'Everything in Partner', 'A private campaign and grid setup call with Brock', 'A test run on one of your own clients each month'],
    cap: 3,
  },
];

export const labOption = (k: unknown) => LAB_OPTIONS.find((o) => o.key === k) ?? null;
export const labOpen = (nowMs = Date.now()) => nowMs < Date.parse(LAB.closes);
export const usd = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', { maximumFractionDigits: cents % 100 ? 2 : 0 });
