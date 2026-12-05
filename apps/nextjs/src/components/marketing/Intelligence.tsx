import Link from 'next/link';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import { SiteHeader, SiteFooter } from './SiteChrome';
import './marketing.css';
import { LAB, LAB_OPTIONS, usd } from '@/lib/labOffer';
import HuntingtonForecast, { ForecastMini } from './briefings/HuntingtonForecast';

/** Briefings whose body is its own component, by slug. */
const BODIES: Record<string, () => React.ReactNode> = { 'huntington-call-click-forecast': HuntingtonForecast };
import { BRIEFINGS, CATEGORIES, TEST_LAB_PATH, categoryLabel, isPlaceholder, type Briefing, type BriefingCategory } from '@/lib/intelligence';

/**
 * Stakeout Intelligence (/intelligence): the research hub and its briefings. Every visual is a
 * chart, a grid or a capture; numbers, briefing ids and specs are set in monospace. Its own palette:
 * zinc greys, amber for actions and briefing ids, the site orange for telemetry and status labels.
 */
const wrap = 'mx-auto w-full max-w-[1180px] px-6';
const mono = "font-['JetBrains_Mono',ui-monospace,monospace]";
const muted = 'text-[#a1a1aa]';
const dim = 'text-[#8e8e99]';
const line = 'border-[#27272a]';
const btn = 'inline-flex min-h-[50px] items-center justify-center rounded-[10px] bg-[#fbbf24] px-[22px] text-base font-bold text-[#09090b] hover:bg-[#fcd34d]';
const ghost = `inline-flex min-h-[48px] items-center justify-center rounded-[10px] border ${line} px-[18px] text-[15px] font-semibold text-[#f4f4f5] hover:border-[#52525b]`;

