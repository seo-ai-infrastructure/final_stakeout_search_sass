import type { Metadata } from 'next';
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, ScanSearch, FilePenLine, MapPinned, ShieldCheck, LockKeyhole } from 'lucide-react';
import '@/components/marketing/siteFonts';
import { sprintPacks, price, sprintGuarantee, sprintPages } from '@/lib/gbpSprintOffer';
import Book from './Book';
import Scan from './Scan';
import './sprint.css';

const title = 'Google Business Profile Optimization by Brock Misner | Stakeout Search';
const description = 'Google Business Profile optimization, one city hub, 3–5 service pages in HTML and two 27-location mobile scans. $497 for one profile.';
export const metadata: Metadata = {
  title, description, alternates: { canonical: 'https://www.stakeoutsearch.com/gbp-sprint' },
  openGraph: { title, description, url: 'https://www.stakeoutsearch.com/gbp-sprint', type: 'website' },
};

const single = sprintPacks[0];

const sampleServices = [
  ['Mobile patrol','mobile-patrol'], ['On-site guards','security-guards'], ['Event security','event-security'],
  ['Fire watch','fire-watch'], ['Construction security','construction-security'],
];

const questions = [
  ['What happens after I pay?', 'You’ll get a private intake form on screen and by email. Share your listing, target search, services, work details and service area. Tell us which city to feature on the hub and share your website if you have one. Brock will confirm the email to invite as a Manager. You keep ownership. Never send a password.'],
  ['How long does it take?', 'For one location, allow 5–7 business days for the Google Business Profile edits once we have your intake and Manager access. The 14-day guarantee starts when we finish those edits. We run the follow-up scan within that window, regardless of when your HTML pages go live.'],
  ['What do I get for my website?', sprintPages + ' Each service page explains the work, uses the details you supply and gives customers a way to contact you.'],
  ['Do I need a website or a Stakeout subscription?', 'No. We can deliver the complete HTML files even if you don’t have a website yet. Both mobile scans are included in your one-time fee.'],
  ['What counts as an improvement?', 'We compare the same search across the same 27 locations. We count where your business ranks in the local top three and, separately, where Google names it in an AI Overview. An increase of even one location in either count qualifies. An AI Overview appearing without your business doesn’t count.'],
  ['What if neither number goes up?', 'If your profile meets the three conditions and neither count increases within the 14-day window, we refund 100% of the price paid for that profile. For example, one qualifying refund on a five-pack is $399.40. This guarantee takes precedence over the standard refund policy for manual services. No specific ranking, lead volume or revenue is promised.'],
  ['Can I use this for agency clients?', 'Yes. Packs include white-label reports, and each profile gets its own edits, HTML pages, two scans and guarantee. You have 90 days from purchase to submit your locations. We work through 1–2 profiles a week, with priority for the 10-pack and white-label fulfillment for the 25-pack.'],
];

