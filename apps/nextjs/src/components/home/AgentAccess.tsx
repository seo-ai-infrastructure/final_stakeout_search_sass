import type { ReactNode } from 'react';
import { ArrowRight, Check, Smartphone } from 'lucide-react';
import { ACCOUNT_PLANS, PLANS, type AccountPlan } from '@stakeout/core/gbpPlans';
import { CLOSER } from '@/lib/pricing';
import { HREF } from '../marketing/links';

const n = (x: number) => x.toLocaleString('en-US');
const usd0 = (cents: number) => '$' + Math.round(cents / 100);
/** The listing add-on's price, and what it drops to with more listings (every listing gets the lower price). */
const LISTING = PLANS.LISTING;
const BREAKS = LISTING.tiers.slice(1).map((t, i) => `${usd0(t.cents)} each with ${(LISTING.tiers[i].upTo ?? 0) + 1} or more`);
const price = (k: AccountPlan) => '$' + Math.round(ACCOUNT_PLANS[k].tiers[0].cents / 100);
const who = (k: AccountPlan) => { const p = ACCOUNT_PLANS[k]; return p.seats === null ? 'unlimited seats and businesses' : `${p.seats} seat${p.seats === 1 ? '' : 's'}, ${p.locations} businesses a month`; };
const grids = (k: AccountPlan) => `${n(ACCOUNT_PLANS[k].points)} phone sessions (${n(ACCOUNT_PLANS[k].points / 25)} full 5×5 grids)`;
const GSC = 'Search Console by search and page: see two pages competing for one search';
const GA = 'Analytics: visits and leads from ChatGPT, Perplexity and other AI assistants';
const ALL = 'Everything in Free connect, plus every scan';
const RUN = 'Run and repeat 5G scans from chat';

const TIERS = [
  { name: 'Free connect', price: '$0', has: 'Search Console and Analytics, connected once', chat: [GSC, GA], note: 'Scans start once the account has phone sessions.' },
  { name: 'Live 5G Proof Pack', price: usd0(CLOSER.cents) + ' once', has: 'Two 5×5 grids (50 phone sessions) and 1 brief', chat: [ALL, 'Run scans with the pack’s sessions'] },
  { name: 'Scout', price: price('P_SCOUT') + '/mo', has: `${grids('P_SCOUT')}, ${who('P_SCOUT')}`, chat: [ALL, RUN] },
  { name: 'Agency', price: price('P_AGENCY') + '/mo', has: `${grids('P_AGENCY')}, white label, embeds, ${who('P_AGENCY')}`, chat: [ALL, RUN], popular: true },
  { name: 'Scale / Agency Max', price: `${price('P_SCALE')} / ${price('P_MAX')}/mo`, has: `${n(ACCOUNT_PLANS.P_SCALE.points)} / ${n(ACCOUNT_PLANS.P_MAX.points)} phone sessions (${n(ACCOUNT_PLANS.P_SCALE.points / 25)} / ${n(ACCOUNT_PLANS.P_MAX.points / 25)} full 5×5 grids), priority queue, webhooks`, chat: [ALL, RUN, 'A webhook when a scan finishes'] },
];

/**
 * With the plans: what Claude and ChatGPT can do on each, and what the per-listing add-on unlocks.
 * `pocket`: the $1 Pocket Test's button, when the test is on (a button that opens its panel, or a link to its page).
 */
