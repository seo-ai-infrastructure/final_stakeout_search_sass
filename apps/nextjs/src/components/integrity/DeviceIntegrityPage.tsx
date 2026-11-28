import { ArrowRight, ArrowUpRight, Check, ShieldCheck, X } from 'lucide-react';
import { Bet } from '../home/Bet';
import { SiteFoot } from '../marketing/SiteKit';
import { HREF } from '../marketing/links';
import PocketBanner from '../pocket/PocketBanner';
import '../marketing/site.css';
import { ProofZoom } from './ProofZoom';
import { SHOTS } from './shots';

const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const SO = { minHeight: 0, background: 'transparent' } as const;
const NAV = [['why-trackers-lie', 'Why Trackers Lie'], ['client-reports', 'Client & AI Reports'], ['mcp', 'AI Agents & MCP'], ['founder-proof', 'Founder Proof'], ['pricing', 'Pricing']] as const;
const VERDICTS_URL = 'https://developer.android.com/google/play/integrity/verdicts';

const TILES = [
  { label: 'Play Integrity', value: '3 of 3', sub: 'Basic, Device and Strong' },
  { label: 'Root check', value: '11 of 11 clean', sub: 'No su binary, root apps or test keys' },
  { label: 'Location', value: 'No uule', sub: 'Set on the phone, on a US 5G line' },
  { label: 'Google account', value: 'Signed in', sub: 'On every phone, set up by hand' },
];

/** The three labels on the phone's screen, with what Google's documentation says each one means. */
const VERDICTS = [
  { code: 'MEETS_BASIC_INTEGRITY', means: 'The phone passes Google’s basic system checks.' },
  { code: 'MEETS_DEVICE_INTEGRITY', means: 'A genuine, Play Protect certified Android device.' },
  { code: 'MEETS_STRONG_INTEGRITY', means: 'Hardware-backed verified boot with a locked OEM bootloader.' },
];

/** The eleven checks, spelled as the checker app shows them. */
const ROOT_CHECKS = ['Root Management Apps', 'Potentially Dangerous Apps', 'Root Cloaking Apps', 'TestKeys', 'BusyBoxBinary', 'SU Binary', '2nd SU Binary check', 'For RW Paths', 'Dangerous Props', 'Root via native check', 'SE linux Flag Is Enabled'];

const ROWS = [
  { signal: 'Play Integrity verdict', legacy: 'None. A server has no device to check', rooted: 'Fails Device and Strong: an unlocked bootloader can’t pass verified boot', us: 'Basic, Device and Strong' },
  { signal: 'System and bootloader', legacy: 'A Linux server sending a mobile user-agent', rooted: 'Unlocked bootloader with su or Magisk hooks', us: 'Unrooted: 11 of 11 root checks pass' },
  { signal: 'Where the search starts', legacy: 'A uule parameter, or coordinates sent to a Maps API', rooted: 'A root-level GPS hook', us: 'The phone’s own location, read by Chrome with location permission' },
  { signal: 'Google account', legacy: 'Logged out, from a data-center address', rooted: 'Frequent CAPTCHAs and throttled sessions', us: 'Signed in on every phone, set up by hand' },
  { signal: 'AI Overviews and map pack', legacy: 'Misses mobile AI Overviews and 1-Box hijacks', rooted: 'Results page features come and go', us: 'The whole page on video, checked against your own phone for $1' },
];

