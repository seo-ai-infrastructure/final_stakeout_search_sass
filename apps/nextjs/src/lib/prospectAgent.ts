import { InputError } from '@stakeout/core/grid';
import type { Tool } from '@stakeout/core/agentTools';
import { STATUSES, agentProspectBudget, getProspect, prospectLists, prospectOverview, unlock, updateProspect } from '@/lib/prospects';

/**
 * Prospecting for an account's AI agent: list a scan's prospects (free), unlock a Prospect Brief
 * (one each, within the monthly number the account lets its agents spend), and record what was done
 * with it. Stakeout sends no email: the agent drafts from the brief and sends through whatever mail
 * connector its person has, after they approve. Offered only to accounts prospecting is open to.
 */
const str = (description: string) => ({ type: 'string', description });
import { canProspect } from '@/lib/prospectAccess';
import { PIPELINE_FILTERS, type PipelineFilter } from '@/lib/prospectCore';
export const PROSPECT_TOOLS: Tool[] = [
  { name: 'list_scan_prospects', description: 'Businesses worth a pitch in one of this account’s own finished scans, from what the scan saw: free. Two lists: "contenders" average position 4 to 10; "spenders" were seen advertising but barely rank. Each has its average position, the points it was seen at, rating and reviews where recorded, and at how many points it ran Local Services Ads and Google Ads. A scan marked as a client’s returns nothing: its competitors are hidden from prospecting.', inputSchema: { type: 'object', properties: {
    scanId: str('The scan’s `id` from list_scans.'), list: { type: 'string', enum: ['contenders', 'spenders'], description: 'Default contenders.' },
    minReviews: { type: 'integer', minimum: 0, description: 'Leave out businesses with fewer reviews. One with no review count recorded (seen only in ads) is always kept.' },
    ads: { type: 'string', enum: ['any', 'local_services', 'google', 'either'], description: 'Only businesses seen running that kind of ad. Default any (no filter).' },
    hideChains: { type: 'boolean', description: 'Leave out national chains and anything the account tagged as one. Default false.' },
  }, required: ['scanId'] } },
  { name: 'unlock_prospect_brief', description: 'Unlocks one prospect from list_scan_prospects: uses 1 Prospect Brief the first time, and nothing when it is already unlocked. Answers with the brief: where it ranks, its ads, a modeled 90-day range (estimates, never a promise), a link to a page about that business alone, and a draft message. The business’s website is found from its Google listing (or taken from `website`) and its pages read: `contact` holds any emails found on the site (own domain first; none are guessed), a contact page, Facebook, Instagram and phone, and `rootDomain` is the bare domain for an email finder or verifier to search when no email was found. `activity` says how many times the brief’s link has been opened, scrolled to the end, and had a recording played, with the latest times (visits, not people): call this again on an unlocked prospect to check before a follow-up. Stops at the number of Prospect Briefs this account lets its agents spend a month.', inputSchema: { type: 'object', properties: {
    scanId: str('The scan’s `id`.'), prospect: str('The prospect’s `key` from list_scan_prospects.'), website: str('The prospect’s website, if known, to check it. Optional.'),
  }, required: ['scanId', 'prospect'] } },
  { name: 'update_prospect_status', description: 'Records what happened with an unlocked prospect: its status (unlocked, contacted, replied, won, skip) and a note, e.g. who was emailed and when. Free. Mark a prospect contacted only after the message has actually gone.', inputSchema: { type: 'object', properties: {
    id: str('The prospect’s `id` from unlock_prospect_brief.'), status: { type: 'string', enum: STATUSES }, notes: str('Replaces the prospect’s notes. Up to 4,000 characters.'),
  }, required: ['id'] } },
  { name: 'get_prospecting_pipeline', description: 'Every prospect this account has unlocked, across all its scans, with its status and what its brief link has seen: times opened, whether a recording was played, and the latest activity (visits, not people). Free. Use `filter` for a call sheet: "hot" is opened or watched with no reply yet; "watched" played a recording; "not_sent" is unlocked and not yet contacted; "contacted" and "replied" follow the status set on each prospect. Also returns the totals.', inputSchema: { type: 'object', properties: {
    filter: { type: 'string', enum: [...PIPELINE_FILTERS], description: 'Default all.' },
  } } },
];
export const PROSPECT_WRITES = new Set(['unlock_prospect_brief', 'update_prospect_status']);
export const isProspectTool = (name: string) => PROSPECT_TOOLS.some((t) => t.name === name);
export const PROSPECT_PLAYBOOK = {
  name: 'scan_to_inbox', title: 'Scan to inbox', description: 'Pick prospects from a scan, unlock their briefs, and draft the emails for your approval.',
  text: 'Using Stakeout, find me prospects in my scan for {business}. (1) list_scans to find it, then list_scan_prospects for both lists, leaving out national chains. (2) Show me the best few with why: position, reviews, and whether they run Local Services Ads or Google Ads. (3) For the ones I pick, call unlock_prospect_brief (each uses 1 Prospect Brief; tell me how many are left this month before you start). (4) If I have a mail connector, check whether I have written to that business before, then draft an email to each from its brief, keeping every figure as the estimate it is, and show me each draft. Send only the ones I approve, one at a time. (5) After each one is sent, call update_prospect_status with "contacted" and a note of who it went to and when. Never mark one contacted that was not sent.',
};

