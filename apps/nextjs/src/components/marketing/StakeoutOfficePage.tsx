'use client';

import { useState } from 'react';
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
    copy: 'Zero rented scrapers. Real hardware on live carrier networks capturing AI Overviews, Map Packs, OneBoxes, and video proof at every grid pin.',
  },
  {
    num: '02',
    layer: 'PRE-DEPLOY SCORING',
    title: 'ColBERT MaxSim + Reranker',
    copy: 'Every candidate edit is scored in seconds with late-interaction MaxSim (BGE-M3), cross-encoder reranking, and hard Fidelity/NAP/Schema vetoes.',
  },
  {
    num: '03',
    layer: 'DECISION ENGINE',
    title: 'In-House Multi-Armed Bandit',
    copy: 'Our own Contextual Dual-UCB / LinUCB bandit selects the highest-upside isolated arm pooled by vertical × search intent.',
  },
  {
    num: '04',
    layer: 'COMPOUNDING MEMORY',
    title: '14-Day DiD Strategy Memory',
    copy: 'Real 14-day competitor-controlled 5G lift promotes only verified winning edit patterns so every cycle makes the whole system smarter.',
  },
];

const COMPARE_ROWS: [string, string, string][] = [
  [
    'Underlying infrastructure',
    'Rented LLM prompt wrapper bolted onto third-party SERP scrapers',
    'Owned end-to-end: physical 5G Android fleet + ColBERT scoring + Dual-UCB bandit + strategy memory',
  ],
  [
    'Pre-deploy scoring',
    'Ships unverified AI prose and hopes Google likes it',
    'ColBERT late-interaction MaxSim + cross-encoder BGE Reranker + Fidelity/NAP/Schema kill-gate before publish',
  ],
  [
    'Strategy selection',
    'Same generic prompt template on every page and vertical',
    'Contextual Multi-Armed Bandit (Dual-UCB / LinUCB) pooled by vertical × search intent',
  ],
  [
    'Feedback & ground truth',
    'No loop, or grades itself with an LLM simulator',
    'Two feedback loops: seconds-fast pre-deploy veto + 14-day real 5G Android geo-grid DiD lift',
  ],
  [
    'Organic rank protection',
    'Overwrites working copy and can tank rankings silently',
    'Hard safety guardrail: single isolated arm per 14-day window; >2-spot organic drop triggers penalty & veto',
  ],
  [
    'Compounding intelligence',
    'Starts from scratch on every new client',
    'Hierarchical strategy memory promotes proven 14-day winners so new clients inherit real priors day one',
  ],
];

