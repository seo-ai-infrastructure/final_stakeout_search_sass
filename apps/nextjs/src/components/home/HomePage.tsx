import { ACCOUNT_PLANS, ACCOUNT_PLAN_ORDER, LINES } from '@stakeout/core/gbpPlans';
import { ArrowDown, ArrowUp, Check, ChevronDown, CirclePlay, FileText, Mail, MapPin, PhoneCall, PhoneMissed, RadioTower, Search, ShieldCheck, Signal, Smartphone, Video } from 'lucide-react';
import { DEMO, TRACKER_GRID } from '@/lib/demo-real-scans';
import { CLOSER, POCKET, usd } from '@/lib/pricing';
import { SessionAwareHeader } from '../SessionAwareHeader';
import { OfferBanner } from '../marketing/SiteKit';
import { HREF } from '../marketing/links';
import { GLOBAL_HEADER_LINKS } from '../marketing/globalHeaderCss';
import '../marketing/site.css';
import PocketBanner from '../pocket/PocketBanner';
import { Bet } from './Bet';
import { ExecutivePreview, HomeNav, LakelandReport, SearchReplay, Walkthrough } from './HomeDemo';
import { Integrations } from './Integrations';
import './home.css';

const grid = DEMO.scans.grid;
const featured = grid.pins.find(pin => pin.id === 'R3C7')!;
const first = grid.pins.filter(p => p.pack && p.rank === 1);
const withAds = first.filter(p => p.adsAbove != null && p.adsAbove > 0);
const monthlyListing = usd(LINES.LISTING.tiers[0].cents);
const executivePdf = '/home/lakeland-sample.pdf';
const price = usd(POCKET.cents);
const pack = usd(CLOSER.cents);
const logo = <img className="sh-logo" src="/brand/stakeout-header-3d.svg" alt="Stakeout Search" width={170} height={46} />;

// Preserve the targets of existing links in email campaigns, articles and ads.
function Anchors({ ids }: { ids: string[] }) {
  return <>{ids.map(id => <span className="sh-target" key={id} id={id} aria-hidden="true" />)}</>;
}

function Start({ pocket, place }: { pocket: boolean; place: string }) {
  return <span className="sh-start" data-cta={place}>
    <Bet className="sh-button sh-main" pocket={pocket} href={HREF.closer} off={<>Get the {pack} Proof Pack</>}>
      {place === 'header' ? <>Try it for {price}</> : <>Run the {price} Pocket Test</>}
    </Bet>
  </span>;
}

function GuaranteeBanner() {
  return <div className="sh-guarantee">
    <a href="#call-guarantee" className="sh-wrap">
      <ShieldCheck className="sh-guarantee-mark" size={30} aria-hidden="true" />
      <strong>No lift in calls or clicks? <span style={{ whiteSpace: 'nowrap' }}>Get both months back.</span></strong>
      <span className="sh-guarantee-cost">Requires the {monthlyListing}/month GBP add-on for two full months</span>
      <span className="sh-guarantee-promise">
        Qualifying monthly plans include our <b>30-day 3-pack performance guarantee.</b>
      </span>
      <span className="sh-guarantee-toggle"><span>View terms</span><ArrowDown size={16} aria-hidden="true" /></span>
    </a>
  </div>;
}