/** A 5×5 grid of search points: the lit ones showed an AI Overview. An illustration of the pattern, not a scan. */
function CanaryGrid({ lit = [6, 13, 22], label }: { lit?: number[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="grid grid-cols-5 gap-2">
      {Array.from({ length: 25 }, (_, i) => (
        <span key={i} className={'h-[26px] w-[26px] rounded-full ' + (lit.includes(i) ? 'bg-[#fbbf24] shadow-[0_0_0_5px_rgba(251,191,36,0.18)]' : 'bg-[#3f3f46]')} />
      ))}
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className={`border-l ${line} px-[18px] py-4`}>
      <p className={`${mono} text-xs tracking-[0.06em] ${dim}`}>{k}</p>
      <p className={`${mono} mt-2 text-base font-bold`}>{v}</p>
    </div>
  );
}

const month = (iso?: string) => (iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'In progress');

export function IntelligenceHub({ receipts, filter }: { receipts: number | null; filter: BriefingCategory | null }) {
  const lead = BRIEFINGS[0];
  const shown = filter ? BRIEFINGS.filter((b) => b.category === filter) : BRIEFINGS;
  const chip = (on: boolean) => `inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[15px] font-bold ${on ? 'border-[#fbbf24] text-[#f4f4f5]' : `${line} ${muted} hover:text-white`}`;
  return (
    <div className="mk min-h-screen bg-[#09090b] text-[#f4f4f5]">
      <SiteHeader current="intelligence" />
      <main className="pb-16">
        <section className={wrap + ' pt-[52px]'}>
          <p className={`${mono} text-[13px] tracking-[0.08em] text-[#FF6A28]`}>STAKEOUT INTELLIGENCE DIVISION // LIVE MOBILE TELEMETRY</p>
          <h1 className="mt-4 text-[clamp(40px,5.6vw,62px)] font-extrabold leading-[1.04] tracking-[-0.025em]">Empirical 5G Search Intelligence.</h1>
          <p className={`mt-[18px] max-w-[44em] text-[19px] leading-[1.55] ${muted}`}>Device-observed SERP telemetry, split-test variance audits, and predictive ML models built on real Android hardware, never desktop scrapers or spoofed URLs.</p>
          <div className={`mt-[30px] grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] rounded-xl border border-l-0 ${line} bg-[#18181b]`}>
            <Stat k="OBSERVATION NETWORK" v="Mobile data / real Android" />
            <Stat k="SPOOFED PARAMS (&uule)" v="0% (phone GPS)" />
            <Stat k="VERIFIED DOM / VIDEO RECEIPTS" v={receipts === null ? 'Counting' : receipts.toLocaleString('en-US') + '+'} />
            <Stat k="LATEST BRIEFING" v={`${lead.id} (${month(lead.published)})`} />
          </div>
        </section>

        <section className={wrap + ' mt-[34px]'}>
          <div className="flex flex-wrap items-center gap-[30px] rounded-2xl border border-[#fbbf24] bg-[#16130a] p-[30px]">
            <div className="min-w-0 flex-[1_1_480px]">
              <p className={`${mono} text-[13px] tracking-[0.04em] ${dim}`}>BRIEFING {lead.id} • {categoryLabel(lead.category).toUpperCase()} • {lead.spec.toUpperCase()}</p>
              <h2 className="mt-3 text-[30px] font-extrabold leading-[1.18]">{lead.title}</h2>
              <p className={`mt-3.5 text-[17px] leading-[1.6] ${muted}`}>{lead.question}</p>
              <a href={'/intelligence/' + lead.slug} className={btn + ' mt-5'}>Read Full Briefing</a>
            </div>
            <div className={`flex flex-none flex-col items-center gap-4 rounded-[14px] border ${line} bg-[#09090b] p-6`}>
              {lead.slug === 'aio-position-zero' ? (
                <div className="w-[260px] max-w-full">
                  <p className={`${mono} text-[44px] font-bold leading-none`}>319 <span className={`text-xl ${dim}`}>/ 889</span></p>
                  <p className={`mt-2 text-sm leading-[1.5] ${muted}`}>known Chrome AI Overview openings name a business. The rest are generic or have no introductory prose.</p>
                </div>
              ) : lead.slug === 'huntington-call-click-forecast' ? <ForecastMini /> : <CanaryGrid label="An illustration: a 5 by 5 grid of search points where three showed an AI Overview" />}
              <span className={`${mono} rounded-md border border-[#FF6A28]/40 bg-[#FF6A28]/10 px-2.5 py-[5px] text-xs text-[#ff8a57]`}>{lead.slug === 'aio-position-zero' ? '195 screenshots and 4 recordings included' : 'Chrome video and page receipts on every pin'}</span>
            </div>
          </div>
        </section>

        <section className={wrap + ' mt-10'}>
          <nav aria-label="Briefing categories" className="flex flex-wrap gap-2.5">
            <Link href="/intelligence" className={chip(!filter)} aria-current={!filter ? 'page' : undefined}>All Briefings</Link>
            {CATEGORIES.map((c) =>
              c.soon ? (
                <span key={c.key} className={chip(false) + ' ' + dim}>{c.label} <span className="rounded-full bg-[#27272a] px-2 py-0.5 text-xs font-semibold">Soon</span></span>
              ) : (
                <Link key={c.key} href={'/intelligence?category=' + c.key} className={chip(filter === c.key)} aria-current={filter === c.key ? 'page' : undefined}>{c.label}</Link>
              ),
            )}
          </nav>
          <ul className={`mt-[18px] border-b ${line}`}>
            {shown.map((b) => (
              <li key={b.id}>
                <a href={'/intelligence/' + b.slug} className={`flex flex-wrap items-center gap-x-6 gap-y-2 border-t ${line} px-1 py-5 hover:bg-white/[0.03]`}>
                  <span className={`${mono} flex-[0_0_230px] text-[13px] tracking-[0.04em] ${dim}`}><span className="text-[#fbbf24]">{b.id}</span> | {categoryLabel(b.category).toUpperCase()}</span>
                  <span className="min-w-0 flex-[1_1_380px] text-[19px] font-bold leading-[1.3]">{b.title}</span>
                  <span className={`${mono} flex-[0_1_260px] text-xs ${dim}`}>{isPlaceholder(b) ? <span className="font-bold tracking-[0.08em] text-[#FF6A28]">COMING SOON</span> : b.spec}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className={wrap + ' mt-12'}>
          <div className={`rounded-2xl border ${line} p-6`}>
            <h2 className="text-[22px] font-extrabold">About these tests</h2>
            <p className={`mt-2.5 max-w-[46em] text-base leading-[1.6] ${muted}`}>Every briefing is built from searches run in Chrome on real Android phones, each placed by the phone’s own GPS at a point on a grid. Each search keeps its screen recording and the page as the phone showed it, so a finding can be traced back to what was on the glass.</p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function Protocol() {
  return (
    <details className={`mt-10 rounded-xl border ${line} px-[18px] py-4`}>
      <summary className="cursor-pointer text-base font-bold">Hardware and chain-of-custody protocol</summary>
      <ul className={`mt-3.5 flex list-disc flex-col gap-2 pl-5 text-base leading-[1.6] ${muted}`}>
        <li>Searches run in Chrome on Android phones, one search per grid point.</li>
        <li>Location is the phone’s own GPS, set to the grid point. No location parameter is added to the search address.</li>
        <li>Each search goes out over a mobile data connection, and its exit address is checked before and after the search.</li>
        <li>Every search keeps a screen recording and the page snapshots the phone produced, stored with a fingerprint so they can be re-checked.</li>
        <li>A search that cannot be verified is thrown away and run again. It is never counted.</li>
      </ul>
    </details>
  );
}

export function BriefingPage({ b }: { b: Briefing }) {
  const placeholder = isPlaceholder(b);
  const next = BRIEFINGS[(BRIEFINGS.indexOf(b) + 1) % BRIEFINGS.length];
  return (
    <div className="mk min-h-screen bg-[#09090b] text-[#f4f4f5]">
      <SiteHeader current="intelligence" />
      <main className={wrap + ' flex flex-wrap items-start gap-10 pb-16 pt-10'}>
        <article className={'min-w-0 ' + (b.wide ? 'flex-[1_1_100%]' : 'flex-[999_1_560px]')}>
          <p className={`${mono} text-[13px] tracking-[0.04em] ${dim}`}><Link href="/intelligence" className="underline underline-offset-4 hover:text-white">INTELLIGENCE</Link> / {b.id} / {categoryLabel(b.category).toUpperCase()} / {month(b.published).toUpperCase()}</p>
          {placeholder && <p className={`${mono} mt-4 inline-block rounded-md bg-[#FF6A28] px-3 py-1.5 text-sm font-bold tracking-[0.08em] text-[#09090b]`}>COMING SOON</p>}
          <h1 className="mt-3.5 max-w-[22em] text-[clamp(32px,4.6vw,46px)] font-extrabold leading-[1.1] tracking-[-0.02em]">{b.title}</h1>

          <div className={`mt-6 max-w-[800px] rounded-xl border ${line} bg-[#0c0c0e] px-[18px] pb-3 pt-1.5`}>
            <p className={`${mono} mb-2 mt-3 text-xs tracking-[0.06em] text-[#FF6A28]`}>DATASET SPEC</p>
            {(b.dataset ?? [['Status', b.spec], ['Device profile', 'Android / Chrome'], ['Location', 'Phone GPS at each grid point'], ['Target surface', 'Mobile Chrome results page']]).map(([k, v]) => (
              <div key={k} className={`${mono} flex justify-between gap-4 border-t ${line} py-[9px] text-[13px]`}><span className={dim}>{k}</span><span className="text-right">{v}</span></div>
            ))}
          </div>

          {b.youtube && (
            <div className={`mt-[22px] aspect-video overflow-hidden rounded-[14px] border ${line}`}>
              <iframe className="h-full w-full" src={'https://www.youtube-nocookie.com/embed/' + b.youtube} title={b.title + ': walk-through'} allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen />
            </div>
          )}

          <div className="mt-[22px] max-w-[800px] rounded-[14px] border border-[#fbbf24] bg-[#16130a] p-6">
            <p className={`${mono} text-xs tracking-[0.06em] text-[#fbbf24]`}>{b.verdict ? 'EXECUTIVE VERDICT' : 'WHAT THIS BRIEFING TESTS'}</p>
            {b.verdict ? (
              <ul className="mt-3 flex list-disc flex-col gap-2.5 pl-5 text-[17px] leading-[1.55]">{b.verdict.map((v) => <li key={v}>{v}</li>)}</ul>
            ) : (
              <p className="mt-3 text-[17px] leading-[1.6]">{b.question}</p>
            )}
          </div>

          {placeholder ? (
            <div className={`mt-[22px] rounded-[14px] border border-dashed ${line} p-6`}>
              <h2 className="text-[22px] font-extrabold">Coming soon</h2>
              <p className={`mt-2.5 text-base leading-[1.6] ${muted}`}>The verdict, the charts and the receipts go up here once the dataset is counted. No finding is stated on this page until then.</p>
            </div>
          ) : BODIES[b.slug] ? (
            BODIES[b.slug]()
          ) : (
            b.sections!.map((s) => (
              <section key={s.heading}>
                <h2 className="mt-11 text-[26px] font-extrabold leading-[1.2]">{s.heading}</h2>
                {s.paragraphs.map((t) => <p key={t.slice(0, 40)} className={`mt-3.5 text-[17px] leading-[1.65] ${muted}`}>{t}</p>)}
              </section>
            ))
          )}

          <Protocol />

          <div className="mt-[34px] grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4">
            <div className={`rounded-[14px] border ${line} bg-[#18181b] p-6`}>
              <p className={`text-sm ${dim}`}>For agencies and their clients</p>
              <p className="mt-2 text-[19px] font-bold leading-[1.35]">Explore local advertising, AI search visibility, and citation fulfillment.</p>
              <Link href="/services" className={ghost + ' mt-4'}>View white-label services</Link>
              <p className={`mt-3 text-sm ${dim}`}>Sign in to your Stakeout account to view scopes and order.</p>
            </div>
            <div className={`rounded-[14px] border ${line} bg-[#18181b] p-6`}>
              <p className={`text-sm ${dim}`}>For operators</p>
              <p className="mt-2 text-[19px] font-bold leading-[1.35]">A three-month mastermind with private mobile telemetry testing: a live session every two weeks and a vote on every new test.</p>
              <p className={`${mono} mt-2 text-[13px] ${muted}`}>Included when you pay three months of any Stakeout plan, from {usd(LAB_OPTIONS[0].cents)} · doors close {LAB.closesLabel}</p>
              <Link href={TEST_LAB_PATH} className={ghost + ' mt-4'}>See the Stakeout Test Lab</Link>
            </div>
          </div>
          <p className={`mt-7 text-[15px] ${dim}`}>Next briefing: <a href={'/intelligence/' + next.slug} className={`${muted} underline underline-offset-4 hover:text-white`}>{next.title}</a></p>
        </article>

        <aside className={`rounded-[14px] border ${line} bg-[#18181b] p-6 ${b.wide ? 'max-w-[520px] flex-[1_1_100%]' : 'max-w-[340px] flex-[1_1_280px] lg:sticky lg:top-24'}`}>
          <p className="text-[22px] font-extrabold leading-[1.2]">Stop Auditing Desktop Ghosts.</p>
          <p className={`mt-2.5 text-[15px] leading-[1.6] ${muted}`}>See what real phones render in your market, with a video and page receipt on every pin.</p>
          <Link href="/pocket-test" className={btn + ' mt-[18px] w-full'}>Run a $1 Pocket Test</Link>
          <Link href="/pricing" className={ghost + ' mt-2.5 w-full'}>View Platform Plans</Link>
        </aside>
      </main>
      <SiteFooter />
    </div>
  );
}