const s = (v: unknown) => (typeof v === 'string' ? v : '');
type User = { id: string; role: string };

export function prospectSummary(name: string, a: Record<string, unknown>, out: unknown): string | null {
  const o = (out && typeof out === 'object' ? out : {}) as { charged?: boolean; prospect?: { name?: string }; name?: string };
  if (name === 'unlock_prospect_brief') return (o.charged ? 'Unlocked a Prospect Brief for ' : 'Opened the brief for ') + (o.prospect?.name ?? 'a prospect');
  if (name === 'update_prospect_status') return 'Set a prospect to ' + (s(a.status) || 'the same status') + (o.name ? ': ' + o.name : '');
  return null;
}

export async function runProspectTool(u: User, name: string, a: Record<string, unknown>): Promise<unknown> {
  if (!(await canProspect(u))) throw new InputError('Prospecting is not open on this account yet.', 403);
  if (name === 'list_scan_prospects') {
    const l = await prospectLists(u, s(a.scanId));
    if (l.client) return { scan: l.scan, markedAsClient: true, prospects: [], note: 'This scan is marked as a client’s, so its competitors are hidden from prospecting. A person can change that on the Prospects page.' };
    const min = Math.max(0, Math.round(Number(a.minReviews)) || 0), ads = s(a.ads) || 'any';
    const rows = (a.list === 'spenders' ? l.spenders : l.contenders)
      .filter((r) => (r.reviews === null || r.reviews >= min) && (a.hideChains !== true || !r.chain) && (ads === 'any' || (ads === 'local_services' ? r.lsaPoints > 0 : ads === 'google' ? r.adPoints > 0 : r.lsaPoints + r.adPoints > 0)))
      .map((r) => ({ key: r.key, name: r.name, averagePosition: r.averagePosition, seenAtPoints: r.points, pointsInTop3: r.inTop3, rating: r.rating, reviews: r.reviews, localServicesAdPoints: r.lsaPoints, googleAdPoints: r.adPoints, chain: r.chain, status: r.status, ...(r.prospectId ? { id: r.prospectId } : {}) }));
    return { scan: l.scan, list: a.list === 'spenders' ? 'spenders' : 'contenders', prospects: rows, agentProspectBriefs: await agentProspectBudget(u.id) };
  }
  if (name === 'unlock_prospect_brief') {
    const got = await unlock(u, s(a.scanId), s(a.prospect), { agent: true });
    const p = s(a.website) && !got.prospect.website ? await updateProspect(u, got.prospect.id, { website: s(a.website) }) : got.prospect;
    return { charged: got.charged, prospect: p, agentProspectBriefs: await agentProspectBudget(u.id), sending: 'Stakeout sends nothing. Draft from this, send to an address in `contact.emails` through the person’s own mail connector after they approve, then call update_prospect_status. With no email there, look one up by `rootDomain` with an email-finder connector if the person has one, or give them the contact page, Facebook page and phone.' };
  }
  if (name === 'get_prospecting_pipeline') {
    const f = (PIPELINE_FILTERS as readonly string[]).includes(s(a.filter)) ? (s(a.filter) as PipelineFilter) : 'all';
    const o = await prospectOverview(u, { filter: f, pageSize: 100 });
    return { filter: f, totals: o.totals, pagination: o.pagination, prospects: o.prospects.map(({ scanId, updatedAt, hasEmail, ...p }) => ({ ...p, scan: scanId })), latest: o.recent.slice(0, 10).map((e) => ({ name: e.name, did: e.kind === 'play' ? 'played or opened a recording' : e.kind === 'read' ? 'loaded the end of the brief (approximate)' : 'opened the brief', at: e.at })), note: 'Up to 100 matching prospect records are shown; totals cover the full account. Opens and plays count recorded activity on the brief’s link, not people. End-of-brief activity is approximate.' };
  }
  if (name === 'update_prospect_status') {
    if (!s(a.id)) throw new InputError('Give the prospect’s id.');
    if (a.status === undefined && a.notes === undefined) return getProspect(u, s(a.id));
    const p = await updateProspect(u, s(a.id), { ...(a.status !== undefined ? { status: a.status } : {}), ...(a.notes !== undefined ? { notes: a.notes } : {}) });
    return { id: p.id, name: p.name, status: p.status, notes: p.notes };
  }
  throw new InputError('Unknown tool.');
}
