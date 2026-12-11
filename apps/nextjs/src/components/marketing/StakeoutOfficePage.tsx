'use client';

import { useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  Cpu,
  FileText,
  GitBranch,
  Layers,
  MapPin,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  Zap,
} from 'lucide-react';
import { ACCOUNT_PLANS } from '@stakeout/core/gbpPlans';
import { OFFICE_PLAN, officeYearCents, officeYearlyMonthlyCents, type OfficeBillingInterval } from '@stakeout/core/officePlan';
import { usd } from '@/lib/pricing';
import GlobalHeader from './GlobalHeader';
import { HREF, SiteFoot } from './SiteKit';
import styles from './StakeoutOfficePage.module.css';

type DeskSpec = {
  number: string;
  id: string;
  name: string;
  workflow: string;
  anchor: string;
  summary: string;
  deliverable: string;
  sampleTitle: string;
  sampleMetric: { label: string; value: string; delta: string };
  sampleRows: [string, string, string][];
  sampleHeaders: [string, string, string];
  icon: typeof Search;
};

const STACK_LAYERS: { num: string; layer: string; title: string; copy: string }[] = [
  {
    num: '01',
    layer: 'PHYSICAL CAPTURE',
    title: 'Real 5G Android Fleet',
    copy: 'Real handsets on live carrier networks capture AI Overviews, Map Packs, OneBoxes, and video-verified search proof—without relying on rented SERP scrapers for search capture.',
  },
  {
    num: '02',
    layer: 'PRE-DEPLOY SCORING',
    title: 'ColBERT MaxSim + Reranker',
    copy: 'Candidate edits are scored in seconds using late-interaction MaxSim (BGE-M3) against local proof phrases, cross-encoder BGE reranking, and hard veto gates before anything goes live.',
  },
  {
    num: '03',
    layer: 'DECISION ENGINE',
    title: 'Contextual Dual-UCB / LinUCB',
    copy: 'Our in-house contextual bandit selects the highest-upside isolated arm pooled by vertical × search intent, balancing expected lift against uncertainty without leaking private client data.',
  },
  {
    num: '04',
    layer: 'COMPOUNDING MEMORY',
    title: '14-Day DiD Strategy Memory',
    copy: 'Each URL or listing runs one isolated arm for 14 days against local rivals on real 5G phones. Verified lift promotes winning edit patterns into reusable strategy memory.',
  },
];

const COMPARE_ROWS: [string, string, string][] = [
  [
    'Search Capture',
    'Rented third-party SERP scrapers',
    'Real 5G Android fleet capturing live AI Overviews, Map Packs, and OneBoxes',
  ],
  [
    'Pre-Deploy Scoring',
    'Ships unverified AI prose with no gate',
    'ColBERT late-interaction MaxSim + BGE Reranker + hard vetoes before ship',
  ],
  [
    'Strategy Selection',
    'Generic prompt applied across accounts',
    'Contextual Dual-UCB / LinUCB pooled by vertical × search intent',
  ],
  [
    'Attribution & Loops',
    'Single-pass output or LLM self-grading',
    'Fast pre-deploy kill-gate + 14-day isolated 5G DiD lift vs. local rivals',
  ],
  [
    'Organic Rank Safety',
    'Overwrites live copy without rank guardrails',
    'Single-arm 14-day isolation; >2-spot organic drop triggers hard penalty & veto',
  ],
  [
    'Token & Session Cost',
    'Unpredictable per-action token burn',
    '0 extra phone sessions & 0 metered tokens on deterministic briefs/audits/reports; BYOK or allowance for LLM drafts',
  ],
];

const ARM_LAYERS: { level: string; title: string; arms: string[]; note: string }[] = [
  {
    level: 'L1 // ENTITY',
    title: 'GBP & Local Schema',
    arms: ['Service sync + Q&A', 'Localized review replies', 'Service + OfferCatalog pricing schema'],
    note: 'Strengthens entity grounding directly where Google pulls local AI Overview citations.',
  },
  {
    level: 'L2 // PAGE',
    title: 'Landing Page Evidence',
    arms: ['Hyper-local proof-of-presence blocks', 'Direct-answer extraction sections', 'Verifiable pricing/service matrices'],
    note: 'Scored by ColBERT-style MaxSim (BGE-M3) + BGE Reranker and gated before publish.',
  },
  {
    level: 'L3 // SUPPORTING',
    title: 'Off-Page Corroboration',
    arms: ['Directory service/NAP alignment', 'Local service + city review topic prompts'],
    note: 'Reinforces consistent entity signals across third-party sources cited by AI Overviews.',
  },
];

