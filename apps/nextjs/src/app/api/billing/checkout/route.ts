import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { assertAccountOwner, getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { catalogFor } from '@/lib/billing';
import { stripe, stripeConfigured } from '@/lib/stripe';
import { activePlan, planPortal, settleIfDue } from '@/lib/creditSub';
import { accountPlanNow, boostOffer, catchUpPlanMonths } from '@/lib/gbpBilling';
import { walletOf } from '@/lib/briefStore';
import { PROSPECT_BRIEF_PACKS } from '@/lib/pricing';
import { canProspect } from '@/lib/prospectAccess';

/** What this account can buy, and whether checkout is switched on. */
export async function GET() {
  try {
    const u = await getAuthenticatedUser();
    await settleIfDue(u.id);
    await catchUpPlanMonths(u.id);
    const plan = await activePlan(u.id);
    const [accountPlan, wallet, boost] = await Promise.all([accountPlanNow(u.id), walletOf(u.id), boostOffer(u.id).catch(() => null)]);
    // boost: the plan's sessions left this month, whether the Boost is on sale, Boosts bought this month and what moving up one plan would cost instead.
    return Response.json({ packs: await catalogFor(u), ready: stripeConfigured(), plan: plan ? { ...plan, periodEnd: plan.periodEnd?.toISOString() ?? null } : null, accountPlan, briefs: wallet.left, boost });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Only a path on this site: where the buyer lands after paying or backing out. */
const safePath = (v: unknown) => (typeof v === 'string' && /^\/[A-Za-z0-9\-._~/?=&%]*$/.test(v) && !v.startsWith('//') ? v.split('?')[0] : '/scans');

/**
 * Starts a Stripe Checkout for one item of the price list (named by its key) and returns
 * the address of Stripe's payment page. The price comes from the price list here, never the browser.
 */
export async function POST(req: Request) {
  try {
    const u = await getAuthenticatedUser(),
      { item: key, credits, returnTo, portal, pocketEmail } = await req.json(),
      catalog = await catalogFor(u),
      // By its key; a page loaded before keys were sent names its points instead, which only counts when one item has that many.
      byCredits = catalog.filter((p) => p.credits === credits),
      // Prospect Brief packs are sold from the Prospects page, to the accounts prospecting is open to.
      item = typeof key === 'string' ? catalog.find((p) => p.key === key) ?? ((await canProspect(u)) ? PROSPECT_BRIEF_PACKS.find((p) => p.key === key) : undefined) : byCredits.length === 1 ? byCredits[0] : undefined;
    const origin = new URL(req.url).origin,
      back = origin + safePath(returnTo);
    // { portal: true }: Stripe's page for the plan's card, invoices and cancelling.
    if (portal === true) {
      await assertAccountOwner();
      return Response.json({ url: await planPortal(u.id, back) });
    }
    if (!item) throw new InputError('That is not available for this account.');
    if (safePath(returnTo) === '/pocket-test/audit') {
      await assertAccountOwner();
      if (pocketEmail !== u.email || item.key !== 'closer' || item.cents !== 1900 || item.credits !== 50 || item.briefs !== 1)
        throw new InputError('The account or offer changed. Reopen the audit and review your checkout.', 409);
    }
    const briefs = item.briefs ? ` and ${item.briefs === 1 ? '1 Revenue Report' : item.briefs + ' Revenue Reports'}` : '';
    const what = item.credits ? `${item.credits.toLocaleString('en-US')} phone sessions${briefs}${item.validityDays ? `, valid for ${item.validityDays} days` : ''}. 1 phone session = 1 real phone run at 1 grid point.` : item.blurb;
    const session = await stripe<{ id: string; url: string }>(
      '/checkout/sessions',
      'POST',
      {
        mode: 'payment',
        // A box on Stripe's page for a promotion code made in the Stripe dashboard.
        allow_promotion_codes: true,
        client_reference_id: u.id,
        customer_email: u.email,
        metadata: { userId: u.id, credits: item.credits, item: item.key },
        payment_intent_data: { description: `Stakeout ${item.name}${item.credits ? `: ${item.credits} phone sessions` : ''}`, metadata: { userId: u.id, credits: item.credits, item: item.key } },
        line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: item.cents, product_data: { name: `Stakeout Search · ${item.name}`, description: what, metadata: { item: item.key, points: String(item.credits), ...(item.validityDays ? { validity_days: String(item.validityDays) } : {}) } } } }],
        success_url: back + '?paid={CHECKOUT_SESSION_ID}',
        cancel_url: back + '?paid=cancelled',
      },
      randomUUID(),
    );
    await db.paymentOrder.create({ data: { id: session.id, userId: u.id, credits: item.credits, cents: item.cents, item: item.key } });
    return Response.json({ url: session.url });
  } catch (e) {
    return errorResponse(e);
  }
}
