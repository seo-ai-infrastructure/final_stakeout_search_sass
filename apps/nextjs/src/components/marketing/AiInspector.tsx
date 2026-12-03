import Link from 'next/link';
import { SiteHeader, SiteFooter } from './SiteChrome';
import { INSPECTOR_VERSION, INSPECTOR_ZIP } from '@/lib/aiInspector';
import { POCKET, usd } from '@/lib/pricing';
import './marketing.css';

/** /ai-inspector: the download page for the Chrome extension, with the install steps. Open to anyone. */

const wrap = 'mx-auto w-full max-w-[1040px] px-6';
const btn = 'inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-[#FF6A28] px-6 text-[17px] font-bold text-[#1a0d05] hover:bg-[#ff7d45]';
const ghost = 'inline-flex min-h-[52px] items-center rounded-xl border border-white/[0.12] px-5 text-base font-semibold text-[#F4F5F7] hover:border-white/30';
const card = 'rounded-[14px] border border-white/[0.12] bg-[#111722]';
const muted = 'text-[#B6BEC9]';
const Code = ({ children }: { children: React.ReactNode }) => <code className="mk-mono rounded bg-white/10 px-1.5 py-0.5 text-[0.92em]">{children}</code>;

function DownloadIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" />
    </svg>
  );
}

const STEPS: [string, React.ReactNode][] = [
  ['Unzip the download', <>Extract the ZIP and keep the <strong>Stakeout-AI-Inspector</strong> folder somewhere permanent on your computer.</>],
  ['Load it in Chrome', <>Enter <Code>chrome://extensions</Code> in the address bar. Turn on <strong>Developer mode</strong>, choose <strong>Load unpacked</strong>, and select the folder that contains <Code>manifest.json</Code>.</>],
  ['Pin the inspector', <>Open Chrome’s Extensions menu and pin <strong>Stakeout AI Inspector</strong>. Reload any Google tabs that were already open.</>],
  ['Capture an AI answer', <>Search on <strong>google.com</strong>, wait for the AI Overview or AI Mode answer to finish, then press <strong>Capture this page</strong> in the extension.</>],
];
const SHOWS: [string, string][] = [
  ['Find hidden URL candidates', 'URLs embedded in the page’s AI data that have no match in the captured citations, source cards or inline links are listed first.'],
  ['See how each URL was found', 'A structured record is labelled apart from a looser nearby match, with the matching citation beside it.'],
  ['Keep your own evidence', 'Copy the filtered list or export a CSV. Full JSON keeps the original records.'],
];
const SAMPLE: [string, boolean][] = [['example-directory.com/plumbers/…', false], ['example-reviews.com/best-of/…', false], ['yourclient.com/services/…', true]];

export default function AiInspector() {
  return (
    <div className="mk min-h-screen bg-[#0B0F16] text-[#F4F5F7]">
      <SiteHeader />
      <main className="pb-14">
        <section className={wrap + ' flex flex-wrap items-center gap-10 pb-11 pt-16'}>
          <div className="min-w-0 flex-[1_1_460px]">
            <p className="text-[15px] font-semibold text-[#FF6A28]">Stakeout AI Inspector, a free Chrome extension</p>
            <h1 className="mt-3 text-[clamp(40px,6vw,62px)] font-extrabold leading-[1.04] tracking-[-0.025em]">See beyond the citations.</h1>
            <p className={'mt-[18px] max-w-[34em] text-[19px] leading-[1.55] ' + muted}>Find the URLs embedded in Google’s AI answers, see which ones never appear in the citation list, and export them for your own research.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href={INSPECTOR_ZIP} download className={btn}><DownloadIcon />Download the extension</a>
              <a href="#install" className={ghost}>How to install</a>
            </div>
            <p className="mt-3.5 text-sm text-[#8F99A8]">Version {INSPECTOR_VERSION}, ZIP, 120 KB. Chrome on desktop. No account needed.</p>
          </div>
          <div className={card + ' min-w-0 flex-[1_1_340px] rounded-2xl p-5'}>
            <p className="text-[13.5px] text-[#8F99A8]">Beyond the citations (example)</p>
            <p className="mt-2.5 text-[44px] font-extrabold tracking-[-0.02em]">14 <span className={'text-[17px] font-medium ' + muted}>hidden URL candidates</span></p>
            <ul className="mt-3.5 flex flex-col gap-2 text-[14.5px]">
              {SAMPLE.map(([url, cited]) => (
                <li key={url} className="flex justify-between gap-3 rounded-[9px] bg-white/5 px-3 py-2.5">
                  <span className="min-w-0 truncate">{url}</span>
                  <span className={'whitespace-nowrap ' + (cited ? 'text-[#86efac]' : 'text-[#FF6A28]')}>{cited ? 'cited' : 'not cited'}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px] text-[#8F99A8]">An example of the layout, not results from a real search.</p>
          </div>
        </section>

        <section id="install" className={wrap + ' scroll-mt-24'}>
          <h2 className="mb-[18px] text-[30px] font-extrabold tracking-[-0.015em]">From download to your first capture</h2>
          <ol className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3.5">
            {STEPS.map(([title, body], n) => (
              <li key={title} className={card + ' p-5'}>
                <span aria-hidden="true" className="flex h-[34px] w-[34px] items-center justify-center rounded-full border-2 border-[#FF6A28] font-extrabold">{n + 1}</span>
                <h3 className="mt-3.5 text-lg font-bold">{title}</h3>
                <p className={'mt-2 text-[15px] leading-[1.55] ' + muted}>{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={wrap + ' mt-[52px]'}>
          <h2 className="mb-[18px] text-[30px] font-extrabold tracking-[-0.015em]">What it shows you</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-7">
            {SHOWS.map(([title, body]) => (
              <div key={title} className="border-t-2 border-[#FF6A28] pt-4">
                <h3 className="text-[19px] font-bold">{title}</h3>
                <p className={'mt-2 text-[15.5px] leading-[1.6] ' + muted}>{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className={wrap + ' mt-[52px] grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4'}>
          <div className="rounded-[14px] border border-white/[0.12] p-[22px]">
            <h2 className="text-xl font-bold">Read it in context</h2>
            <p className={'mt-2.5 text-[15.5px] leading-[1.6] ' + muted}>A hidden candidate is a URL the extension found in the page with no match in the captured citations. It is a lead to investigate. It does not prove Google read or used that page.</p>
          </div>
          <div className="rounded-[14px] border border-white/[0.12] p-[22px]">
            <h2 className="text-xl font-bold">Your captures stay on your computer</h2>
            <p className={'mt-2.5 text-[15.5px] leading-[1.6] ' + muted}>Captures are saved in Chrome on your device. The extension has no analytics and uploads nothing. It runs only on Google search pages.</p>
          </div>
        </section>

        <section className={wrap + ' mt-11'}>
          <div className={card + ' flex flex-wrap items-center justify-between gap-5 rounded-2xl p-7'}>
            <div className="min-w-0 flex-[1_1_380px]">
              <h2 className="text-2xl font-extrabold">The extension shows one search on your desk.</h2>
              <p className={'mt-2 text-base leading-[1.55] ' + muted}>Stakeout Search runs the same search on real phones across a whole market.</p>
            </div>
            <Link href="/pocket-test" className={btn}>Run a {usd(POCKET.cents)} pocket test</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