type FaqGroup = {
  code: string;
  heading: string;
  items: { q: string; a: ReactNode }[];
};

const FAQ_GROUPS: FaqGroup[] = [
  {
    code: '01',
    heading: 'BYOK Keys vs. 0-Token Deterministic Runs',
    items: [
      {
        q: 'What runs for 0 extra phone sessions and 0 metered platform tokens?',
        a: (
          <>
            Deterministic briefs (up to <strong>20 briefs/day</strong>), GBP audits, and client reports charge{' '}
            <strong>0 extra phone sessions and 0 metered platform tokens</strong>. The system evaluates structured state,
            rules, and pre-captured telemetry without burning extra phone sessions or metered token credits.
          </>
        ),
      },
      {
        q: 'When do BYOK keys or plan allowances apply?',
        a: (
          <>
            Whenever a step calls an LLM for generative drafting—such as AI-written copy variations or review reply drafts
            routed into the &ldquo;Needs You&rdquo; approval queue—it uses your configured BYOK model key or plan allowance.
            Deterministic scoring and kill-gates (<code>BGE-M3</code> late-interaction MaxSim and BGE reranking) handle
            pre-deploy checks without turning every candidate edit into an unvetted LLM rewrite.
          </>
        ),
      },
    ],
  },
  {
    code: '02',
    heading: '14-Day DiD Isolation & Safety',
    items: [
      {
        q: 'Why lock a URL or listing to one isolated arm for 14 days?',
        a: (
          <>
            Changing five levers at once makes it impossible to tell what lifted rankings or what broke them. Locking a target
            URL or listing to <strong>one isolated arm for 14 days</strong> measures causal{' '}
            <strong>Difference-in-Differences (DiD)</strong> performance on real 5G Android devices against neighborhood rivals,
            filtering out broad SERP shifts and algorithm noise.
          </>
        ),
      },
      {
        q: 'How does the system protect live rankings during a test?',
        a: (
          <>
            Every edit first clears the Fast Loop hard vetoes—blocking any candidate with a reranker drop greater than{' '}
            <code>0.04</code>, EEAT-R regression greater than <code>0.08</code>, fidelity below <code>0.85</code>, or altered
            NAP/structured schema. During the 14-day window, an organic ranking drop greater than 2 spots triggers a hard
            penalty (<code>λ</code>) and veto so risky changes do not silently cost calls.
          </>
        ),
      },
      {
        q: 'Does pooling by vertical × search intent leak client data?',
        a: (
          <>
            No. Contextual <strong>Dual-UCB / LinUCB</strong> pools anonymized outcome priors by{' '}
            <strong>vertical × search intent</strong> so new clients benefit from stronger starting priors, while keeping
            private client data isolated.
          </>
        ),
      },
    ],
  },
  {
    code: '03',
    heading: '$97/mo Stakeout Office vs. Agency Max ($497/mo)',
    items: [
      {
        q: 'Should I start with the $97/mo Stakeout Office plan or Agency Max ($497/mo)?',
        a: (
          <>
            Choose <strong>Stakeout Office ($97/mo standalone or add-on, or $970/yr)</strong> if you want all seven specialist
            desks live immediately, approval-gated GBP assets, and up to 20 deterministic briefs/day without committing to
            high-volume phone session quotas. Choose <strong>Agency Max ($497/mo)</strong> if you manage multi-client
            portfolios at scale and want Stakeout Office included free alongside unlimited clients and seats,{' '}
            <strong>6,500 real-phone sessions/month</strong> (with 2-month rollover), <strong>40 Revenue Reports/month</strong>,
            white-label custom domains, priority 5G queue access, live embeds, and webhooks.
          </>
        ),
      },
    ],
  },
];

