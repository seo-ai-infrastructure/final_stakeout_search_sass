'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SiteHeader, SiteFooter } from './SiteChrome';
import { COURSE, SOURCES } from '@/lib/courseOffer';
import { INSPECTOR_PAGE } from '@/lib/aiInspector';
import { gaPurchase, goPay } from '@/lib/ga';
import './marketing.css';

/**
 * /webinars/green-grids-dead-phones: the December 3 webinar's page, which now holds the makeup course. Registered for the webinar: free once signed in with that
 * email. Anyone else: a one-time payment. The admin pastes each video's YouTube link here.
 */

type Lesson = { n: number; title: string; blurb: string; youtubeId: string | null };
type View = { state: 'open' | 'pay' | 'signin'; access: 'admin' | 'free' | 'paid' | null; admin: boolean; price: number; lessons: Lesson[] };

const wrap = 'mx-auto w-full max-w-[1120px] px-6';
const btn = 'inline-flex min-h-[52px] items-center justify-center rounded-xl bg-[#FF6A28] px-6 text-[17px] font-bold text-[#1a0d05] hover:bg-[#ff7d45] disabled:cursor-wait disabled:opacity-70';
const ghost = 'inline-flex min-h-[46px] items-center rounded-xl border border-white/[0.12] px-[18px] text-[15px] font-semibold text-[#F4F5F7] hover:border-white/30 disabled:cursor-not-allowed disabled:opacity-50';
const card = 'rounded-[14px] border border-white/[0.12] bg-[#111722]';
const muted = 'text-[#B6BEC9]';
const SLIDES = '/downloads/AI-Overview-Local-SEO-Playbook.pptx';

async function api<T>(body?: Record<string, unknown>): Promise<T> {
  const r = await fetch('/api/course', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || 'Something went wrong. Try again.');
  return d as T;
}

