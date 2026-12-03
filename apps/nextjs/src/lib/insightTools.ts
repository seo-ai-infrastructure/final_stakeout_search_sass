import type { Tool } from '@stakeout/core/agentTools';

/**
 * Three tools that do in one call what an agent otherwise pieces together from several: why the
 * business is not showing at one point, a month in review for a client, and a shortlist of
 * prospects from the account's own scans. All three only read, except find_prospects with
 * `unlock: true`, which spends Prospect Briefs.
 */
const str = (description: string) => ({ type: 'string', description });
const scanId = str('The scan’s `id` from list_scans.');

export const INSIGHT_TOOLS: Tool[] = [
  { name: 'explain_scan_point', description: 'Why the business ranks where it does at one point of a scan, from what the phone recorded there: where it was on the page, who was above it, whether one business took the whole screen, which ads ran above the results, whether Google gave an AI answer and whom it named and cited, and how far the point is from the business. Answers with the facts and a short list of reasons in plain words. Leave row and col out to get the point where the business did worst.', inputSchema: { type: 'object', properties: {
    scanId, row: { type: 'integer', minimum: 0, description: 'The point’s `row` from get_scan. Optional.' }, col: { type: 'integer', minimum: 0, description: 'The point’s `col` from get_scan. Optional.' },
  }, required: ['scanId'] } },
  { name: 'draft_client_report', description: 'Everything for a month-in-review report on one client, in one call: the latest finished scan against the scan of the same grid from about a month earlier (rank at each point before and after, points better and worse, top-three placements), the change in Google’s AI answers (how often one appeared and how often it named the business), new reviews when the listing is given, and the agency’s own brand name and colour to put on it. It gathers and compares; you write the report from it. Read-only.', inputSchema: { type: 'object', properties: {
    scanId: str('The scan to report on: its `id` from list_scans. Left out, the newest finished scan of `business` is used.'),
    business: str('The business name as scanned. Needed when scanId is left out.'),
    compareTo: str('The earlier scan to compare with: its `id`. Left out, the scan of the same grid closest to `days` earlier is used.'),
    days: { type: 'integer', minimum: 7, maximum: 120, description: 'How far back the "before" scan should be. Default 30.' },
    profile: str('The listing’s `profile` from list_listings, to include its reviews. Optional.'),
    location: str('The listing’s `id` from list_listings, to include its reviews. Optional.'),
    timezone: str('The client’s time zone by name, e.g. America/New_York. Default UTC.'),
  } } },
  { name: 'find_prospects', description: 'A shortlist of businesses worth pitching, from this account’s own finished scans: say the trade and the place ("plumber", "Tampa") and get the ones that rank badly there or pay for ads while barely ranking, best first. Free unless `unlock` is true: then one Prospect Brief is spent on each business not already unlocked (ask the person first), and each comes back with its brief to draft outreach from. When no scan of this account covers the trade and place, the answer says so and what scan would. Stakeout sends no email.', inputSchema: { type: 'object', properties: {
    keyword: str('The trade or search, e.g. "plumber". Matched against the keywords of the account’s scans.'),
    place: str('The town or state, e.g. "Tampa" or "FL". Matched against where the scans were run. Optional.'),
    count: { type: 'integer', minimum: 1, maximum: 10, description: 'How many to return. Default 5.' },
    minReviews: { type: 'integer', minimum: 0, description: 'Leave out businesses with fewer reviews. Optional.' },
    includeChains: { type: 'boolean', description: 'National chains are left out unless this is true.' },
    unlock: { type: 'boolean', description: 'Unlock a Prospect Brief for each (1 brief each, within the account’s monthly number for agents). Default false.' },
  }, required: ['keyword'] } },
];
export const isInsightTool = (name: string) => INSIGHT_TOOLS.some((t) => t.name === name);
/** find_prospects can spend briefs, so it is announced as a change. */
export const INSIGHT_WRITES = new Set(['find_prospects']);