export function AgentAccess({ pocket }: { pocket?: ReactNode }) {
  return (
    <section id="agent-access" className="scroll-mt-16 py-16 lg:py-20 border-b border-[#1E2B38] bg-[#0B1119]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#FF8A4F]">MCP • Claude • ChatGPT • Included</span>
          <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-white">Claude &amp; ChatGPT Access on Every Plan.</h2>
          <p className="mt-3 text-slate-300 text-base sm:text-lg leading-relaxed">Search Console, Analytics and 5G scans from chat come with every plan. You pay per listing only when the agent works on a Google listing: reading it, editing it, posting for it.</p>
        </div>

        <div className="mt-8 rounded-2xl bg-[#090E14] border border-[#1E2B38] overflow-hidden">
          <div className="hidden md:grid grid-cols-[1.1fr_0.7fr_1.6fr_1.9fr] gap-4 px-6 py-3.5 border-b border-[#1E2B38] bg-[#111923] font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Plan</span><span>Price</span><span>What’s included</span><span className="text-emerald-300">In Claude and ChatGPT</span>
          </div>
          {TIERS.map((t) => (
            <div key={t.name} className="grid md:grid-cols-[1.1fr_0.7fr_1.6fr_1.9fr] gap-x-4 gap-y-1.5 px-5 md:px-6 py-4 border-b border-[#1E2B38] text-sm">
              <p className="font-semibold text-white flex flex-wrap items-center gap-2">{t.name}{t.popular && <span className="rounded bg-[#FF6A28]/15 border border-[#FF6A28]/40 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#FF8A4F]">Most popular</span>}</p>
              <p className="font-semibold text-slate-200">{t.price}</p>
              <p className="text-slate-400">{t.has}</p>
              <div>
                <ul className="space-y-1">{t.chat.map((c) => <li key={c} className="flex items-start gap-2 text-emerald-300"><Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />{c}</li>)}</ul>
                {t.note && <p className="mt-1.5 text-xs text-slate-500">{t.note}</p>}
              </div>
            </div>
          ))}
          <div className="grid md:grid-cols-[1.1fr_0.7fr_1.6fr_1.9fr] gap-x-4 gap-y-1.5 px-5 md:px-6 py-5 bg-[#FF6A28]/[0.06] text-sm">
            <p className="font-semibold text-white flex flex-wrap items-center gap-2">Listing add-on<span className="rounded bg-[#FF6A28] px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-white">Listing tools</span></p>
            <p className="font-semibold text-slate-200">+{usd0(LISTING.tiers[0].cents)} a listing/mo{BREAKS.length > 0 && <span className="mt-1 block text-xs font-normal text-slate-400">{BREAKS.join(', ')}</span>}</p>
            <p className="text-slate-300">Safe listing edits, posts to Google, Facebook and LinkedIn from one content calendar, review alerts and replies, the daily change watchdog, {n(LISTING.points)} more phone sessions ({n(LISTING.points / 25)} more 5×5 grids) and {LISTING.briefs} more brief</p>
            <div>
              <p className="flex items-start gap-2 font-medium text-[#FFB48A]"><Check className="w-4 h-4 text-[#FF8A4F] shrink-0 mt-0.5" aria-hidden="true" />The agent reads the listing (its details, its own calls and clicks, its reviews) and writes for you: description, hours, services, attributes, photos, booking links and review replies on Google, and a month of posts planned and scheduled to Google, Facebook and LinkedIn</p>
              <p className="mt-1.5 text-xs text-slate-400">Never the name, categories, phone, website or address. A reply to a review of three stars or fewer waits as a draft for you. One Facebook Page and one LinkedIn company page for each listing.</p>
            </div>
          </div>
        </div>

        {pocket && (
          <div className="mt-5 rounded-2xl bg-gradient-to-r from-[#1A120E] via-[#23150E] to-[#1A120E] border border-[#FF6A28]/30 px-5 md:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-start gap-3 text-sm text-slate-200"><Smartphone className="w-5 h-5 text-[#FF8A4F] shrink-0 mt-0.5" aria-hidden="true" /><span><strong className="text-white">Not ready for any of it? Start with the $1 Pocket Test.</strong> One live 5G search at your exact spot, on video. Matches the phone in your hand or your $1 back, and it comes off your first month.</span></p>
            {pocket}
          </div>
        )}

        <p className="mt-5"><a href={HREF.mcp} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#FF8A4F] hover:text-white transition-colors">How to connect Claude, ChatGPT or your own agent <ArrowRight className="w-4 h-4" aria-hidden="true" /></a></p>
      </div>
    </section>
  );
}
