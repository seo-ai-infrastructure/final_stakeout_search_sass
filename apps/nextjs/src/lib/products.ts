import { ACCOUNT_PLANS, yearCents, type AccountPlan } from '@stakeout/core/gbpPlans';

/**
 * One page per item sold through Google Merchant Center: a single title, a single fixed price and a
 * buy button, with no monthly/yearly switch. The price comes from the plan list the checkout uses.
 */
export type Product = { slug: string; plan: AccountPlan; title: string; cents: number; image: string; imageAlt: string };
const shot: Record<AccountPlan, [string, string]> = {
  P_SCOUT: ['/home/report-point-inspector.jpg', 'A scan point opened in Stakeout Search: the page a real phone saw at that spot'],
  P_AGENCY: ['/home/report-leaderboard.jpg', 'The competitor leaderboard from a Stakeout Search scan'],
  P_SCALE: ['/home/report-ai-overview-map.jpg', 'The AI Overview map from a Stakeout Search scan'],
  P_MAX: ['/home/report-ai-overview-coverage.jpg', 'AI Overview coverage across a Stakeout Search scan'],
};
const slugOf = (p: AccountPlan) => 'annual-' + ACCOUNT_PLANS[p].name.toLowerCase().replace(/\s+/g, '-') + '-license';
export const PRODUCTS: Product[] = (['P_SCOUT', 'P_AGENCY', 'P_SCALE', 'P_MAX'] as AccountPlan[]).map((plan) => ({
  slug: slugOf(plan), plan, title: `Stakeout Search ${ACCOUNT_PLANS[plan].name}: Annual License`, cents: yearCents(plan), image: shot[plan][0], imageAlt: shot[plan][1],
}));
export const productOf = (slug: string) => PRODUCTS.find((p) => p.slug === slug) ?? null;
