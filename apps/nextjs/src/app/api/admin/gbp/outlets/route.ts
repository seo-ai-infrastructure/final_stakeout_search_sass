import { NextResponse } from 'next/server';
import { InputError } from '@stakeout/core/grid';
import { isExtraOutlet } from '@stakeout/core/outlets';
import { errorResponse } from '@/lib/api';
import { gate } from '@/lib/gbpAccess';
import { chooseOutlet, connectOutlet, disconnectOutlet, forgetOutlet, outletStrip, placementsOf, savedOutlets, savedTicksOff } from '@/lib/outlets';
import { rankChoices } from '@stakeout/core/outlets';

export const maxDuration = 30;

/**
 * The other outlets come with a listing on a paid plan (since 28 Nov 2026; admins only before that):
 * one Facebook Page and one LinkedIn company page for each listing. NEXT_PUBLIC_OUTLETS=off switches
 * them off for everyone.
 */
async function adminGate(profile: unknown, location: unknown) {
  const t = await gate(profile, location, 'manage');
  if (process.env.NEXT_PUBLIC_OUTLETS === 'off') throw new InputError('Posting to other networks is switched off just now.', 403);
  return t;
}
/** A person's own LinkedIn profile is for admins only: a customer's listing posts to a company page. */
const ownProfile = (t: { u: { role: string } }) => t.u.role === 'ADMIN';

/** GET /api/admin/gbp/outlets?profile=&location=: the listing's outlet strip (Facebook, LinkedIn). */
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const t = await adminGate(q.get('profile'), q.get('location'));
    const outlets = await outletStrip(t, ownProfile(t));
    // "Change": the Pages to choose from for an outlet that already has one chosen.
    const list = q.get('choices');
    if (isExtraOutlet(list)) {
      const saved = (await savedOutlets(t))[list];
      const row = outlets.find((o) => o.outlet === list);
      if (row && saved) {
        const all = await placementsOf(saved.profile).catch(() => null);
        const name = (await placementsOf(t.profile).catch(() => [])).find((x) => x.id === t.location)?.name ?? '';
        const pages = all && !ownProfile(t) ? all.filter((x) => x.id) : all;
        row.choices = pages && pages.length > 1 ? rankChoices(name, pages) : pages;
      }
    }
    return NextResponse.json({ outlets, off: await savedTicksOff(t) });
  } catch (e) {
    return errorResponse(e);
  }
}

/**
 * POST /api/admin/gbp/outlets { profile, location, outlet, action }:
 *  connect → { url } to sign in to that network;
 *  choose  → records { placement } (a Page id, or null for the person's own LinkedIn profile) for this listing;
 *  forget  → this listing stops posting there (the sign-in stays for other listings);
 *  disconnect → signs that network's login out of the account, for every listing under it.
 */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { profile?: unknown; location?: unknown; outlet?: unknown; action?: unknown; placement?: unknown };
    const t = await adminGate(b.profile, b.location);
    if (!isExtraOutlet(b.outlet)) throw new InputError('Unknown network.');
    if (b.action === 'connect') {
      const origin = new URL(req.url).origin;
      return NextResponse.json({ url: await connectOutlet(t, b.outlet, origin + '/profiles?outlet=' + b.outlet) });
    }
    if (b.action === 'choose') {
      const placement = typeof b.placement === 'string' && b.placement ? b.placement : null;
      if (!placement && !ownProfile(t)) throw new InputError(b.outlet === 'linkedin' ? 'Choose the company page for this business. Posting to a personal LinkedIn profile is not offered.' : 'Choose the Page for this business.');
      await chooseOutlet(t, b.outlet, placement);
    }
    else if (b.action === 'forget') await forgetOutlet(t, b.outlet);
    else if (b.action === 'disconnect') await disconnectOutlet(t, b.outlet);
    else throw new InputError('Unknown action.');
    return NextResponse.json({ outlets: await outletStrip(t, ownProfile(t)), off: await savedTicksOff(t) });
  } catch (e) {
    return errorResponse(e);
  }
}