const ARM_LAYERS: { level: string; title: string; arms: string[]; note: string }[] = [
  {
    level: 'L1 // ENTITY',
    title: 'Google Business Profile & Local Schema',
    arms: ['GBP service sync + canonical Q&A', 'Service + neighborhood review replies', 'Local Service + OfferCatalog pricing schema'],
    note: 'Highest safety margin; strengthens entity grounding directly where Google pulls local AIO citations.',
  },
  {
    level: 'L2 // PAGE',
    title: 'Landing Page Evidence & Structure',
    arms: ['Hyper-local proof-of-presence blocks', 'Question-led direct-answer extraction blocks', 'Verifiable local stats & pricing matrices'],
    note: 'Scored by ColBERT MaxSim + BGE Reranker and gated for zero unverified claims before anything ships.',
  },
  {
    level: 'L3 // SUPPORTING',
    title: 'Off-Page Corroboration',
    arms: ['Directory service & NAP alignment', 'Service + city review topic prompts'],
    note: 'Reinforces consistent entity signals across third-party sources frequently cited by AI Overviews.',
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
                  We built our own AI infrastructure.
                  <em>Nothing on the market comes close.</em>
                </h1>
                <p className={styles.standfirst}>
                  Everyone else sells a content rewriter or an AI prompt bolted onto rented scrapers. You don’t need another prompt — you need a team running on owned infrastructure that adapts to live search results in real time and gets smarter every cycle: <strong>real 5G Android phones</strong>, a <strong>ColBERT-style pre-deploy scoring model</strong>, our own <strong>contextual multi-armed bandit</strong>, and <strong>two feedback loops (Fast + 14-Day Slow)</strong>.
                </p>
                <div className={styles.heroActions}>
                  <a href={HREF.officeBuy} className={styles.btnPrimary}>
                    Unlock Stakeout Office · {usd(monthly)}/mo <ArrowRight size={16} />
                  </a>
                  <a href="#two-loops" className={styles.btnQuiet}>
                    Inspect the infrastructure
                  </a>
                </div>
              </div>

              <aside className={styles.editionNote} aria-label="Stakeout Office summary">
                <span className={styles.editionLabel}>SUBSCRIPTION SPEC</span>
                <dl>
                  <div>
                    <dt>Monthly add-on</dt>
                    <dd>{usd(monthly)}</dd>
                  </div>
                  <div>
                    <dt>Yearly (2 mo free)</dt>
                    <dd>{usd(yearly)}</dd>
                  </div>
                  <div>
                    <dt>Agency Max ({usd(ACCOUNT_PLANS.P_MAX.tiers[0].cents)}/mo)</dt>
                    <dd className={styles.sageVal}>Included</dd>
                  </div>
                </dl>
                <p>
                  Flat per account. Deterministic briefs, GBP audits, and client reports charge 0 extra phone sessions and 0 model tokens.
                </p>
              </aside>
            </div>

            <div className={styles.kpiStrip}>
              <div className={styles.tile}>
                <p className={`${styles.tileNum} ${styles.tileAccent}`}>2 loops</p>
                <p className={styles.tileLabel}>Fast pre-deploy kill-gate + 14-day real-phone Slow Loop</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>ColBERT</p>
                <p className={styles.tileLabel}>Late-interaction MaxSim + reranker scores edits before ship</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>Dual-UCB</p>
                <p className={styles.tileLabel}>Contextual multi-armed bandit pooled by vertical × intent</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>14 days</p>
                <p className={styles.tileLabel}>Isolated single-arm DiD attribution vs. local competitors</p>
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
                <h2>Other tools wrap ChatGPT around a scraper. We built the whole machine.</h2>
              </div>
              <p>
                You can’t buy real-time adaptation from a prompt library. Owning capture, scoring, selection, and attribution in one closed loop is why nothing on the market comes close.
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
              <div className={styles.figureBar}>TABLE 1 // RENTED-API WRAPPERS VS. STAKEOUT PROPRIETARY AI INFRASTRUCTURE</div>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: '22%' }}>Layer</th>
                      <th scope="col" style={{ width: '36%' }}>Typical AI rewriter / prompt wrapper</th>
                      <th scope="col" style={{ width: '42%' }}>Stakeout Office Infrastructure</th>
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
                <h2>Score every edit before it goes live. Train the bandit on real 5G outcomes.</h2>
              </div>
              <p>
                Simulated LLM judges hallucinate what Google wants. We separate fast pre-flight filtering from slow real-device truth so bad edits never ship and winning strategies compound.
              </p>
            </div>

            <div className={styles.loopGrid}>
              {/* Fast Loop */}
              <article className={styles.loopCard}>
                <div className={styles.loopTop}>
                  <span className={styles.loopBadgeFast}><Zap size={13} /> LOOP 01 // FAST LOOP · SECONDS</span>
                  <span className={styles.loopMeta}>Pre-deploy kill-gate</span>
                </div>
                <h3>ColBERT MaxSim + Reranker Scoring Before Anything Ships</h3>
                <p className={styles.loopLead}>
                  Most SEO tools either don’t score edits or rely on single-vector cosine similarity — compressing an entire 1,500-word service page into one blurry average that misses specific local proof. Our Fast Loop runs <strong>ColBERT-style late-interaction MaxSim (BGE-M3)</strong> — scoring token-level alignment between the exact local query and every phrase in your candidate rewrite — followed by a <strong>cross-encoder BGE Reranker</strong> that reads query and page jointly, plus deterministic fidelity and schema checks.
                </p>
                <div className={styles.plainEnglish}>
                  <span>IN PLAIN ENGLISH // WHY THIS MATTERS</span>
                  <p>
                    Think of it as a <strong>flight simulator before takeoff</strong>. Instead of letting AI overwrite a client’s money page and praying Google doesn’t drop it from #2 to #9, we stress-test every edit in seconds before it goes live. If a draft weakens relevance, hallucinates a stat, or alters NAP/schema, it gets killed automatically — before your client ever loses a phone call.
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
                  <ShieldCheck size={14} /> Only candidates that clear every safety gate reach the bandit selector and human approval.
                </p>
              </article>

              {/* Slow Loop */}
              <article className={`${styles.loopCard} ${styles.loopCardSlow}`}>
                <div className={styles.loopTop}>
                  <span className={styles.loopBadgeSlow}><Timer size={13} /> LOOP 02 // SLOW LOOP · 14 DAYS</span>
                  <span className={styles.loopMeta}>Real 5G ground truth</span>
                </div>
                <h3>14-Day Isolated Window + Real-Phone Difference-in-Differences</h3>
                <p className={styles.loopLead}>
                  Single-loop AI tools grade their own homework with an LLM simulator — measuring only what ChatGPT <em>thinks</em> Google wants. We separate <strong>speed</strong> from <strong>ground truth</strong>: Stakeout locks the target URL or listing to <strong>one isolated arm for 14 days</strong>, then pulls live 5G Android geo-grid captures to measure causal <strong>Difference-in-Differences (DiD)</strong> lift against matched local competitors.
                </p>
                <div className={styles.plainEnglish}>
                  <span>IN PLAIN ENGLISH // WHY THIS MATTERS</span>
                  <p>
                    If you change five things on a site in one week and rankings move, nobody knows what actually worked — or what broke it. Locking one clean move for 14 days and comparing your client against rivals in the exact same neighborhood on real phones proves <strong>true cause and effect</strong>, even when Google rolls out an algorithm update mid-month.
                  </p>
                </div>
                <div className={styles.formulaBox}>
                  <span className={styles.formulaLabel}>COMPOSITE SLOW-LOOP REWARD (DiD)</span>
                  <code>
                    R = 0.45·ΔCite<sub>DiD</sub> + 0.25·ΔProm + 0.15·ΔMapSoLV + 0.15·ΔTurn2 − λ·I(OrganicDrop &gt; 2)
                  </code>
                </div>
                <ul className={styles.loopBullets}>
                  <li><Check size={15} /> Subtracts local competitor movement (DiD) so market-wide Google updates don’t corrupt learning.</li>
                  <li><Check size={15} /> Any organic rank drop beyond 2 spots triggers a hard safety penalty and blocks strategy promotion.</li>
                  <li><Check size={15} /> Verified wins update the bandit and promote reusable edit patterns into strategy memory.</li>
                </ul>
              </article>
            </div>

            {/* Multi-Armed Bandit Engine Card */}
            <div className={styles.banditBox}>
              <div className={styles.banditCopy}>
                <p className={styles.eyebrow}><Cpu size={13} /> OUR OWN MULTI-ARMED BANDIT // DUAL-UCB + LINUCB</p>
                <h3>Every client makes the next client smarter — without leaking client data.</h3>
                <p>
                  Instead of running the same static checklist on every account, our <strong>Contextual Dual-UCB / LinUCB bandit</strong> models both expected real-phone lift and uncertainty for every intervention arm, pooling anonymized priors by <strong>vertical × search intent</strong> (for example, <code>plumbing × emergency_service</code> or <code>personal_injury × city_hub</code>). It balances safe exploration of untested plays with exploiting proven winners, while hierarchical strategy memory promotes only verified 14-day winning edit patterns.
                </p>
                <div className={styles.plainEnglish}>
                  <span>IN PLAIN ENGLISH // WHY A MULTI-ARMED BANDIT MATTERS</span>
                  <p>
                    Imagine 10 different SEO levers — GBP Q&amp;As, local proof-of-presence blocks, pricing tables, schema, review prompts — and the payoff of each lever shifts whenever Google changes AI Overviews. A static tool pulls the exact same lever forever. A <strong>multi-armed bandit</strong> watches which levers are actually paying out <em>right now</em> for plumbers vs. law firms, tests promising new moves without risking your winners, and lets every new client start with what already works — without ever sharing private client data.
                  </p>
                </div>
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
                Every desk reads frozen, authorized account sources (scans, GBP, Search Console, GA4) and outputs structured tables with clickable device evidence — zero extra phone sessions.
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
                  <li><Check size={16} /> All 7 specialist intelligence desks live immediately</li>
                  <li><Check size={16} /> ColBERT-style MaxSim + Reranker pre-deploy scoring &amp; safety gates</li>
                  <li><Check size={16} /> Contextual Dual-UCB bandit + 14-day DiD slow-loop learning</li>
                  <li><Check size={16} /> 0 extra phone sessions and 0 token charges on verified briefs</li>
                  <li><Check size={16} /> Approval-gated GBP review replies, descriptions &amp; posts</li>
                  <li><Check size={16} /> Cancel anytime — saved briefs and receipts stay accessible</li>
                </ul>
                <a href={HREF.officeBuy} className={styles.btnPrimary} style={{ width: '100%', marginTop: 'auto' }}>
                  Unlock Stakeout Office <ArrowRight size={16} />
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
                  <li><Check size={16} /> {ACCOUNT_PLANS.P_MAX.points.toLocaleString('en-US')} real-phone sessions / month (2-month rollover)</li>
                  <li><Check size={16} /> {ACCOUNT_PLANS.P_MAX.briefs} Revenue Reports / month + white-label domain</li>
                  <li><Check size={16} /> Unlimited tracked businesses &amp; unlimited team seats</li>
                  <li><Check size={16} /> Priority 5G phone queue, live embeds, and scan webhooks</li>
                </ul>
                <a href={HREF.plans} className={styles.btnQuiet} style={{ width: '100%', marginTop: 'auto' }}>
                  Start Agency Max <ArrowRight size={16} />
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFoot note="Stakeout Office prices in US dollars. Deterministic specialist briefs use zero phone sessions and zero model tokens." />
    </div>
  );
}