/** The Device Integrity Report: the two checks run on the phones, what each one shows, and the $1 test that settles the rest. */
export default function DeviceIntegrityPage({ pocket }: { pocket: boolean }) {
  const orange = 'inline-flex items-center justify-center gap-2 bg-[#FF6A28] hover:bg-[#ff7b40] text-white font-bold shadow-xl shadow-[#FF6A28]/25 transition-all cursor-pointer';
  return (
    <div className="min-h-screen bg-[#090E14] text-slate-100 antialiased selection:bg-[#FF6A28]/30 selection:text-white overflow-x-clip" style={{ fontFamily: FONT }}>
      <header className="sticky top-0 z-40 bg-[#090E14]/90 backdrop-blur-md border-b border-[#1E2B38]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a href="/" aria-label="Stakeout Search home" className="flex items-center gap-2.5 group">
            <img src="/brand/stakeout-mark.png" alt="" width={28} height={28} className="w-7 h-7 group-hover:scale-105 transition-transform" />
            <div className="leading-none">
              <span className="font-extrabold tracking-tight text-white text-[17px]">STAKEOUT</span>
              <span className="block font-mono text-[8.5px] tracking-[0.38em] text-[#FF8A4F] font-bold mt-0.5">SEARCH</span>
            </div>
          </a>
          <nav aria-label="Sections" className="hidden lg:flex items-center gap-6 text-[13.5px] font-medium text-slate-300">
            {NAV.map(([id, label]) => <a key={id} href={id === 'mcp' ? HREF.mcp : '/#' + id} className="hover:text-white transition-colors">{label}</a>)}
          </nav>
          <div className="flex items-center gap-4">
            <a href={HREF.login} className="hidden sm:inline-block text-[13px] font-medium text-slate-400 hover:text-white transition-colors">Log in</a>
            <Bet pocket={pocket} href="/#pricing" off={<>See plans</>} className="inline-flex items-center gap-1.5 bg-[#FF6A28] hover:bg-[#ff7b40] text-white font-semibold text-[13px] px-4 py-2 min-h-[40px] rounded-lg shadow-lg shadow-[#FF6A28]/25 transition-all active:scale-[0.99] cursor-pointer whitespace-nowrap">
              <span>Test Your Pocket · $1</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Bet>
          </div>
        </div>
      </header>

      <main>
        <section className="relative pt-12 pb-14 lg:pt-20 lg:pb-20 overflow-hidden border-b border-[#1E2B38]">
          <div aria-hidden="true" className="pointer-events-none absolute -top-36 left-1/4 w-[620px] h-[420px] rounded-full bg-emerald-500/[0.07] blur-[130px]" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#111923] border border-[#1E2B38]">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.11em] text-emerald-300">Device Integrity Report<span className="hidden sm:inline"> • Checked on the Phones</span></span>
            </div>
            <h1 className="mt-5 max-w-4xl text-[30px] sm:text-[42px] lg:text-[48px] font-extrabold tracking-[-0.035em] leading-[1.07] text-white">
              Why Legacy Rank Trackers Lie—And How We Prove <span className="text-[#FF6A28]">Real Device Integrity.</span>
            </h1>
            <p className="mt-5 max-w-3xl text-[15.5px] sm:text-[17px] text-slate-300 leading-[1.6]">
              Desktop scrapers, Maps-only APIs and <code className="rounded bg-[#111923] border border-[#1E2B38] px-1.5 py-0.5 font-mono text-[13px] text-emerald-300">uule</code> location parameters don’t look like a customer’s phone, because they aren’t one. Stakeout runs every search in Chrome on <strong className="text-white font-semibold">unrooted, signed-in Android phones</strong> that pass all three tiers of Google’s Play Integrity check. Both screenshots below were taken on those phones.
            </p>

            <dl className="mt-9 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {TILES.map((t) => (
                <div key={t.label} className="rounded-xl bg-[#111923] border border-[#1E2B38] p-4">
                  <dt className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">{t.label}</dt>
                  <dd className="mt-1.5 text-lg sm:text-xl font-bold text-emerald-400">{t.value}</dd>
                  <dd className="mt-0.5 text-xs text-slate-400 leading-snug">{t.sub}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
          <div className="max-w-3xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Fleet Play Integrity Verdict &amp; Zero-Root Audit</h2>
            <p className="mt-3 text-slate-400 leading-relaxed">Two screenshots taken on Stakeout’s phones with public checker apps: Google’s own verdict on the device, and an eleven-point search for root.</p>
          </div>

          <div className="mt-10 grid lg:grid-cols-2 gap-6 lg:gap-8 items-stretch">
            <article className="rounded-2xl bg-[#111923] border border-[#1E2B38] p-5 sm:p-7">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#1E2B38]">
                <div>
                  <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">Proof 01 • Google Play Services</span>
                  <h3 className="mt-1 text-xl font-bold text-white">Play Integrity API Verdict</h3>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-semibold text-emerald-300 whitespace-nowrap"><Check className="w-3.5 h-3.5" aria-hidden="true" /> 3 / 3 Passed</span>
              </div>
              <div className="mt-6 flex flex-col sm:flex-row gap-6">
                <ProofZoom shot={SHOTS.play} label="Play Integrity API verdict" />
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-white">What each verdict means, in Google’s documentation</p>
                  <ul className="mt-3 space-y-3.5">
                    {VERDICTS.map((v) => (
                      <li key={v.code} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <span className="min-w-0">
                          <code className="block font-mono text-[11.5px] font-semibold text-emerald-300 break-words">{v.code}</code>
                          <span className="block mt-0.5 text-[13px] text-slate-300 leading-relaxed">{v.means}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 text-[13px] text-slate-400 leading-relaxed">Rooting a phone normally means unlocking its bootloader, which fails verified boot. An emulator or a headless browser has no certified device to check at all.</p>
                  <a href={VERDICTS_URL} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#FF8A4F] hover:text-white transition-colors">Read Google’s verdict definitions <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /></a>
                </div>
              </div>
            </article>

            <article className="rounded-2xl bg-[#111923] border border-[#1E2B38] p-5 sm:p-7">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#1E2B38]">
                <div>
                  <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-sky-400">Proof 02 • System Binary Inspection</span>
                  <h3 className="mt-1 text-xl font-bold text-white">11-Point Root Check</h3>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 border border-sky-500/30 px-3 py-1 text-xs font-semibold text-sky-300 whitespace-nowrap"><Check className="w-3.5 h-3.5" aria-hidden="true" /> 11 / 11 Pass</span>
              </div>
              <div className="mt-6 flex flex-col sm:flex-row gap-6">
                <ProofZoom shot={SHOTS.root} label="11-point root check" />
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-white">All eleven checks, as the phone shows them</p>
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {ROOT_CHECKS.map((c) => (
                      <li key={c} className="inline-flex items-center gap-1.5 rounded-md bg-[#090E14] border border-[#243444] px-2.5 py-1 text-xs text-slate-300">
                        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-sky-400" />{c}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 text-[13px] text-slate-400 leading-relaxed">We never root the phones. No su binary, no BusyBox, no root-hiding apps and no writable system paths, so Chrome runs on the system the manufacturer shipped.</p>
                </div>
              </div>
            </article>
          </div>
        </section>

        <section className="border-y border-[#1E2B38] bg-[#0C121A] py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">What a Real Phone Can Show That a Scraper Can’t</h2>
              <p className="mt-3 text-slate-400 leading-relaxed">A rank is only as real as the device that searched for it. Thinking of rooting a few phones and building your own rig? The middle column is what you run into.</p>
            </div>

            <div className="mt-8 md:hidden space-y-3">
              {ROWS.map((r) => (
                <div key={r.signal} className="rounded-xl bg-[#090E14] border border-[#1E2B38] overflow-hidden">
                  <p className="px-4 pt-3.5 text-[15px] font-semibold text-white">{r.signal}</p>
                  <dl className="mt-2.5 text-[13px]">
                    <div className="flex items-start gap-2.5 px-4 py-2.5 border-t border-[#1E2B38]"><X className="w-4 h-4 text-rose-400/80 shrink-0 mt-0.5" aria-hidden="true" /><div><dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Legacy grid trackers (uule / API)</dt><dd className="mt-0.5 text-slate-400">{r.legacy}</dd></div></div>
                    <div className="flex items-start gap-2.5 px-4 py-2.5 border-t border-[#1E2B38]"><X className="w-4 h-4 text-amber-400/90 shrink-0 mt-0.5" aria-hidden="true" /><div><dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">Rooted phone farms (the DIY route)</dt><dd className="mt-0.5 text-amber-200/80">{r.rooted}</dd></div></div>
                    <div className="flex items-start gap-2.5 px-4 py-3 border-t border-emerald-500/25 bg-emerald-500/[0.07]"><Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" /><div><dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-400">Stakeout phones</dt><dd className="mt-0.5 font-medium text-emerald-300">{r.us}</dd></div></div>
                  </dl>
                </div>
              ))}
            </div>

            <div className="mt-8 hidden md:block rounded-2xl bg-[#090E14] border border-[#1E2B38] overflow-hidden">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#1E2B38] bg-[#111923] font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                    <th scope="col" className="py-4 pl-6 pr-4 w-[21%]">Signal</th>
                    <th scope="col" className="px-4 py-4 w-[24%]">Legacy grid trackers (uule / API)</th>
                    <th scope="col" className="px-4 py-4 w-[26%] text-amber-300/80">Rooted phone farms (the DIY route)</th>
                    <th scope="col" className="bg-emerald-500/10 py-4 pl-4 pr-6 text-emerald-300">Stakeout phones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2B38] text-slate-300">
                  {ROWS.map((r) => (
                    <tr key={r.signal}>
                      <th scope="row" className="py-4 pl-6 pr-4 font-semibold text-white align-top">{r.signal}</th>
                      <td className="px-4 py-4 text-slate-400 align-top"><span className="flex items-start gap-2"><X className="w-4 h-4 text-rose-400/80 shrink-0 mt-0.5" aria-hidden="true" />{r.legacy}</span></td>
                      <td className="px-4 py-4 text-amber-200/80 align-top"><span className="flex items-start gap-2"><X className="w-4 h-4 text-amber-400/90 shrink-0 mt-0.5" aria-hidden="true" />{r.rooted}</span></td>
                      <td className="bg-emerald-500/[0.05] py-4 pl-4 pr-6 font-medium text-emerald-300 align-top"><span className="flex items-start gap-2"><Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />{r.us}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-6 rounded-xl bg-[#111923] border border-[#1E2B38] p-5 sm:p-6 grid sm:grid-cols-2 gap-5 sm:gap-8">
              <div>
                <p className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">What these checks prove</p>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">The searches run on genuine, certified, unrooted Android phones with a signed-in Google account. Not an emulator, not a server dressed up as one.</p>
              </div>
              <div>
                <p className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#FF8A4F]">What they can’t prove</p>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">That our results match yours. Only your own phone can settle that, which is what the $1 Pocket Test is for.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
          <div className="rounded-3xl bg-gradient-to-b from-[#15202D] to-[#111923] border border-[#FF6A28]/35 p-8 sm:p-12 text-center">
            <span className="inline-block rounded-full bg-[#FF6A28]/15 border border-[#FF6A28]/40 px-3 py-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#FF8A4F]">Matches Your Phone or Your $1 Back</span>
            <h2 className="mt-4 text-2xl sm:text-4xl font-extrabold tracking-tight text-white"><span className="block">Don’t Trust Screenshots Alone.</span> <span className="block">Run the $1 Pocket Test.</span></h2>
            <p className="mx-auto mt-4 max-w-2xl text-base sm:text-lg text-slate-300 leading-relaxed">
              Pull out your own phone, run a live Google search from where you’re standing, and compare it side by side with a live Stakeout phone capture for $1. If our capture doesn’t match your phone on cellular in a private tab (so your own click history doesn’t skew it), email your screenshot for a full refund—and when you upgrade, <strong className="text-white">your $1 comes off your first month.</strong>
            </p>
            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
              <Bet pocket={pocket} href="/#pricing" off={<>See Monthly Plans <ArrowRight className="w-4 h-4" aria-hidden="true" /></>} className={`${orange} w-full sm:w-auto text-[15px] px-7 py-3.5 rounded-xl`}>
                Run the $1 Pocket Test <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Bet>
              <a href="/#pricing" className="inline-flex w-full sm:w-auto items-center justify-center bg-[#111923] hover:bg-[#182330] text-slate-200 border border-[#273646] font-semibold text-[14.5px] px-6 py-3.5 rounded-xl transition-colors">View Agency Plans &amp; $19 Proof Pack</a>
            </div>
          </div>
        </section>
      </main>

      <div className="so" style={SO}>
        <SiteFoot note={<>Play Integrity verdicts and root checks shown here were captured on Stakeout’s own phones.</>} />
        {pocket && <PocketBanner bar={false} />}
      </div>
    </div>
  );
}
