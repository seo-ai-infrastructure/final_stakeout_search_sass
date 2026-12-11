'use client';

import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  FileText,
  MapPin,
  Radar,
  Search,
  Sparkles,
  Target,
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
    summary: 'Separates real demand shifts from measurement noise with daily variance tracking, bounded segment contributions, and explicit missingness reporting.',
    deliverable: 'Measurement quality audit + anomaly breakdown + daily coverage log',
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
    summary: 'Separates AI Overview presence, business naming, featuring, listing citations, and website citations — backed by exact captured text and pin receipts.',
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
  const [activeId, setActiveId] = useState(DESKS[0].id);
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
            <p className={styles.eyebrow}>STAKEOUT OFFICE // SEVEN SPECIALIST DESKS</p>
            <div className={styles.mastheadGrid}>
              <div>
                <h1 className={styles.headline}>
                  Seven specialist desks,
                  <em>built on your real-phone evidence.</em>
                </h1>
                <p className={styles.standfirst}>
                  Turn completed Stakeout phone scans, connected Google Business Profiles, Search Console, and GA4 into client-ready intelligence briefs, approval-gated drafts, and automated future scan reviews — using <strong>zero extra phone sessions</strong>.
                </p>
                <div className={styles.heroActions}>
                  <a href={HREF.officeBuy} className={styles.btnPrimary}>
                    Unlock Stakeout Office · {usd(monthly)}/mo <ArrowRight size={16} />
                  </a>
                  <a href="#pricing" className={styles.btnQuiet}>
                    Compare add-on vs. Agency Max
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
                  Flat per account. Deterministic briefs, GBP audits, and client reports charge 0 phone sessions and 0 model tokens.
                </p>
              </aside>
            </div>

            <div className={styles.kpiStrip}>
              <div className={styles.tile}>
                <p className={styles.tileNum}>7</p>
                <p className={styles.tileLabel}>specialist workflows live on one workspace</p>
              </div>
              <div className={styles.tile}>
                <p className={`${styles.tileNum} ${styles.tileAccent}`}>0</p>
                <p className={styles.tileLabel}>phone sessions charged per brief or audit</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>100%</p>
                <p className={styles.tileLabel}>frozen pin-level receipts &amp; source provenance</p>
              </div>
              <div className={styles.tile}>
                <p className={styles.tileNum}>20/day</p>
                <p className={styles.tileLabel}>opt-in automatic briefs on future scans</p>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive 7-Desk Dossier Inspector */}
        <section className={styles.section} id="desks">
          <div className={styles.container}>
            <div className={styles.sectionHeader}>
              <div>
                <p className={styles.eyebrow}>INSIDE THE WORKSPACE // NO CARTOONS, PURE EVIDENCE</p>
                <h2>Inspect all seven intelligence desks.</h2>
              </div>
              <p>
                Every desk reads frozen, authorized account sources and outputs structured findings, tables, and clickable device receipts.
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
                <h2>Add Stakeout Office to any account, or get it included in Agency Max.</h2>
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
                  <li><Check size={16} /> 0 extra phone sessions and 0 token charges on verified briefs</li>
                  <li><Check size={16} /> Approval-gated GBP review replies, descriptions &amp; posts</li>
                  <li><Check size={16} /> Automatic future scan reviews (up to 20 briefs / day)</li>
                  <li><Check size={16} /> Optional BYOK or managed AI interpretation on Visibility briefs</li>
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
