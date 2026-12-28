import type { Metadata } from 'next';
import { ArrowDown, Check, ChevronDown, ScanSearch, FilePenLine, MapPinned, ShieldCheck, LockKeyhole } from 'lucide-react';
import '@/components/marketing/siteFonts';
import { sprintPacks, price, sprintGuarantee } from '@/lib/gbpSprintOffer';
import Book from './Book';
import Scan from './Scan';
import './sprint.css';

const title = 'Google Business Profile Optimization by Brock Misner | Stakeout Search';
const description = 'Get your profile optimized for the work you sell, with before-and-after mobile scans across 27 locations. $497 once. 14-day measurable lift guarantee for eligible profiles.';
export const metadata: Metadata = {
  title, description, alternates: { canonical: 'https://www.stakeoutsearch.com/gbp-sprint' },
  openGraph: { title, description, url: 'https://www.stakeoutsearch.com/gbp-sprint', type: 'website' },
};

const single = sprintPacks[0];

const questions = [
  ['What happens after I pay?', 'You’ll get a private intake form on screen and by email. Send your Maps listing, target search, top services, proof of how you do the work and the areas you serve. Brock will confirm the email to invite as a Manager. You keep ownership. Never send a password.'],
  ['How long does it take?', 'For one location, allow 5–7 business days for the edits once we have your intake and Manager access. We’ll run the follow-up scan within 14 days of finishing the edits. The 14 days start when the edits are complete.'],
  ['Do I need a website or a Stakeout subscription?', 'No. We work directly in your verified Google Business Profile. Both mobile scans are included. There’s no website work, link building, review campaign or software subscription to buy.'],
  ['What counts as an improvement?', 'We compare the same search across the same 27 locations. We count where your business ranks in the local top three and, separately, where Google names it in an AI Overview. An increase of even one location in either count qualifies. An AI Overview appearing without your business doesn’t count.'],
  ['What if neither number goes up?', 'If your profile meets the three conditions and neither count increases within the 14-day window, we refund 100% of the price paid for that profile. For example, one qualifying refund on a five-pack is $399.40. This guarantee takes precedence over the standard refund policy for manual services. No specific ranking, lead volume or revenue is promised.'],
  ['Can I use this for agency clients?', 'Yes. Packs include white-label reports, and each profile gets its own target search, edits, two scans and guarantee. You have 90 days from purchase to submit your locations. We work through 1–2 profiles a week, with priority for the 10-pack and white-label fulfillment for the 25-pack.'],
];

