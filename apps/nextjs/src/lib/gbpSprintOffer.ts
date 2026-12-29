export type Pack = { count: number; cents: number };

export const sprintPacks: Pack[] = [
  { count: 1, cents: 49700 },
  { count: 5, cents: 199700 },
  { count: 10, cents: 349700 },
  { count: 25, cents: 750000 },
];

export function sprintPack(value: unknown) {
  return sprintPacks.find(p => value === p.count || value === String(p.count));
}

export function price(cents: number) {
  return '$' + (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
  });
}

export const sprintGuarantee = "14-Day Measurable Lift Guarantee: If an apples-to-apples Stakeout mobile scan doesn't show measurable lift in Local Top 3 or AI Overview visibility within 14 days of completed edits, we refund 100% of that GBP sprint—provided the listing is verified with 10+ reviews, free of active suspensions, and untouched by other editors during the 14-day test window.";

export const sprintPages = 'You get one city hub and one linked page for each of the 3–5 core services you list on your intake form. We deliver 4–6 complete HTML files that mirror your optimized Google Business Profile, ready for you or your developer to publish.';