function LessonList({ lessons, current, onPick, locked }: { lessons: Lesson[]; current: number; onPick?: (n: number) => void; locked: boolean }) {
  return (
    <aside className={card + ' min-w-0 flex-[1_1_320px] p-2.5'}>
      <p className="mx-3 mb-1.5 mt-2 text-[13px] font-semibold text-[#8F99A8]">{lessons.length} videos</p>
      <ol className="flex flex-col gap-0.5">
        {lessons.map((l) => {
          const on = !locked && l.n === current;
          const inner = (
            <>
              <span aria-hidden="true" className={'flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-sm font-bold ' + (on ? 'bg-[#FF6A28] text-[#1a0d05]' : 'border border-white/[0.12] ' + muted)}>{l.n}</span>
              <span className="min-w-0 flex-1 text-[14.5px] leading-[1.35]">
                <span className={on ? 'font-bold' : 'font-semibold'}>{l.title}</span>
                {!locked && !l.youtubeId && <span className="mt-0.5 block text-[13px] font-normal text-[#8F99A8]">Coming soon</span>}
              </span>
            </>
          );
          return (
            <li key={l.n}>
              {locked ? (
                <div className="flex items-start gap-3 rounded-[10px] p-3">{inner}</div>
              ) : (
                <button type="button" aria-current={on ? 'true' : undefined} onClick={() => onPick?.(l.n)} className={'flex w-full items-start gap-3 rounded-[10px] p-3 text-left text-[#F4F5F7] hover:bg-white/5 ' + (on ? 'bg-[#FF6A28]/[0.12]' : '')}>{inner}</button>
              )}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

export default function DeadWebinarCourse() {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [current, setCurrent] = useState(1);
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Record<number, string>>({});

  useEffect(() => {
    const paid = new URLSearchParams(window.location.search).get('paid');
    const load = () => api<View>().then((v) => { setView(v); setCurrent((v.lessons.find((l) => l.youtubeId) ?? v.lessons[0]).n); }).catch((e) => setError((e as Error).message));
    if (!paid) return void load();
    // Back from Stripe: the payment is confirmed, then the course opens.
    window.history.replaceState(null, '', COURSE.path);
    api<{ cents: number }>({ confirm: paid })
      .then((d) => { gaPurchase({ id: paid, cents: d.cents, item: 'course', category: 'one_time' }); setNote('Payment received. The course is open.'); })
      .catch((e) => setNote((e as Error).message))
      .finally(load);
  }, []);

  async function buy() {
    setBusy(true);
    setNote('');
    try {
      const d = await api<{ url?: string; open?: boolean }>({ checkout: true });
      if (d.url) return goPay(d.url, 'one_time');
      window.location.reload();
    } catch (e) {
      setNote((e as Error).message);
      setBusy(false);
    }
  }
  async function saveLink(n: number) {
    setNote('');
    try {
      setView(await api<View>({ video: n, youtube: (links[n] ?? '').trim() }));
      setLinks((l) => ({ ...l, [n]: '' }));
      setNote('Video ' + n + ' saved.');
    } catch (e) {
      setNote('Video ' + n + ': ' + (e as Error).message);
    }
  }

  const lessons = view?.lessons ?? [];
  const now = lessons.find((l) => l.n === current) ?? lessons[0];
  const next = lessons.find((l) => l.n > current);

  return (
    <div className="mk min-h-screen bg-[#0B0F16] text-[#F4F5F7]">
      <SiteHeader />
      <main className="pb-14">
        <section className={wrap + ' pb-7 pt-11'}>
          <p className="text-[15px] font-semibold text-[#FF6A28]"><Link href="/webinars" className="underline underline-offset-4 hover:text-[#ff8a57]">Webinars</Link> · December 3, 2026 · The makeup course for the webinar that fell apart</p>
          <h1 className="mt-2.5 text-[clamp(36px,5.4vw,58px)] font-extrabold leading-[1.05] tracking-[-0.025em]">{COURSE.title}</h1>
          <p className="mt-2 text-[clamp(19px,2.2vw,24px)] font-semibold leading-snug">{COURSE.subtitle}</p>
          <p className={'mt-4 max-w-[40em] text-lg leading-[1.55] ' + muted}>The stream died, so here is everything I meant to show you, recorded properly. Nine videos on getting a local business named in Google’s AI Overview and other AI answers: the listing, a tappable phone number, page structure, follow-up questions, Google Ads, lead tracking and checking it all on a real phone.</p>
          {view?.access === 'free' && <p className="mt-4 inline-flex items-center rounded-full border border-[#2f5b4b] px-3.5 py-1.5 text-sm font-semibold text-[#86efac]">Free for you: you registered for the webinar</p>}
          {note && <p role="status" className="mt-4 max-w-2xl rounded-lg border border-white/[0.12] bg-white/5 p-3 text-[15px]">{note}</p>}
          {error && <p role="alert" className="mt-4 max-w-2xl rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-[15px] text-rose-100">{error}</p>}
        </section>

        {!view && !error && <p className={wrap + ' ' + muted}>Loading…</p>}

        {view && view.state !== 'open' && (
          <section className={wrap + ' flex flex-wrap items-start gap-5'}>
            <div className={card + ' flex min-w-0 flex-[999_1_560px] flex-col items-center gap-3.5 px-7 py-9 text-center'}>
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#FF6A28" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 018 0v3" /></svg>
              {view.state === 'signin' ? (
                <>
                  <h2 className="text-[26px] font-extrabold leading-tight">Registered for the webinar? It’s free.</h2>
                  <p className={'max-w-[30em] text-base leading-[1.55] ' + muted}>Sign in with the email address you registered with and the course opens. No account yet? Signing in with that email creates one.</p>
                  <Link href={'/login?next=' + encodeURIComponent(COURSE.path)} className={btn}>Sign in to watch</Link>
                  <p className={'mt-2.5 w-full border-t border-white/[0.12] pt-5 text-base ' + muted}>Didn’t register? The course is <strong className="text-[#F4F5F7]">${view.price}</strong>, one payment. Sign in first, then buy.</p>
                </>
              ) : (
                <>
                  <h2 className="text-[26px] font-extrabold leading-tight">This account didn’t register for the webinar.</h2>
                  <p className={'max-w-[32em] text-base leading-[1.55] ' + muted}>The course is free for the email addresses that registered. If you registered with a different address, sign in with that one. Otherwise the course is ${view.price}, one payment.</p>
                  <button type="button" onClick={buy} disabled={busy} className={btn}>{busy ? 'Opening checkout…' : 'Buy the course · $' + view.price}</button>
                </>
              )}
            </div>
            <LessonList lessons={lessons} current={0} locked />
          </section>
        )}

        {view && view.state === 'open' && now && (
          <section className={wrap + ' flex flex-wrap items-start gap-5'}>
            <div className="min-w-0 flex-[999_1_560px]">
              <div className="relative aspect-video overflow-hidden rounded-[14px] border border-white/[0.12] bg-[#05070b]">
                {now.youtubeId ? (
                  <iframe key={now.youtubeId} src={`https://www.youtube-nocookie.com/embed/${now.youtubeId}?rel=0`} title={'Video ' + now.n + ': ' + now.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen className="absolute inset-0 h-full w-full border-0" />
                ) : (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
                    <p className="text-xl font-bold">Coming soon</p>
                    <p className={'max-w-sm text-[15px] ' + muted}>This video is being recorded. It appears here as soon as it is ready.</p>
                  </div>
                )}
              </div>
              <h2 className="mt-[18px] text-2xl font-bold leading-snug">{now.n}. {now.title}</h2>
              <p className={'mt-2 text-base leading-[1.6] ' + muted}>{now.blurb}</p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button type="button" disabled={!next} onClick={() => next && setCurrent(next.n)} className={btn + ' !min-h-[46px] !text-[15px]'}>Next video</button>
                <a href={SLIDES} download className={ghost}>Download the slides</a>
                <Link href={INSPECTOR_PAGE} className={ghost}>Get the Chrome extension</Link>
              </div>
            </div>
            <LessonList lessons={lessons} current={current} onPick={setCurrent} locked={false} />
          </section>
        )}

        {view?.admin && (
          <section className={wrap + ' mt-10'}>
            <div className="rounded-[14px] border border-[#f2c230]/40 p-5">
              <h2 className="text-lg font-bold">Admin: video links</h2>
              <p className={'mt-1 text-sm ' + muted}>Paste a YouTube link for each video and save. Only you see this box. Save an empty box to take a video down.</p>
              <ul className="mt-3 flex flex-col gap-2">
                {lessons.map((l) => (
                  <li key={l.n} className="flex flex-wrap items-center gap-2">
                    <label htmlFor={'cv-' + l.n} className="w-full text-sm font-semibold sm:w-[300px] sm:truncate">{l.n}. {l.title}</label>
                    <input id={'cv-' + l.n} value={links[l.n] ?? ''} onChange={(e) => setLinks((s) => ({ ...s, [l.n]: e.target.value }))} placeholder={l.youtubeId ? 'Saved: youtu.be/' + l.youtubeId : 'https://youtu.be/…'} className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-[#0b0d10] px-3 text-[15px]" />
                    <button type="button" onClick={() => saveLink(l.n)} className={ghost + ' !min-h-[42px]'}>Save</button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        <section className={wrap + ' mt-10'}>
          <div className={card + ' flex flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-2xl p-6'}>
            <div className="min-w-0 flex-[1_1_320px]">
              <h2 className="text-[22px] font-extrabold">Downloads from the session</h2>
              <p className={'mt-2 text-base leading-[1.55] ' + muted}>The slides: Dominating Local AI Overviews (13 slides, PowerPoint). And the free Chrome extension used in the demo. Open to everyone.</p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <a href={SLIDES} download className={btn + ' !min-h-[48px] !text-base'}>Download the slides</a>
              <Link href={INSPECTOR_PAGE} className={ghost + ' !min-h-[48px]'}>Get the Chrome extension</Link>
            </div>
          </div>
        </section>

        <section className={wrap + ' mt-11'}>
          <h2 className="text-2xl font-extrabold">The research behind the course</h2>
          <p className={'mb-2.5 mt-1.5 max-w-[44em] text-base leading-[1.55] ' + muted}>Every patent and paper the videos lean on, linked to its source. Where a video goes beyond what a source tested, the video says so.</p>
          <ul>
            {SOURCES.map((s) => (
              <li key={s.url} className="flex flex-wrap gap-x-4 gap-y-1 border-t border-white/[0.12] py-3">
                <span className={'w-full text-sm sm:w-[230px] sm:shrink-0 ' + muted}>{s.by}</span>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-[1_1_380px] text-[15px] leading-[1.4] text-[#FDBA74] underline-offset-4 hover:underline">{s.title}</a>
                <span className="shrink-0 text-[13px] text-[#8F99A8]">{s.videos}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className={wrap + ' mt-10'}>
          <div className={card + ' flex flex-wrap items-center justify-between gap-[18px] rounded-2xl p-[26px]'}>
            <div className="min-w-0 flex-[1_1_380px]">
              <h2 className="text-[22px] font-extrabold">See it on your own client.</h2>
              <p className={'mt-2 text-base leading-[1.55] ' + muted}>Run one search on a real phone, from one spot in your client’s market.</p>
            </div>
            <Link href="/pocket-test" className={btn}>Run a $1 pocket test</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