function CallGuarantee() {
  const subject = encodeURIComponent('Refund request for the 3-Pack Performance Guarantee');
  return <section id="call-guarantee" className="sh-policy sh-section" aria-labelledby="sh-policy-title">
    <div className="sh-wrap sh-policy-layout">
      <div className="sh-policy-intro">
        <div className="sh-kicker"><ShieldCheck size={21} aria-hidden="true" />Monthly tracking plans</div>
        <h2 id="sh-policy-title">The <span style={{ whiteSpace: 'nowrap' }}>3-Pack</span> Performance Guarantee</h2>
        <p><strong>If neither calls nor website clicks increase over Month 1, we’ll refund both months’ subscription fees in full.</strong></p>
        <p>Hold qualifying Google 3-pack visibility for 30 consecutive days on your target keyword. We compare your Google Business Profile calls and website clicks during those 30 days with your Month 1 totals.</p>
        <a className="sh-button sh-secondary" href="#monthly-plans">Compare monthly plans <ArrowUp size={18} aria-hidden="true" /></a>
      </div>
      <div className="sh-policy-steps">
        <div>
          <span aria-hidden="true"><Search size={20}/></span>
          <h3>Choose a high-intent keyword</h3>
          <p>Choose a phrase like <strong>“emergency plumber near me”</strong> that shows intent to call, book or buy. It must have <strong>measurable search volume in your local market</strong>. If it doesn’t qualify, the guarantee won’t cover it. Choose another keyword before starting Month 1.</p>
        </div>
        <div>
          <span aria-hidden="true"><PhoneCall size={20}/></span>
          <h3>Month 1 · Record your starting point</h3>
          <p>Use any grid size. Your first scan must show your business <strong>outside Google’s local top three at every pin</strong>. Connect your Google Business Profile with the <strong>{monthlyListing}/month listing add-on</strong> for both full months so we can track website clicks and calls.</p>
        </div>
        <div>
          <span aria-hidden="true"><MapPin size={20}/></span>
          <h3>Month 2 · Stay in the 3-pack for 30 days</h3>
          <p>For the same keyword on the same grid, your business must rank #1, #2 or #3 at <strong>every pin for 30 consecutive days</strong>. The clock starts when all pins are in the 3-pack.</p>
        </div>
        <div>
          <span aria-hidden="true"><Mail size={20}/></span>
          <h3>Did website clicks or calls increase?</h3>
          <p>We compare calls and website clicks separately. If either total increases, the guarantee doesn’t apply. If <strong>neither increases</strong>, email <a href={HREF.support + '?subject=' + subject}>support@stakeoutsearch.com</a> to request your full refund for both months.</p>
        </div>
        <p className="sh-policy-note">Both totals come from your entire Google Business Profile. Calls count taps on the Call button, whether or not you answer. Website clicks count taps on your website link.</p>
      </div>
    </div>
  </section>;
}

// The Dec 9 mobile scan is distinct from the 7×7 comparison and the Census-based Top 25.
function ExecutiveReport() {
  return <section className="sh-wrap sh-section sh-sample" id="sample-report" aria-labelledby="sh-sample-title">
    <Anchors ids={['report']} />
    <div className="sh-sample-copy">
      <div className="sh-kicker">Sample report · Lakeland, FL</div>
      <h2 id="sh-sample-title">Ranked #8 locally.<br/><em>Listed first by AI.</em></h2>
      <p>At R2 · C3, Stuart’s Plumbing ranked eighth for “emergency plumber near me.” Google’s AI Overview listed Stuart’s first among nine businesses on the same phone.</p>
      <p>Across the full grid, Stuart’s made the local top three at <strong>9 locations</strong>. Google’s AI Overview named it at <strong>13 more</strong>.</p>
      <dl className="sh-sample-stats">
        <div><dt>Local top three</dt><dd>9<span>/25</span></dd></div>
        <div><dt>Cited by AI</dt><dd>21<span>/25</span></dd></div>
        <div><dt>Visible in either</dt><dd>22<span>/25</span></dd></div>
      </dl>
      <a className="sh-button sh-secondary" href={executivePdf} target="_blank" rel="noopener noreferrer"><FileText size={19} aria-hidden="true"/>Open sample PDF</a>
      <small>Dec 9, 2026 · Mobile Chrome · 5 × 5 grid</small>
    </div>
    <ExecutivePreview pdf={executivePdf} />
  </section>;
}

