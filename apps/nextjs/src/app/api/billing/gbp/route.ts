import { InputError } from '@stakeout/core/grid';
import { ACCOUNT_PLANS, LINES, isAccountPlan, isInterval, isPlan } from '@stakeout/core/gbpPlans';
import { assertAccountOwner, getAuthenticatedUser, teamSession } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { target } from '@/lib/gbpAdmin';
import { activate, addListings, billingSummary, catchUpPlanMonths, portalUrl, removeAddon, removeListing, setAccountPlan, setScoutSeats, type Pick } from '@/lib/gbpBilling';
import { stripeConfigured } from '@/lib/stripe';

export const maxDuration = 60;

/** GET /api/billing/gbp: the seats and their prices, and what this account pays for now. */
export async function GET() {
  try {
    const u = await getAuthenticatedUser();
    await catchUpPlanMonths(u.id);
    // A team member sees the plan but cannot change it: billing is the owner's.
    const team = await teamSession();
    return Response.json({ ready: stripeConfigured(), admin: u.role === 'ADMIN', plans: LINES, accountPlans: ACCOUNT_PLANS, teamMember: Boolean(team && !team.paused), ...(await billingSummary(u.id)) });
  } catch (e) {
    return errorResponse(e);
  }
}

/**
 * POST /api/billing/gbp
 *   { add: [{ profile, location, plan }] }  puts listings on Command or Dominator: { url } to Stripe's
 *                                           checkout the first time, { done } when they joined a running subscription
 *   { scout: n }                            sets the number of Scout seats (same answers)
 *   { plan: 'P_SCOUT' | 'P_AGENCY' | 'P_SCALE' | null, interval?: 'month' | 'year' }  the account plan: chosen
 *                                           (monthly or yearly at the first checkout), changed or taken off (same answers)
 *   { remove: location }                    takes one off (it works until the paid month ends)
 *   { confirm: sessionId }                  back from checkout: switch the listings on now
 *   { portal: true }                        { url } to Stripe's page for the card, invoices and cancelling
 * Prices come from the price list here, never from the browser.
 */
export async function POST(req: Request) {
  try {
    const u = await getAuthenticatedUser();
    const b = (await req.json()) as { add?: unknown; remove?: unknown; confirm?: unknown; portal?: unknown; addon?: unknown; scout?: unknown; plan?: unknown; interval?: unknown };
    // Plans, add-ons and the card are the owner's: a team member only finishes a checkout already paid.
    if (typeof b.confirm !== 'string') await assertAccountOwner();
    // { addon: true | false }: the AI agents add-on, on or off.
    // No longer sold (28 Nov 2026): agent access comes with every account. Taking it off still works for anyone who has it.
    if (b.addon === true) throw new InputError('The AI agents add-on is no longer sold: agent access now comes with every account.', 410);
    if (b.addon === false) { await removeAddon(u.id); return Response.json(await billingSummary(u.id)); }
    const origin = new URL(req.url).origin;
    if (typeof b.scout === 'number') return Response.json({ ...(await setScoutSeats(u, b.scout, origin)), ...(await billingSummary(u.id)) });
    if ('plan' in b) {
      if (b.plan !== null && !isAccountPlan(b.plan)) throw new InputError('Unknown plan.');
      if (b.interval !== undefined && !isInterval(b.interval)) throw new InputError('Choose monthly or yearly.');
      return Response.json({ ...(await setAccountPlan(u, b.plan, origin, b.interval)), ...(await billingSummary(u.id)) });
    }
    if (Array.isArray(b.add)) {
      const picks: Pick[] = b.add.map((x: { profile?: unknown; location?: unknown; plan?: unknown }) => {
        if (!isPlan(x?.plan)) throw new InputError('Unknown seat.');
        return { ...target(x.profile, x.location), plan: x.plan };
      });
      return Response.json({ ...(await addListings(u, picks, origin)), ...(await billingSummary(u.id)) });
    }
    if (typeof b.remove === 'string') {
      await removeListing(u.id, target('xxx', b.remove).location);
      return Response.json(await billingSummary(u.id));
    }
    if (typeof b.confirm === 'string' && /^cs_[A-Za-z0-9_]{10,200}$/.test(b.confirm)) {
      const { on, cents } = await activate(b.confirm, u.id);
      return Response.json({ on, cents, ...(await billingSummary(u.id)) });
    }
    if (b.portal === true) return Response.json({ url: await portalUrl(u.id, origin) });
    throw new InputError('Unknown request.');
  } catch (e) {
    return errorResponse(e);
  }
}