const DESKS: DeskSpec[] = [
  {
    number: '01',
    id: 'visibility',
    name: 'Visibility Analyst',
    workflow: 'visibility_analyst.v1',
    anchor: 'Completed or partial phone-grid scan',
    summary: 'Converts multi-point real-phone captures into verified client briefs with matched baseline comparisons and clickable pin-level video receipts.',
    deliverable: 'Verified visibility brief + baseline delta + frozen pin receipts',
    sampleTitle: 'TABLE 1 // MATCHED-POINT VISIBILITY SHIFT (BASELINE VS. CURRENT)',
    sampleMetric: { label: 'TOP-3 GRID COVERAGE', value: '17 / 25', delta: '+4 pins vs. prior scan' },
    sampleHeaders: ['Grid segment', 'Baseline rank', 'Current observed'],
    sampleRows: [
      ['Core downtown (9 pins)', '4.1 avg', '2.0 avg · 8 of 9 in Top 3'],
      ['East corridor (8 pins)', '6.8 avg', '3.4 avg · 6 of 8 in Top 3'],
      ['Outer suburbs (8 pins)', '9.2 avg', '5.5 avg · 3 of 8 in Top 3'],
    ],
    icon: Search,
  },
  {
    number: '02',
    id: 'gbp',
    name: 'GBP Specialist',
    workflow: 'gbp_specialist.v1',
    anchor: 'Connected Google Business Profile location',
    summary: 'Audits connected listings for completeness, review velocity, and rival gaps — then prepares review replies, descriptions, and posts for explicit single-click approval.',
    deliverable: 'Listing audit + source ledger + editable approval-gated drafts',
    sampleTitle: 'TABLE 2 // LISTING AUDIT & APPROVAL-GATED DRAFT QUEUE',
    sampleMetric: { label: 'READY FOR APPROVAL', value: '5 drafts', delta: '0 auto-published' },
    sampleHeaders: ['Field / Surface', 'Observed gap', 'Prepared action'],
    sampleRows: [
      ['Unanswered reviews (14d)', '3 owner replies missing', '3 service-anchored drafts ready'],
      ['Primary service descriptions', '2 core queries omitted', 'Localized service block drafted'],
      ['Recent posts', 'Last post 41 days ago', '1 verified update staged'],
    ],
    icon: MapPin,
  },
  {
    number: '03',
    id: 'reporting',
    name: 'Reporting Specialist',
    workflow: 'reporting_specialist.v1',
    anchor: 'Saved scan or listing + optional GSC & GA4',
    summary: 'Compiles clean period-over-period client scorecards with explicit source provenance, coverage boundaries, and downloadable PDF / offline archives.',
    deliverable: 'Period scorecard + source ledger + client-ready export',
    sampleTitle: 'TABLE 3 // 30-DAY CLIENT SCORECARD (PROVENANCE ATTACHED)',
    sampleMetric: { label: 'VERIFIED SOURCES', value: '3 linked', delta: 'Grid + GSC + GA4' },
    sampleHeaders: ['Source', 'Prior 30 days', 'Current 30 days'],
    sampleRows: [
      ['Phone-grid Share of Local Voice', '48.0%', '64.0% (+16.0 pts)'],
      ['Search Console local clicks', '1,184', '1,492 (+26.0%)'],
      ['GA4 landing-page key events', '61', '79 (+29.5%)'],
    ],
    icon: FileText,
  },
  {
    number: '04',
    id: 'data-science',
    name: 'Data Scientist',
    workflow: 'data_scientist.v1',
    anchor: 'Owned scan/listing + explicit performance series',
    summary: 'Separates real demand shifts from measurement noise with daily variance tracking, bounded segment contributions, and Difference-in-Differences verification.',
    deliverable: 'Measurement quality audit + anomaly breakdown + DiD coverage log',
    sampleTitle: 'TABLE 4 // DAILY VARIANCE & MEASUREMENT QUALITY CHECK',
    sampleMetric: { label: 'SERIES COMPLETENESS', value: '98.4%', delta: '1 missing GA4 day flagged' },
    sampleHeaders: ['Signal check', 'Finding', 'Confidence note'],
    sampleRows: [
      ['Weekday vs. weekend call taps', '+42% Tue–Thu concentration', '540-day profile history'],
      ['Organic vs. Maps divergence', 'Maps steady; mobile web -1.8', 'Isolated to 2 query clusters'],
      ['Attribution boundary', 'Tap-level only (no CRM feed)', 'Explicitly labeled in brief'],
    ],
    icon: BarChart3,
  },
  {
    number: '05',
    id: 'conversion',
    name: 'Conversion Optimization',
    workflow: 'conversion_optimization.v1',
    anchor: 'Owned anchor + authorized GA4 property',
    summary: 'Audits landing-page engagement and native GA4 key-event rates by channel, flags broken event definitions, and builds a prioritized test backlog.',
    deliverable: 'Page/channel rate table + event-definition audit + experiment backlog',
    sampleTitle: 'TABLE 5 // LANDING-PAGE KEY-EVENT PERFORMANCE (GA4)',
    sampleMetric: { label: 'TOP OPPORTUNITY', value: '+2.4 pts', delta: 'Mobile organic landing page' },
    sampleHeaders: ['Landing page scope', 'Engaged sessions', 'Key-event rate'],
    sampleRows: [
      ['/emergency-plumber-lakeland', '412', '8.7% (benchmark leader)'],
      ['/water-heater-repair', '389', '3.1% · CTA below fold'],
      ['/drain-cleaning', '246', '2.8% · duplicate event check'],
    ],
    icon: Target,
  },
  {
    number: '06',
    id: 'ai-visibility',
    name: 'AI Visibility Strategist',
    workflow: 'ai_visibility_strategist.v1',
    anchor: 'Saved Google Search or AI Mode capture',
    summary: 'Separates AI Overview presence, business naming, featuring, listing citations, and website citations — feeding real SERP preferences directly back into the bandit.',
    deliverable: 'AI citation matrix + cited-source breakdown + pin-level receipts',
    sampleTitle: 'TABLE 6 // AI OVERVIEW CITATION RATE BY MAP POSITION',
    sampleMetric: { label: 'CITED WHEN TOP 3', value: '17 of 17', delta: 'vs. 4 of 8 outside Top 3' },
    sampleHeaders: ['Observed position', 'Cited in AI answer', 'Not cited'],
    sampleRows: [
      ['Top three on local pack', '17 pins (100%)', '0 pins'],
      ['Outside the top three', '4 pins (50%)', '4 pins'],
      ['Website domain cited directly', '14 pins (56%)', '11 pins'],
    ],
    icon: Sparkles,
  },
  {
    number: '07',
    id: 'maps-onebox',
    name: 'Map & OneBox Specialist',
    workflow: 'map_onebox.v1',
    anchor: 'Saved Google Maps or mobile search capture',
    summary: 'Maps spatial rank pockets and explicitly identifies single-listing OneBox takeovers versus standard packs — never guessing when a format wasn’t observed.',
    deliverable: 'Spatial gap report + result-format ledger + matched-point receipts',
    sampleTitle: 'TABLE 7 // LOCAL RESULT FORMAT & SPATIAL COVERAGE',
    sampleMetric: { label: 'FORMAT OBSERVED', value: '25 / 25', delta: '3 OneBox takeovers logged' },
    sampleHeaders: ['Observed SERP format', 'Grid points', 'Target outcome'],
    sampleRows: [
      ['Standard 3-pack', '20 pins', '14 Top-3 · 6 outside Top-3'],
      ['Single-business OneBox', '3 pins', 'Rival takeover on 2 of 3'],
      ['No local pack shown', '2 pins', 'Recorded explicitly as gap'],
    ],
    icon: Radar,
  },
];