function Hero({ pocket }: { pocket: boolean }) {
  return <section className="sh-hero" aria-labelledby="sh-title">
    <div className="sh-wrap sh-stage">
      <div className="sh-copy">
        <div className="sh-kicker"><RadioTower size={18} />Real-device local rank tracking</div>
        <h1 id="sh-title">Your grid is <em>green.</em><br/>Why isn’t your<br/>phone ringing?</h1>
        <p>Stakeout Search records Google searches on real Android phones over 5G. See which ads, AI answers and competitors get the first shot at the call.</p>
        <div className="sh-actions">
          <Start pocket={pocket} place="hero" />
          <SearchReplay pin={featured} origin="hero" className="sh-button sh-secondary"><CirclePlay size={21} /><span>Watch<span className="sh-extra"> a real</span> scan</span></SearchReplay>
        </div>
        <div className="sh-promise"><ShieldCheck size={17} />{pocket ? 'Your keyword. Your location. No subscription.' : 'Two 5×5 scans and a revenue report. No subscription.'}</div>
      </div>
      <div className="sh-art">
        {/* The supporting map shows a crop of the original tracker grid. The full comparison is below. */}
        <div className="sh-terrain" aria-hidden="true">
          <div className="sh-roads" />
          <div className="sh-cluster">{TRACKER_GRID.slice(3).flatMap((row, y) =>
            row.slice(3).map((n,x) => <i key={y*4+x}>{n}</i>))}</div>
        </div>
        <SearchReplay pin={featured} origin="phone" className="sh-phone-hit" ariaLabel="Play the original Lakeland phone recording">
          <span className="sh-device">
            <span className="sh-screen">
              <img src="/home/lakeland-r3c7.webp" fetchPriority="high" width={540} height={960} alt="Google Places shows sponsored plumbers and call buttons before the local listings." />
            </span>
          </span>
          <span className="sh-alert"><span className="sh-missed"><PhoneMissed size={25} strokeWidth={2.3} /></span>
            <span><strong>{featured.adsAbove} ads above the #{featured.rank} result</strong><small><MapPin size={14} /> Lakeland, FL</small></span>
          </span>
        </SearchReplay>
      </div>
    </div>
  </section>;
}

function Founder() {
  return <section className="sh-origin" id="founder-proof">
    <Anchors ids={['founder-story', 'win-retainers']} />
    <div className="sh-wrap sh-founded">
      <div>
        <div className="sh-kicker">Why Brock Misner built Stakeout</div>
        <h2>Three trackers said he was winning. The calls had stopped.</h2>
      </div>
      <div>
        <p>Brock’s agency got paid when it generated leads. When the phones went quiet, every rank tracker he used still showed green. So he took the same searches to real phones and compared the results, location by location.</p>
        <p>That became Stakeout Search. Now when a client asks why calls are down, you can open the recording and walk them through what a customer could tap first.</p>
        <a className="sh-inline" href="https://www.youtube.com/watch?v=07nAbasvRFo" target="_blank" rel="noopener noreferrer"><CirclePlay size={19}/>Watch Brock compare the trackers</a>
      </div>
    </div>
  </section>;
}