export default function SprintPage() {
  return <main className="sp" id="top">
    <header className="sp-header">
      <nav className="sp-wrap" aria-label="Sprint navigation">
        <a href="/" aria-label="Stakeout Search home"><img src="/brand/stakeout-header-3d.svg" width="159" height="43" alt="Stakeout Search" /></a>
        <div className="sp-links"><a href="#work">What’s included</a><a href="#sample">Sample pages</a><a href="#guarantee">Guarantee</a><a href="#faq">FAQ</a></div>
        <a className="sp-nav-cta" href="#pricing">View pricing <ArrowDown size={15} aria-hidden /></a>
      </nav>
    </header>
    <div className="sp-wrap">
      <section className="sp-hero">
        <div className="sp-copy">
          <p className="sp-label">GBP visibility sprint <span>/</span> Brock Misner</p>
          <h1>Google Business Profile optimization, <em>done for you.</em></h1>
          <p className="sp-lead">Tell us which jobs you want more of. We’ll optimize your profile, build 4–6 matching HTML pages for your website and measure your visibility in Google’s local top three and AI Overviews.</p>
          <div className="sp-actions"><Book pack={single}>Book one profile · {price(single.cents)}</Book><a href="#pricing">Agency packs <ArrowDown size={15} aria-hidden /></a><a className="sp-sample-mobile" href="#sample">Sample pages <ArrowDown size={15} aria-hidden /></a></div>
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
        <h2>Your Google profile and website, in sync.</h2>
        <div className="sp-steps">
          <article><ScanSearch aria-hidden /><h3>Measure your starting point</h3><p>Before we edit anything, we run your priority search on real phones in 27 locations. We count where you rank in the local top three and where AI Overviews name your business.</p></article>
          <article><FilePenLine aria-hidden /><h3>Optimize the profile</h3><p>We refine your categories, service area and business description. We remove duplicate services, rewrite your descriptions and optimize product pages directly on your Google Business Profile where Google supports them.</p></article>
          <article><MapPinned aria-hidden /><h3>Build your city hub and service pages</h3><p>{sprintPages}</p></article>
        </div>
        <section className="sp-sample" id="sample" aria-labelledby="sample-title">
          <a href="/gbp-sprint/sample/tampa.html" className="sp-sample-image" aria-label="Explore the fictional Pierlight Security city hub">
            <img src="/gbp-sprint/sample/assets/tampa.webp" width="1774" height="887" loading="lazy" alt="Security officer overlooking Tampa at sunset" />
            <span><img src="/gbp-sprint/sample/assets/beacon.svg" width="32" height="32" alt="" /> Pierlight Security</span>
          </a>
          <div className="sp-sample-copy">
            <p className="sp-mono">Fictional example · Tampa, FL</p>
            <h3 id="sample-title">See a complete six-page sprint.</h3>
            <p>Explore the city hub for Pierlight Security. Open the sample business profile to see how each service gets its own page with local examples, practical comparisons and FAQs.</p>
            <a className="sp-hub-link" href="/gbp-sprint/sample/tampa.html">Explore the city hub <ArrowRight size={17} aria-hidden /></a>
            <nav aria-label="Example service pages">
              {sampleServices.map(([title, slug]) => <a key={slug} href={'/gbp-sprint/sample/tampa/' + slug + '.html'}>{title} <ArrowUpRight size={14} aria-hidden /></a>)}
            </nav>
          </div>
        </section>
        <p className="sp-recheck"><strong>Within 14 days of the GBP edits,</strong> we repeat your search at the same 27 locations. You get a side-by-side report showing exactly where visibility went up, fell or stayed the same.</p>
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
        <p className="sp-intro">Start with one location or pay as little as $300 per profile with a pack. Each eligible profile includes GBP optimization, 4–6 ready-to-publish HTML pages, both scans and the 14-day guarantee.</p>
        <div className="sp-prices">
          {sprintPacks.map(p => <article key={p.count}>
            <div><h3>{p.count} {p.count === 1 ? 'profile' : 'profiles'}</h3><p>{p.count === 1 ? 'Single location' : p.count === 5 ? 'Agency starter' : p.count === 10 ? 'Agency priority' : 'Wholesale'}</p></div>
            <div className="sp-cost"><strong>{price(p.cents)}</strong><p>{p.count === 1 ? 'One-time fee' : price(p.cents / p.count) + ' per profile'}</p></div>
            <span className="sp-saved">{p.count === 1 ? 'GBP edits in 5–7 business days' : 'Save ' + price(single.cents * p.count - p.cents)}</span>
            <Book pack={p}>{p.count === 1 ? 'Book one profile' : 'Book ' + p.count + ' profiles'}</Book>
          </article>)}
        </div>
        <div className="sp-terms"><p>All prices in USD. Timing starts after intake and Manager access. Agency packs include white-label reports. Submit profiles within 90 days of purchase. We complete GBP edits for 1–2 profiles per week.</p><span><LockKeyhole size={15} aria-hidden />Secure Stripe checkout</span></div>
      </section>
      <section id="faq" className="sp-section sp-faq">
        <div><p className="sp-label">Before you book</p><h2>Questions?</h2><a href="mailto:support@stakeoutsearch.com">support@stakeoutsearch.com</a></div>
        <div>{questions.map(([q,a]) => <details key={q}><summary>{q}<ChevronDown size={18} aria-hidden /></summary><p>{a}</p></details>)}</div>
      </section>
      <footer className="sp-foot"><span>Stakeout Search · Marketing Divine LLC</span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="#top">Back to top ↑</a></footer>
    </div>
  </main>;
}

