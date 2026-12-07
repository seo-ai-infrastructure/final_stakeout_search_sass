import type { Metadata } from 'next';
import Link from 'next/link';
import '@/components/marketing/fonts';
import { SiteHeader, SiteFooter } from '@/components/marketing/SiteChrome';
import { COURSE } from '@/lib/courseOffer';
import '@/components/marketing/marketing.css';

/**
 * /webinars: the main webinars page. The next live session at the top, then every past session
 * as a card that links to its own page, where its videos and downloads live.
 */
export const metadata: Metadata = {
  title: 'Webinars | Stakeout Search',
  description: 'Live sessions on local search and AI answers, run on real phones. Every past session keeps its videos, slides and downloads on its own page.',
  alternates: { canonical: '/webinars' },
};

/** The next live session. Registration opens when its time and page are set. */
const NEXT = { title: 'They Rank. You Get Named.', when: 'Friday, December 11, 2026', note: 'The start time and registration are coming shortly. Check back here.' };

/** Sessions that have run, newest first. A new webinar adds an entry here once it is over. */
const PAST = [
  {
    href: '/webinars/green-grids-dead-phones',
    date: 'December 3, 2026',
    title: 'Green Grids, Dead Phones: How to Generate Calls with AI Search',
    blurb: `The stream fell apart, so it became a nine-video makeup course: Green Grids, Dead Webinar. Free if you registered, $${COURSE.cents / 100} otherwise.`,
    has: ['9 videos', 'Slides', 'Chrome extension', 'Research list'],
  },
];

const wrap = 'mx-auto w-full max-w-[1120px] px-6';
const muted = 'text-[#B6BEC9]';

export default function Page() {
  return (
    <div className="mk min-h-screen bg-[#0B0F16] text-[#F4F5F7]">
      <SiteHeader />
      <main className="pb-14">
        <section className={wrap + ' pb-8 pt-12'}>
          <h1 className="text-[clamp(40px,5.6vw,60px)] font-extrabold leading-[1.05] tracking-[-0.025em]">Webinars</h1>
          <p className={'mt-3.5 max-w-[38em] text-[19px] leading-[1.55] ' + muted}>Live sessions on local search and AI answers, run on real phones. Every past session keeps its videos, slides and downloads on its own page.</p>
        </section>

        <section className={wrap}>
          <div className="rounded-2xl border border-[#FF6A28] bg-[#1a120c] p-7">
            <p className="text-sm font-bold text-[#FF6A28]">Next live session</p>
            <h2 className="mt-2 text-[30px] font-extrabold leading-[1.15]">{NEXT.title}</h2>
            <p className="mt-2.5 text-lg font-semibold">{NEXT.when}</p>
            <p className={'mt-1.5 text-base leading-[1.55] ' + muted}>{NEXT.note}</p>
          </div>
        </section>

        <section className={wrap + ' mt-11'}>
          <h2 className="mb-4 text-[26px] font-extrabold">Past sessions</h2>
          <ul className="flex flex-col gap-4">
            {PAST.map((w) => (
              <li key={w.href} className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-white/[0.12] bg-[#111722] p-6">
                <div className="min-w-0 flex-[1_1_460px]">
                  <p className="text-sm text-[#8F99A8]">{w.date}</p>
                  <h3 className="mt-1.5 text-2xl font-extrabold leading-[1.2]">{w.title}</h3>
                  <p className={'mt-2.5 text-base leading-[1.55] ' + muted}>{w.blurb}</p>
                  <ul className="mt-3.5 flex flex-wrap gap-2">
                    {w.has.map((t) => <li key={t} className={'rounded-full border border-white/[0.12] px-3 py-1 text-[13px] font-semibold ' + muted}>{t}</li>)}
                  </ul>
                </div>
                <Link href={w.href} className="inline-flex min-h-[52px] items-center rounded-xl border border-white/[0.12] px-5 text-base font-semibold text-[#F4F5F7] hover:border-white/30">Open the session</Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