export default function SprintPage() {
  return <main className="sp" id="top">
    <header className="sp-header">
      <nav className="sp-wrap" aria-label="Sprint navigation">
        <a href="/" aria-label="Stakeout Search home"><img src="/brand/stakeout-header-3d.svg" width="159" height="43" alt="Stakeout Search" /></a>
        <div className="sp-links"><a href="#work">What’s included</a><a href="#guarantee">Guarantee</a><a href="#faq">FAQ</a></div>
        <a className="sp-nav-cta" href="#pricing">View pricing <ArrowDown size={15} aria-hidden /></a>
      </nav>
    </header>
    <div className="sp-wrap">
      <section className="sp-hero">
        <div className="sp-copy">
          <p className="sp-label">GBP visibility sprint <span>/</span> Brock Misner</p>
          <h1>Google Business Profile optimization, <em>done for you.</em></h1>
          <p className="sp-lead">Pick the search that brings you work. We’ll fix your categories, rewrite your services and measure your visibility in Google’s local top three and AI Overviews before and after the edits.</p>
          <div className="sp-actions"><Book pack={single}>Book one profile · {price(single.cents)}</Book><a href="#pricing">Agency packs <ArrowDown size={15} aria-hidden /></a></div>
          <p className="sp-note">One payment. No retainer. Both 27-location scans included.</p>
          <a className="sp-promise" href="#guarantee">
            <ShieldCheck size={30} strokeWidth={1.7} aria-hidden />
            <span><strong>14-Day Measurable Lift Guarantee</strong>See a lift in either measure or get 100% back on that eligible profile. <u>See the three conditions</u></span>
          </a>
        </div>
        <Scan />
      </section>

      <section id="work" className="sp-section">
        <p className="sp-label">What’s included</p>
        <h2>One profile. One priority search. Two scans.</h2>
        <div className="sp-steps">
          <article><ScanSearch aria-hidden /><h3>Measure where you stand</h3><p>We search from 27 locations on real mobile phones. You’ll see exactly where your business makes the local top three and where Google names it in an AI Overview.</p></article>
          <article><FilePenLine aria-hidden /><h3>Rebuild the service list</h3><p>We select your primary and supporting categories, merge duplicates and write descriptions around your actual work. We update your business description and align Products where available.</p></article>
          <article><MapPinned aria-hidden /><h3>See what changed</h3><p>We repeat the search at the same 27 locations within 14 days of the edits. Your side-by-side report shows where you gained visibility, where you lost it and where nothing moved.</p></article>
        </div>
        <div className="sp-example">
          <div><p className="sp-mono">Example service list</p><s>House painting</s><s>Exterior house painting</s><s>Outdoor house painters</s></div>
          <div><p className="sp-mono">One clear service</p><h3>Exterior house painting</h3>
          <p>We pressure-wash siding, scrape loose paint and prime bare wood before applying two coats of exterior acrylic. We protect windows, plants and walkways, then walk the property with you to check trim, doors and siding.</p></div>
        </div>
      </section>
      <section className="sp-guarantee" id="guarantee">
        <div>
          <ShieldCheck aria-hidden size={40} strokeWidth={1.6} />
          <h2>14-Day Measurable Lift Guarantee</h2>
          <p>{sprintGuarantee.split(': ')[1]}</p>
        </div>
        <div className="sp-rules">
          <h3>Check each profile before buying</h3>
          {['Verified listing with 10 or more reviews', 'No active suspension', 'No edits by anyone else for 14 days after we finish'].map(t => <p key={t}><Check size={18} aria-hidden />{t}</p>)}
          <div>Brock reviews each profile before starting. If it doesn’t qualify, he’ll refund that profile in full before making edits.</div><a href="#faq">How we measure lift <ArrowDown size={14} aria-hidden /></a>
        </div>
      </section>
      <section id="pricing" className="sp-section sp-pricing">
        <p className="sp-label">One-time pricing</p>
        <h2>How many profiles do you need?</h2>
        <p className="sp-intro">Start with one location or pay as little as $300 per profile with a pack. Every eligible profile gets both scans and the 14-day guarantee.</p>
        <div className="sp-prices">
          {sprintPacks.map(p => <article key={p.count}>
            <div><h3>{p.count} {p.count === 1 ? 'profile' : 'profiles'}</h3><p>{p.count === 1 ? 'Single location' : p.count === 5 ? 'Agency starter' : p.count === 10 ? 'Agency priority' : 'Wholesale'}</p></div>
            <div className="sp-cost"><strong>{price(p.cents)}</strong><p>{p.count === 1 ? 'One-time fee' : price(p.cents / p.count) + ' per profile'}</p></div>
            <span className="sp-saved">{p.count === 1 ? 'Edits in 5–7 business days' : 'Save ' + price(single.cents * p.count - p.cents)}</span>
            <Book pack={p}>{p.count === 1 ? 'Book one profile' : 'Book ' + p.count + ' profiles'}</Book>
          </article>)}
        </div>
        <div className="sp-terms"><p>All prices in USD. Timing starts after intake and Manager access. Agency packs include white-label reports. Submit profiles within 90 days of purchase. We complete edits for 1–2 profiles per week.</p><span><LockKeyhole size={15} aria-hidden />Secure Stripe checkout</span></div>
      </section>
      <section id="faq" className="sp-section sp-faq">
        <div><p className="sp-label">Before you book</p><h2>Questions?</h2><a href="mailto:support@stakeoutsearch.com">support@stakeoutsearch.com</a></div>
        <div>{questions.map(([q,a]) => <details key={q}><summary>{q}<ChevronDown size={18} aria-hidden /></summary><p>{a}</p></details>)}</div>
      </section>
      <footer className="sp-foot"><span>Stakeout Search · Marketing Divine LLC</span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="#top">Back to top ↑</a></footer>
    </div>
  </main>;
}