export default function StakeoutOfficePage() {
  const [activeId, setActiveId] = useState(DESKS[5].id);
  const [interval, setInterval] = useState<OfficeBillingInterval>('month');
  const activeDesk = DESKS.find((d) => d.id === activeId) ?? DESKS[0];

  const monthly = OFFICE_PLAN.monthlyCents;
  const yearly = officeYearCents();
  const yearlyPerMonth = officeYearlyMonthlyCents();

  return (
    <div className={styles.page}>
      <GlobalHeader
        current="office"
        cta={
          <a className="gh-cta" href={HREF.officeBuy}>
            Unlock Office · {usd(monthly)}/mo
          </a>
        }
      />

      <main className={styles.main}>
        {/* Editorial Masthead */}
        <section className={styles.mastheadSection}>
          <div className={styles.container}>
            <p className={styles.eyebrow}>STAKEOUT OFFICE // PROPRIETARY AI SEARCH INFRASTRUCTURE</p>
            <div className={styles.mastheadGrid}>
              <div>
                <h1 className={styles.headline}>
                  Stop shipping blind AI rewrites
                  <em>on rented scrapers.</em>
                </h1>
                <p className={styles.standfirst}>
                  Most SEO tools wrap a generic LLM prompt around third-party SERP scrapers and overwrite live pages without proof. Stakeout Office gives your agency an owned optimization system built on <strong>real 5G Android device captures</strong>, <strong>pre-deploy ColBERT + reranker kill-gates</strong>, <strong>contextual Dual-UCB / LinUCB selection</strong>, and <strong>14-day isolated Difference-in-Differences (DiD) attribution</strong>.
                </p>
                <div className={styles.heroActions}>
                  <a href={HREF.officeBuy} className={styles.btnPrimary}>
                    Unlock Stakeout Office · {usd(monthly)}/mo <ArrowRight size={16} />
                  </a>
                  <a href="#two-loops" className={styles.btnQuiet}>
                    Inspect the Architecture ↓
                  </a>
                </div>
              </div>

              <aside className={styles.editionNote} aria-label="Stakeout Office summary">
                <span className={styles.editionLabel}>SUBSCRIPTION SPEC</span>
                <dl>
                  <div>
                    <dt>Monthly add-on (flat/account)</dt>
                    <dd>{usd(monthly)}</dd>
                  </div>
                  <div>
                    <dt>Yearly plan (2 mo free)</dt>
                    <dd>{usd(yearly)}</dd>
                  </div>
                  <div>
                    <dt>Agency Max ({usd(ACCOUNT_PLANS.P_MAX.tiers[0].cents)}/mo)</dt>
                    <dd className={styles.sageVal}>Included</dd>
                  </div>
                </dl>
                <p>
                  Deterministic briefs, GBP audits, and client reports charge <strong style={{ color: '#f4f0e7' }}>0 extra phone sessions and 0 metered platform tokens</strong>. LLM-backed drafts follow your BYOK keys or plan allowance.
                </p>
              </aside>
            </div>

            <div className={styles.kpiStrip}>
              <div className={styles.tile}>
                <p className={`${styles.tileNum} ${styles.tileAccent}`}>2 loops</p>
                <p className={styles.tileLabel}>Fast pre-deploy kill-gate (seconds) + 14-day isolated real-5G Slow Loop</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>ColBERT</p>
                <p className={styles.tileLabel}>ColBERT-style MaxSim (BGE-M3) + BGE Reranker + hard schema/fidelity vetoes before publish</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>Dual-UCB</p>
                <p className={styles.tileLabel}>Contextual Dual-UCB / LinUCB pooled by vertical × search intent</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>14 days</p>
                <p className={styles.tileLabel}>14-day isolated single-arm DiD vs. neighborhood rivals on real 5G phones</p>
              </div>
            </div>
          </div>
        </section>

        {/* Prompt vs. Closed-Loop Comparison Table */}
        <section className={styles.section} id="why-closed-loop">
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <div>
                <p className={styles.eyebrow}>OWNED STACK VS. RENTED WRAPPERS</p>
                <h2>Other tools guess with rented wrappers. We run the physical and statistical loop.</h2>
              </div>
              <p>
                Owned capture, pre-deploy scoring, contextual bandit selection, and 14-day causal attribution in one closed loop.
              </p>
            </div>

            <div className={styles.stackGrid}>
              {STACK_LAYERS.map((s) => (
                <div key={s.num} className={styles.stackCard}>
                  <div className={styles.stackTop}>
                    <span className={styles.stackNum}>{s.num}</span>
                    <span className={styles.eyebrow}>{s.layer}</span>
                  </div>
                  <h3>{s.title}</h3>
                  <p>{s.copy}</p>
                </div>
              ))}
            </div>

            <div className={styles.figure} style={{ marginTop: 28 }}>
              <div className={styles.figureBar}>TABLE 1 // TYPICAL AI REWRITER VS. STAKEOUT OFFICE INFRASTRUCTURE</div>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: '22%' }}>Layer</th>
                      <th scope="col" style={{ width: '34%' }}>Typical AI Rewriter / Prompt Wrapper</th>
                      <th scope="col" style={{ width: '44%' }}>Stakeout Office Infrastructure</th>
                    </tr>
                  </thead>
                  <tbody>
                    {COMPARE_ROWS.map(([cap, generic, stakeout]) => (
                      <tr key={cap}>
                        <td><strong style={{ color: '#f4f0e7' }}>{cap}</strong></td>
                        <td style={{ color: '#8f9b91' }}>{generic}</td>
                        <td className={styles.winCell}>{stakeout}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* Two-Speed Feedback Loops + ColBERT + Multi-Armed Bandit Architecture */}
        <section className={styles.section} id="two-loops">
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <div>
                <p className={styles.eyebrow}>ARCHITECTURE // FAST LOOP + 14-DAY SLOW LOOP</p>
                <h2>Stress-test every edit in seconds. Prove real lift over 14 days.</h2>
              </div>
              <p>
                Real 5G search scans pair with 14-day causal windows to separate live search adaptation from noise—giving you fast pre-publish protection without pretending a two-week experiment finishes in a second.
              </p>
            </div>

            <div className={styles.loopGrid}>
              {/* Fast Loop */}
              <article className={styles.loopCard}>
                <div className={styles.loopTop}>
                  <span className={styles.loopBadgeFast}><Zap size={13} /> LOOP 01 // FAST LOOP · SECONDS</span>
                  <span className={styles.loopMeta}>Pre-Deploy Kill-Gate</span>
                </div>
                <h3>ColBERT-Style MaxSim + BGE Reranker Before Anything Ships</h3>
                <p className={styles.loopLead}>
                  Single-vector embeddings squash a full page into one average and miss local proof mismatches. Stakeout Office scores candidate edits in seconds with <strong>ColBERT-style late-interaction MaxSim (BGE-M3)</strong> and <strong>BGE reranking</strong> before anything reaches the &ldquo;Needs You&rdquo; approval queue or live site.
                </p>
                <div className={styles.plainEnglish}>
                  <span>WHY THIS MATTERS</span>
                  <p>
                    A <strong>flight simulator before takeoff</strong>. Instead of letting an unvetted draft overwrite a money page and drop a client from #2 to #9, risky edits are blocked before they ever cost a call.
                  </p>
                </div>
                <div className={styles.gateList}>
                  <div className={styles.gateRow}>
                    <span className={styles.gateRule}>Reranker drop &gt; 0.04</span>
                    <span className={styles.gateAction}>HARD VETO</span>
                  </div>
                  <div className={styles.gateRow}>
                    <span className={styles.gateRule}>EEAT-R regression &gt; 0.08</span>
                    <span className={styles.gateAction}>HARD VETO</span>
                  </div>
                  <div className={styles.gateRow}>
                    <span className={styles.gateRule}>Unverified claim or fidelity &lt; 0.85</span>
                    <span className={styles.gateAction}>HARD VETO</span>
                  </div>
                  <div className={styles.gateRow}>
                    <span className={styles.gateRule}>NAP or structured schema altered</span>
                    <span className={styles.gateAction}>HARD VETO</span>
                  </div>
                </div>
                <p className={styles.loopFoot}>
                  <ShieldCheck size={14} /> Only candidates that clear every veto gate reach the bandit selector and approval queue.
                </p>
              </article>

              {/* Slow Loop */}
              <article className={`${styles.loopCard} ${styles.loopCardSlow}`}>
                <div className={styles.loopTop}>
                  <span className={styles.loopBadgeSlow}><Timer size={13} /> LOOP 02 // SLOW LOOP · 14 DAYS</span>
                  <span className={styles.loopMeta}>Real 5G Ground Truth</span>
                </div>
                <h3>14-Day Isolated Window + Real 5G Ground Truth</h3>
                <p className={styles.loopLead}>
                  LLMs grading their own work cannot prove search lift. Stakeout Office locks a URL or listing to <strong>one isolated arm for 14 days</strong> and measures causal <strong>Difference-in-Differences (DiD)</strong> performance on real 5G Android phones against local competitors.
                </p>
                <div className={styles.plainEnglish}>
                  <span>WHY THIS MATTERS</span>
                  <p>
                    Changing five levers at once hides what worked and what broke. <strong>One isolated lever over a 14-day window</strong>—benchmarked against neighborhood rivals—filters out broad SERP volatility and shows true cause and effect.
                  </p>
                </div>
                <div className={styles.formulaBox}>
                  <span className={styles.formulaLabel}>COMPOSITE SLOW-LOOP REWARD (DiD)</span>
                  <code>
                    R = 0.45·ΔCite(DiD) + 0.25·ΔProm + 0.15·ΔMapSoLV + 0.15·ΔTurn2 − λ·I(OrganicDrop &gt; 2)
                  </code>
                </div>
                <ul className={styles.loopBullets}>
                  <li><Check size={15} /> <span><strong>ΔCite(DiD) (45%):</strong> Competitor-controlled AI citation lift on real 5G devices.</span></li>
                  <li><Check size={15} /> <span><strong>ΔProm (25%):</strong> Prominence lift across priority local search surfaces.</span></li>
                  <li><Check size={15} /> <span><strong>ΔMapSoLV (15%):</strong> Map Share of Local Voice gain relative to local rivals.</span></li>
                  <li><Check size={15} /> <span><strong>ΔTurn2 (15%):</strong> Conversational follow-up capture in multi-turn search.</span></li>
                  <li><Check size={15} /> <span><strong>−λ·I(OrganicDrop &gt; 2):</strong> Hard penalty when an organic ranking drops more than two spots, isolating real gains from ranking regressions.</span></li>
                </ul>
              </article>
            </div>

            {/* Multi-Armed Bandit Engine Card */}
            <div className={styles.banditBox}>
              <div className={styles.banditCopy}>
                <p className={styles.eyebrow}><Cpu size={13} /> CONTEXTUAL MULTI-ARMED BANDIT // DUAL-UCB + LINUCB</p>
                <h3>Every client makes the next client smarter—without leaking client data.</h3>
                <p>
                  Search levers shift as AI Overviews and local packs evolve. Our contextual <strong>Dual-UCB / LinUCB</strong> engine models expected lift and uncertainty by <strong>vertical × search intent</strong>, pooling anonymized priors so new clients start with stronger priors while keeping private client data isolated.
                </p>
                <p className={styles.eyebrow} style={{ marginTop: 18 }}>
                  LEVER LAYERS (SINGLE-ARM 14-DAY ISOLATION)
                </p>
              </div>

              <div className={styles.armGrid}>
                {ARM_LAYERS.map((layer) => (
                  <div key={layer.level} className={styles.armCard}>
                    <span className={styles.eyebrow}>{layer.level}</span>
                    <h4>{layer.title}</h4>
                    <ul>
                      {layer.arms.map((arm) => (
                        <li key={arm}><GitBranch size={13} /> {arm}</li>
                      ))}
                    </ul>
                    <p>{layer.note}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Interactive 7-Desk Dossier Inspector */}
        <section className={styles.section} id="desks">
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <div>
                <p className={styles.eyebrow}><Layers size={13} /> THE OPERATIONAL TEAM // SEVEN SPECIALIST DESKS</p>
                <h2>Seven desks turning live captures into briefs, drafts, and receipts.</h2>
              </div>
              <p>
                Every desk reads frozen, authorized account sources (scans, GBP, Search Console, GA4) and outputs structured tables with clickable device evidence — 0 extra phone sessions and 0 metered platform tokens on deterministic briefs.
              </p>
            </div>

            <div className={styles.dossierGrid}>
              <div className={styles.deskNav} role="tablist" aria-label="Stakeout Office desks">
                {DESKS.map((desk) => {
                  const Icon = desk.icon;
                  const active = desk.id === activeDesk.id;
                  return (
                    <button
                      key={desk.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`${styles.deskTab} ${active ? styles.deskTabActive : ''}`}
                      onClick={() => setActiveId(desk.id)}
                    >
                      <span className={styles.deskNum}>{desk.number}</span>
                      <Icon size={16} />
                      <span>
                        <strong>{desk.name}</strong>
                        <small>{desk.workflow}</small>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className={styles.dossierPanel} role="tabpanel">
                <div className={styles.dossierHead}>
                  <div>
                    <p className={styles.eyebrow}>
                      DESK {activeDesk.number} // {activeDesk.workflow}
                    </p>
                    <h3>{activeDesk.name}</h3>
                    <p className={styles.dossierCopy}>{activeDesk.summary}</p>
                  </div>
                  <div className={styles.sampleTile}>
                    <span>{activeDesk.sampleMetric.label}</span>
                    <strong>{activeDesk.sampleMetric.value}</strong>
                    <small>{activeDesk.sampleMetric.delta}</small>
                  </div>
                </div>

                <div className={styles.dossierMeta}>
                  <div>
                    <span>Required anchor</span>
                    <strong>{activeDesk.anchor}</strong>
                  </div>
                  <div>
                    <span>Saved output</span>
                    <strong>{activeDesk.deliverable}</strong>
                  </div>
                </div>

                <div className={styles.figure}>
                  <div className={styles.figureBar}>{activeDesk.sampleTitle}</div>
                  <div className={styles.tableWrap}>
                    <table>
                      <thead>
                        <tr>
                          {activeDesk.sampleHeaders.map((h) => (
                            <th key={h} scope="col">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeDesk.sampleRows.map(([c1, c2, c3]) => (
                          <tr key={c1}>
                            <td>{c1}</td>
                            <td className={styles.monoCell}>{c2}</td>
                            <td className={`${styles.monoCell} ${styles.accentCell}`}>{c3}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className={styles.figureCaption}>
                    Illustrative desk output format. Live briefs attach exact frozen scan hashes, source timestamps, and explicit coverage gaps.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing Section */}
        <section className={styles.section} id="pricing">
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <div>
                <p className={styles.eyebrow}>PRICING // FLAT PER ACCOUNT</p>
                <h2>Add Stakeout Office to any account, or get it included free in Agency Max.</h2>
              </div>
              <div className={styles.intervalSwitch} role="group" aria-label="Billing period">
                <button
                  type="button"
                  aria-pressed={interval === 'month'}
                  onClick={() => setInterval('month')}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  aria-pressed={interval === 'year'}
                  onClick={() => setInterval('year')}
                >
                  Yearly · 2 mo free
                </button>
              </div>
            </div>

            <div className={styles.pricingGrid}>
              <div className={`${styles.priceCard} ${styles.priceFeatured}`}>
                <div className={styles.cardTop}>
                  <span className={styles.eyebrow}>STANDALONE OR ADD-ON</span>
                  <span className={styles.pill}>Most flexible</span>
                </div>
                <h3>Stakeout Office</h3>
                <p className={styles.priceLine}>
                  <strong>{interval === 'year' ? usd(yearly) : usd(monthly)}</strong>
                  <span>{interval === 'year' ? `/ year (${usd(yearlyPerMonth)}/mo)` : '/ month · per account'}</span>
                </p>
                <p className={styles.cardBlurb}>
                  Add to Scout, Agency, Scale, or legacy seat accounts — or run standalone on connected GBP, Search Console, and GA4 properties.
                </p>
                <ul className={styles.checkList}>
                  <li><Check size={16} /> All 7 specialist desks live immediately</li>
                  <li><Check size={16} /> <strong>0 extra phone sessions &amp; 0 metered tokens</strong> on deterministic briefs, GBP audits, and client reports</li>
                  <li><Check size={16} /> LLM-backed drafts follow your BYOK keys or plan allowance</li>
                  <li><Check size={16} /> Approval-gated GBP review replies, descriptions &amp; posts</li>
                  <li><Check size={16} /> Automatic future scan reviews (up to <strong>20 briefs / day</strong>)</li>
                  <li><Check size={16} /> ColBERT-style MaxSim + BGE Reranker pre-deploy kill-gate &amp; 14-day DiD bandit</li>
                </ul>
                <a href={HREF.officeBuy} className={styles.btnPrimary} style={{ width: '100%', marginTop: 'auto' }}>
                  Unlock Stakeout Office ({interval === 'year' ? `${usd(yearly)}/yr` : `${usd(monthly)}/mo`}) <ArrowRight size={16} />
                </a>
              </div>

              <div className={styles.priceCard}>
                <div className={styles.cardTop}>
                  <span className={styles.eyebrow}>ALL-IN PORTFOLIO PLAN</span>
                  <span className={styles.pillSage}>Office included free</span>
                </div>
                <h3>Agency Max</h3>
                <p className={styles.priceLine}>
                  <strong>{usd(ACCOUNT_PLANS.P_MAX.tiers[0].cents)}</strong>
                  <span>/ month · unlimited clients &amp; seats</span>
                </p>
                <p className={styles.cardBlurb}>
                  Everything in Stakeout Search at maximum scale, with Stakeout Office unlocked automatically at zero extra charge.
                </p>
                <ul className={styles.checkList}>
                  <li><Check size={16} /> <strong>Stakeout Office included free</strong> (saves {usd(monthly)}/mo)</li>
                  <li><Check size={16} /> Unlimited clients &amp; seats</li>
                  <li><Check size={16} /> {ACCOUNT_PLANS.P_MAX.points.toLocaleString('en-US')} real-phone sessions / month (2-month rollover)</li>
                  <li><Check size={16} /> {ACCOUNT_PLANS.P_MAX.briefs} Revenue Reports / month + white-label domain</li>
                  <li><Check size={16} /> Priority 5G phone queue, live embeds &amp; webhooks</li>
                </ul>
                <a href={HREF.plans} className={styles.btnQuiet} style={{ width: '100%', marginTop: 'auto' }}>
                  Start Agency Max ({usd(ACCOUNT_PLANS.P_MAX.tiers[0].cents)}/mo) <ArrowRight size={16} />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section className={styles.section} id="faq">
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <div>
                <p className={styles.eyebrow}>FAQ // STAKEOUT OFFICE</p>
                <h2>Metering, 14-day isolation, and choosing the right tier.</h2>
              </div>
              <p>
                Direct answers on deterministic 0-token runs, BYOK drafting, DiD safety guardrails, and Agency Max bundling.
              </p>
            </div>

            <div className={styles.faqGroups}>
              {FAQ_GROUPS.map((group) => (
                <div key={group.code} className={styles.faqGroup}>
                  <div className={styles.faqGroupHead}>
                    <span className={styles.stackNum}>{group.code}</span>
                    <h3>{group.heading}</h3>
                  </div>
                  <div className={styles.faqList}>
                    {group.items.map((item) => (
                      <details key={item.q} className={styles.faqItem} open>
                        <summary>{item.q}</summary>
                        <p>{item.a}</p>
                      </details>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <SiteFoot note="Stakeout Office prices in US dollars. Deterministic briefs, GBP audits, and client reports charge 0 extra phone sessions and 0 metered platform tokens; LLM-backed drafts follow your BYOK keys or plan allowance." />
    </div>
  );
}