function Pricing({ pocket, live }: { pocket: boolean; live: boolean }) {
  return <section id="pricing" className="sh-section sh-pricing">
    <Anchors ids={['start','honest-math']} />
    {live && <OfferBanner live={live} href={HREF.pricing} plans />}
    <div className="sh-wrap">
      <div className="sh-intro">
        <div className="sh-kicker">Pricing</div>
        <h2>{pocket ? 'Test one search for ' + price + '.' : 'Start with two local scans.'}</h2>
        <p>{pocket ? <>Enter a keyword and your location. We’ll email you the recording so you can compare it with your phone. Your {price} goes toward your first month.</> : <>Get 50 phone sessions and a revenue report for {pack}. No subscription required.</>}</p>
        <Start pocket={pocket} place="pricing" />
      </div>
      {pocket && <div className="sh-quotes">
        <figure><blockquote>“Honestly impressed! Just took your $1 bet, and it matched exactly as my phone. ads, maps, organics, all of it. I’m a little bit in shock”</blockquote><figcaption>Sara M. <span>Verified Pocket Test buyer</span></figcaption></figure>
        <figure><blockquote>“Ran the bet and it was very close. It showed LSA, sponsored ads, AI overview, map pack. Great job.”</blockquote><figcaption>Stephanie R. <span>Verified Pocket Test buyer</span></figcaption></figure>
      </div>}
      <div className="sh-plan-bar" id="monthly-plans"><h3>Monthly tracking plans</h3><a className="sh-inline" href={HREF.pricing}>Compare all features and annual pricing</a></div>
      <div className="sh-plans">
        {ACCOUNT_PLAN_ORDER.filter(k => ACCOUNT_PLANS[k].available).map(k => {
          const plan = ACCOUNT_PLANS[k];
          return <article key={k} className={k === 'P_AGENCY' ? 'sh-agency' : ''}>
            <h4>{plan.name}</h4>
            <strong>{usd(plan.tiers[0].cents)}<small> / month</small></strong>
            <ul>
              <li><Check/>{plan.points.toLocaleString('en-US')} phone sessions</li>
              <li><Check/>{plan.locations == null ? 'Unlimited businesses' : 'Up to ' + plan.locations + ' businesses'}</li>
              <li><Check/>{plan.seats == null ? 'Unlimited seats' : plan.seats + (plan.seats === 1 ? ' seat' : ' seats')}</li>
              <li><Check/>{plan.whiteLabel ? 'White-label reports' : 'Shareable reports'}</li>
              {plan.priority && <li><Check/>Priority scans</li>}
              {plan.includesOffice && <li><Check/>Stakeout Office</li>}
            </ul>
            <a className="sh-button sh-secondary" href={HREF.plans}>Start {plan.name}</a>
          </article>;
        })}
      </div>
      <p className="sh-pack">One session runs one search at one location. {pocket && <>For a one-time audit, <a href={HREF.closer}>get two 5×5 scans and a revenue report for {pack}</a>.</>}</p>
    </div>
  </section>;
}

function Questions({ pocket }: { pocket: boolean }) {
  const entries = [
    ['Does Stakeout track answered calls?', <>Google Business Profile counts taps on the call button. The listing add-on lets you compare those taps with scans. Check your call logs and booking records to see how many calls your team answered and how many jobs you won.</>],
    ['How does a phone scan differ from a Maps grid?', <>A Maps API can return a position even when a Google search shows just one business. Stakeout runs the search in mobile Chrome, the Google app or Maps. You can replay the full scroll and check the page evidence to see the ads, AI answers and call buttons at that location.</>],
    ['What makes the hardware different?', <>The phones are unrooted, Play Protect certified and have locked bootloaders. They use native Android location permissions and signed-in Google accounts on U.S. carrier networks. The <a href={HREF.integrity}>device integrity report</a> covers the 11 root checks and all three levels of Google Play Integrity.</>],
    ['Where should I scan first?', <>Start with the areas that send you the most jobs. To explore new territory, the Top 25 map picks the 25 highest-income Census areas near the business and layers household income over search results. <a href="/demo/demographics">Explore the Lakeland Top 25</a>.</>],
    ['Can I use this with Claude or ChatGPT?', <>Yes. Connect through Stakeout’s <a href={HREF.mcp}>MCP server</a> and ask which locations lost top-three visibility, which rivals appeared in AI answers, or how those changes line up with Search Console clicks and Google Analytics conversions.</>],
    ['How can I test a listing change?', <><a href={HREF.office}>Stakeout Office</a> scores proposed edits before you publish. Its 14-day tests use difference-in-differences to compare your listing’s change in performance with the change for nearby competitors. A drop of more than two organic positions triggers a veto.</>],
    ...(pocket ? [['What if my phone shows a different result?', <>Compare the same search from the same spot on cellular in a private tab. If the results aren’t close, email an uncropped screenshot to <a href={HREF.support}>support@stakeoutsearch.com</a> within 10 minutes of your scan for a {price} refund.</>]] as const : []),
  ] as const;
  return <section className="sh-wrap sh-faq" id="faq">
    <h2>Common questions</h2>
    <div>{entries.map(([q,a]) => <details key={q}><summary>{q}<ChevronDown size={19}/></summary><p>{a}</p></details>)}</div>
  </section>;
}

function Footer() {
  return <footer className="sh-footer">
    <div className="sh-wrap">
      <div className="sh-foot-top">
        <a href="#top">{logo}</a>
        <nav aria-label="Stakeout links">{GLOBAL_HEADER_LINKS.map(l => <a key={l.key} href={l.href}>{l.key === 'webinar' ? 'Webinars' : l.label}</a>)}<a href={HREF.mcp}>Claude &amp; ChatGPT</a><a href="/research">Research library</a><a href="#sample-report">Sample report</a><a href="#call-guarantee">30-day guarantee</a></nav>
      </div>
      <div className="sh-legal"><span>© {new Date().getFullYear()} Marketing Divine LLC</span><a href={HREF.privacy}>Privacy</a><a href={HREF.terms}>Terms</a><a href={HREF.support}>Support</a></div>
    </div>
  </footer>;
}

export default function HomePage({ live, pocket }: { live: boolean; pocket: boolean }) {
  return <div id="top" className="sh">
    <a href="#sh-content" className="sh-skip">Skip to content</a>
    <SessionAwareHeader><HomeNav logo={logo} action={<Start pocket={pocket} place="header" />} /></SessionAwareHeader>
    <main id="sh-content" className="sh-content">
      <GuaranteeBanner />
      <Hero pocket={pocket} />
      <Integrations />
      <section className="sh-wrap sh-section" id="head-to-head">
        <Anchors ids={['real-vs-reported','hero-telemetry','why-trackers-lie']} />
        <div className="sh-intro">
          <div className="sh-kicker">Stuart’s Plumbing · Lakeland, FL</div>
          <h2>Ranked #1. Four ads came first.</h2>
          <p>For “{DEMO.keyword},” the tracker ranked Stuart’s at all {grid.pins.length} locations. Only {grid.pins.filter(p => p.pack).length} showed a local list on the phone. Switch to <strong>Phone results</strong> to see who got the only spot when Google showed a single business.</p>
        </div>
        <LakelandReport />
        <p className="sh-finding">Stuart’s led the local list in <strong>{first.length} searches</strong>. {withAds.length === first.length ? 'Ads appeared above it every time.' : <>Ads appeared above it in {withAds.length} of them.</>}</p>
      </section>
      <section className="sh-section sh-walk" id="how-it-works">
        <Anchors ids={['ai-agents','agent-access','google-listings','client-reports','watchdog','ai-overviews']} />
        <div className="sh-wrap">
          <div className="sh-kicker">How it works</div>
          <h2>Show clients where calls can slip away.</h2>
          <Walkthrough pdf={executivePdf} />
          <div className="sh-hardware" id="real-hardware">
            <div><Smartphone/><b>Real Android phones</b><span>Chrome, Google app and Maps</span></div>
            <div><Signal/><b>U.S. carrier 5G</b><span>AT&amp;T, T-Mobile and Verizon</span></div>
            <div><Video/><b>Replay any pin</b><span>MP4 video and page evidence</span></div>
            <a href={HREF.integrity} className="sh-inline">Verify the hardware</a>
          </div>
        </div>
      </section>
      <ExecutiveReport />
      <Founder />
      <Pricing pocket={pocket} live={live} />
      <CallGuarantee />
      <Questions pocket={pocket} />
      <div className="sh-end"><div className="sh-wrap"><h2>What shows up before your listing?</h2><Start pocket={pocket} place="bottom" /></div></div>
    </main>
    <Footer />
    {pocket && <div className="so" style={{ minHeight: 0, background: 'transparent' }}><PocketBanner bar={false} /></div>}
  </div>;
}
