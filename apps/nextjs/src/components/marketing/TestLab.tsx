'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import { SiteHeader, SiteFooter } from './SiteChrome';
import './marketing.css';
import { LAB, LAB_CORE, LAB_OPTIONS, usd, type LabOption, type LabTier } from '@/lib/labOffer';
import type { LabReceipt, LabState } from '@/lib/lab';

/** /lab: the Test Lab's sales page. Pay on PayPal, or by card on Stripe. */
const wrap = 'mx-auto w-full max-w-[1180px] px-6';
const mono = "font-['JetBrains_Mono',ui-monospace,monospace]";
const muted = 'text-[#a1a1aa]';
const dim = 'text-[#8e8e99]';
const line = 'border-[#27272a]';
const btn = 'inline-flex min-h-[54px] items-center justify-center rounded-[10px] bg-[#FF6A28] px-6 text-[17px] font-extrabold text-[#160a04] hover:bg-[#ff8a57] disabled:opacity-60';
const ghost = `inline-flex min-h-[48px] items-center justify-center rounded-[10px] border ${line} px-[18px] text-[15px] font-semibold text-[#f4f4f5] hover:border-[#52525b] disabled:opacity-60`;
const label = `${mono} text-xs tracking-[0.08em] text-[#FF6A28]`;

function Countdown() {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Date.parse(LAB.closes) - Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  if (left === null) return <span className={`${mono} text-sm ${muted}`}>Doors close {LAB.closesLabel}</span>;
  if (left === 0) return <span className={`${mono} text-sm text-[#FF6A28]`}>The doors are closed.</span>;
  const s = Math.floor(left / 1000), part = (n: number, u: string) => `${n}${u}`;
  return (
    <span className={`${mono} text-sm ${muted}`}>
      Doors close in <span className="font-bold text-[#f4f4f5]">{[part(Math.floor(s / 86400), 'd'), part(Math.floor((s % 86400) / 3600), 'h'), part(Math.floor((s % 3600) / 60), 'm'), part(s % 60, 's')].join(' ')}</span>
    </span>
  );
}

const ZONES = {
  pos0: 'Position Zero: the fourth business in the cards is the one named in sentence one, with a number to tap, before the searcher scrolls to the first card.',
  pack: 'The cards below: the first and second businesses sit under the first screen, and neither is in the opening sentences.',
  both: 'Side by side: one tap to call from the prose, against a scroll and several taps to reach the same call from a card.',
} as const;
type Zone = keyof typeof ZONES;

/** An illustration of the slot the lab is testing: made-up businesses, not a capture. */
function Anatomy() {
  const [z, setZ] = useState<Zone>('pos0');
  const ring = (on: boolean) => (on ? 'outline outline-2 outline-offset-2 outline-[#FF6A28]' : 'opacity-35');
  const card = 'rounded-md bg-[#202124] p-2 text-xs text-[#E8EAED]';
  return (
    <div className={`overflow-hidden rounded-2xl border ${line} bg-[#0f0f12]`}>
      <div className={`flex flex-wrap items-center justify-between gap-3 border-b ${line} px-5 py-3.5`}>
        <span className={`${mono} text-xs font-bold tracking-[0.06em]`}>FIG 1.0 // THE ANATOMY OF AIO POSITION ZERO</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${mono} text-[11px] ${dim}`}>INSPECT:</span>
          {([['pos0', 'Position Zero'], ['pack', 'Cards below'], ['both', 'Both']] as [Zone, string][]).map(([k, t]) => (
            <button key={k} type="button" onClick={() => setZ(k)} aria-pressed={z === k} className={`${mono} min-h-[44px] rounded-lg border px-3 text-xs ${z === k ? 'border-[#FF6A28] bg-[#FF6A28] font-bold text-[#160a04]' : `${line} ${muted}`}`}>{t}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap">
        <div className="flex flex-[1_1_380px] flex-col items-center gap-3 bg-[#0a0a0c] p-6">
          <div className="w-full max-w-[360px] overflow-hidden rounded-[22px] border-2 border-[#2c2c31] bg-[#171717]">
            <div className="border-b border-white/10 bg-[#1f1f1f] px-3 py-2.5"><div className="rounded-full bg-[#303134] px-3.5 py-2 text-[13px] font-medium text-white">emergency drain repair near me</div></div>
            <div className="flex flex-col gap-2.5 bg-[#202124] p-3">
              <div className="flex items-center gap-1.5"><svg width="16" height="16" viewBox="0 0 24 24" fill="#A8C7FA" aria-hidden="true"><path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z" /></svg><span className="text-sm font-semibold text-[#E8EAED]">AI Overview</span></div>
              <div className={`rounded-lg bg-[#28292c] p-3 transition-opacity ${ring(z !== 'pack')}`}>
                <span className={`${mono} rounded bg-[#FF6A28] px-1.5 py-[3px] text-[10px] font-bold text-[#160a04]`}>ZONE 01 // POSITION ZERO (SENTENCES 1 TO 3)</span>
                <p className="mt-2.5 text-[13px] leading-[1.52] text-[#E8EAED]">For 24/7 emergency drain service nearby, <strong className="text-white">[Business D]</strong> has technicians on call. Call <span className="inline-block rounded-[5px] bg-[#1E3A5F] px-[7px] py-px text-xs font-semibold text-[#A8C7FA]">(555) 010-0199</span> for same-night response. Other local plumbers are compared below:</p>
              </div>
              <div className="flex items-center gap-2"><span className="flex-1 border-t border-dashed border-[#FF6A28]" /><span className={`${mono} text-[9px] tracking-[0.1em] text-[#FF6A28]`}>FIRST SCREEN ENDS HERE</span><span className="flex-1 border-t border-dashed border-[#FF6A28]" /></div>
              <div className={`flex flex-col gap-2 rounded-lg bg-[#28292c] p-2.5 transition-opacity ${ring(z !== 'pos0')}`}>
                <span className={`${mono} self-start rounded bg-black/50 px-1.5 py-[3px] text-[10px] ${muted}`}>ZONE 02 // BUSINESS CARDS BELOW</span>
                <div className={card}><strong>1. [Business A]</strong> <span className={`${mono} text-[9px] ${muted}`}>NOT IN THE PROSE</span><br /><span className="text-[11px] text-[#9AA0A6]">4.9 · Plumber · Opens 7 AM</span></div>
                <div className={card}><strong>2. [Business B]</strong> <span className={`${mono} text-[9px] ${muted}`}>NOT IN THE PROSE</span><br /><span className="text-[11px] text-[#9AA0A6]">4.8 · Drainage service · Closed</span></div>
                <div className="rounded-md border border-[#FF6A28]/45 bg-[#241a12] p-2 text-xs text-white"><strong>4. [Business D]</strong> <span className={`${mono} text-[9px] text-[#ff8a57]`}>NAMED IN SENTENCE 1</span><br /><span className="text-[11px] text-[#9AA0A6]">4.8 · Open 24 hours</span></div>
              </div>
            </div>
          </div>
          <p className={`${mono} text-center text-[11px] ${dim}`}>Illustration with made-up businesses. Not a capture.</p>
        </div>
        <div className={`min-w-0 flex-[1.4_1_460px] border-l ${line} p-[30px]`}>
          <p className={label}>WORKING NAME FOR A SLOT GOOGLE HAS NOT NAMED</p>
          <h2 className="mt-2 text-[30px] font-extrabold leading-[1.15]">AIO Position Zero <span className={`text-xl font-medium ${muted}`}>(the lead-prose slot)</span></h2>
          <p className={`mt-3 text-base leading-[1.65] ${muted}`}>One business named in the first one to three sentences of the AI Overview, sometimes with a tap-to-call number, above the business cards and the map pack. A searcher can call it before they ever scroll to who ranks first.</p>
          <div className="mt-[18px] rounded-[10px] border border-[#FF6A28]/50 bg-[#1a0f08] px-4 py-3.5"><p className="text-[15px] leading-[1.6]" aria-live="polite">{ZONES[z]}</p></div>
          <p className={`${mono} mb-2.5 mt-[26px] text-xs tracking-[0.06em] ${dim}`}>WHAT THE LAB IS TESTING FIRST</p>
          <div className="flex flex-col gap-2.5">
            {[
              ['A', 'OPEN HOURS AND AFTER-HOURS WORDING', 'Does being open right now move a lower card into sentence one when the top cards are closed?'],
              ['B', 'THE NAMED BUSINESS VERSUS THE SKIPPED CARDS', 'What do the pages Google drew on say for the business it named that the skipped ones do not?'],
              ['C', 'WHEN THE PHONE NUMBER BECOMES A TAP-TO-CALL LINK', 'Which searches get a number in the prose, and which only get the name?'],
              ['D', 'SHORT, DIRECT SERVICE PASSAGES', 'Do short passages that answer the constraint beat long service pages for the opening sentences?'],
            ].map(([k, t, d]) => (
              <div key={k} className={`rounded-xl border ${line} bg-[#18181b] px-[18px] py-4`}>
                <p className={`${mono} text-xs font-bold tracking-[0.04em]`}><span className="text-[#FF6A28]">{k}</span> // {t}</p>
                <p className={`mt-2 text-[15px] leading-[1.6] ${muted}`}>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Option({ o, state, busy, pay, featured }: { o: LabOption; state: LabState; busy: string | null; pay: (t: LabTier, p: 'paypal' | 'stripe') => void; featured: boolean }) {
  const left = o.cap ? state.left[o.key] ?? o.cap : null;
  const soldOut = left === 0;
  const off = !state.open || soldOut || busy !== null;
  return (
    <div className={`flex flex-col rounded-2xl border bg-[#18181b] p-6 ${featured ? 'border-[#FF6A28]' : line}`}>
      <p className={label}>{featured ? 'MOST CHOSEN' : o.cap ? `${left} OF ${o.cap} SEATS LEFT` : `${usd(o.monthlyCents)} A MONTH PLAN`}</p>
      <h3 className="mt-2 text-2xl font-extrabold">{o.name}</h3>
      <p className="mt-1"><span className="text-[40px] font-extrabold leading-none">{usd(o.cents)}</span> <span className={`text-sm ${dim}`}>for 3 months</span></p>
      <p className={`mt-2.5 text-[15px] leading-[1.55] ${muted}`}>{o.line}</p>
      <p className={`${mono} mt-3 rounded-lg border ${line} bg-[#0f0f12] px-3 py-2 text-[13px] text-[#fbbf24]`}>3 × {usd(o.monthlyCents)}. The lab is included at no extra cost.</p>
      <ul className={`mt-4 flex flex-1 list-disc flex-col gap-2 pl-5 text-[15px] leading-[1.5] ${muted}`}>{o.includes.map((t) => <li key={t}>{t}</li>)}<li>The mastermind and private mobile telemetry testing</li></ul>
      <div className="mt-5 flex flex-col gap-2.5">
        {/* PayPal first while it is switched on; the card button is the only one, and the main one, until then. */}
        {state.paypal && <button type="button" className={btn} disabled={off} onClick={() => pay(o.key, 'paypal')}>{busy === o.key + ':paypal' ? 'Opening PayPal…' : soldOut ? 'All seats taken' : 'Pay with PayPal'}</button>}
        {state.stripe && <button type="button" className={state.paypal ? ghost : btn} disabled={off} onClick={() => pay(o.key, 'stripe')}>{busy === o.key + ':stripe' ? 'Opening card checkout…' : soldOut && !state.paypal ? 'All seats taken' : 'Pay by card'}</button>}
      </div>
    </div>
  );
}

export default function TestLab({ state, receipt, problem }: { state: LabState; receipt: LabReceipt | null; problem: string | null }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(problem);
  const pay = async (tier: LabTier, provider: 'paypal' | 'stripe') => {
    setBusy(tier + ':' + provider);
    setErr(null);
    try {
      const r = await fetch('/api/lab', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tier, provider }) });
      const d = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!r.ok || !d.url) throw new Error(d.error || 'Checkout did not open. Try the other way to pay.');
      window.location.href = d.url;
    } catch (e) {
      setErr((e as Error).message + (provider === 'paypal' ? ' You can also pay by card.' : ''));
      setBusy(null);
    }
  };
  const founding = state.foundingLeft > 0 ? `${state.foundingLeft} OF ${LAB.foundingSeats} FOUNDING SEATS LEFT` : `COHORT 0${LAB.cohort} FOUNDING SEATS ARE GONE // STILL OPEN UNTIL MONDAY`;
  const taken = LAB.foundingSeats - state.foundingLeft;
  return (
    <div className="mk min-h-screen bg-[#07090c] text-[#f4f4f5]" style={{ backgroundImage: 'linear-gradient(to right, rgba(244,244,245,.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(244,244,245,.03) 1px, transparent 1px)', backgroundSize: '36px 36px' }}>
      <SiteHeader current="lab" />
      <main className="pb-[72px]">
        {receipt && (
          <section className={wrap + ' pt-8'}>
            <div className="rounded-2xl border border-[#FF6A28] bg-[#150d08] p-7" role="status">
              <p className={label}>PAYMENT RECEIVED</p>
              <h2 className="mt-2 text-[28px] font-extrabold">You’re in: {receipt.option}.</h2>
              <p className={`mt-2.5 max-w-[46em] text-base leading-[1.6] ${muted}`}>Your {receipt.plan} plan for {receipt.months} months and your lab access are being set up now. {receipt.email ? `A confirmation is on its way to ${receipt.email}, and a` : 'A'} second email follows with your account details and the date of the first session.</p>
            </div>
          </section>
        )}
        <section className={wrap + ' pt-12'}>
          <div className="inline-flex items-center gap-2.5 rounded-lg border border-[#FF6A28]/50 bg-[#1a0f08] px-3.5 py-2"><span className="h-2 w-2 rounded-full bg-[#FF6A28]" /><span className={`${mono} text-xs font-bold tracking-[0.06em]`}>LIVE R&amp;D COHORT 0{LAB.cohort} // {founding}</span></div>
          <h1 className="mt-5 max-w-[17em] text-[clamp(38px,5.4vw,60px)] font-extrabold leading-[1.05] tracking-[-0.025em]">Stop guessing how AI Overview Position Zero works. Help us prove it.</h1>
          <p className={`mt-[18px] max-w-[42em] text-[19px] leading-[1.6] ${muted}`}>The {LAB.name} is a three-month mastermind for local search operators. Pay three months of any Stakeout plan up front and you sit inside the experiments as we run them on real phones, run your own private mobile telemetry tests, and vote on what gets tested next.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-9 gap-y-5">
            <a href="#options" className={btn}>Choose your plan</a>
            <div className="max-w-[420px] flex-[1_1_300px]">
              <div className={`${mono} flex justify-between text-[13px]`}><span className="font-bold">COHORT 0{LAB.cohort}</span><span className="font-bold text-[#FF6A28]">{Math.min(taken, LAB.foundingSeats)} / {LAB.foundingSeats} FOUNDING SEATS TAKEN</span></div>
              <div role="img" aria-label={`${Math.min(taken, LAB.foundingSeats)} of ${LAB.foundingSeats} founding seats taken`} className={`mt-2 h-2.5 overflow-hidden rounded-[5px] border ${line} bg-[#0f0f12]`}><span className="block h-full bg-[#FF6A28]" style={{ width: Math.min(100, (taken / LAB.foundingSeats) * 100) + '%' }} /></div>
              <p className="mt-2"><Countdown /></p>
            </div>
          </div>
        </section>

        <section className={wrap + ' mt-[52px]'}><Anatomy /></section>

        <section id="options" className={wrap + ' mt-[52px] scroll-mt-24'}>
          <p className={label}>OPEN ON EVERY PLAN // ONE PAYMENT, NO SUBSCRIPTION</p>
          <h2 className="mt-2 text-[32px] font-extrabold leading-[1.15]">Pay three months of any plan. The lab comes with it.</h2>
          <p className={`mt-2.5 max-w-[46em] text-base leading-[1.6] ${muted}`}>Pick the plan that fits your client list and pay its first three months at once. The three-month mastermind and private mobile telemetry testing are included. Doors close {LAB.closesLabel}.</p>
          {err && <p role="alert" className="mt-4 rounded-xl border border-[#FF6A28] bg-[#1a0f08] px-4 py-3 text-[15px]">{err}</p>}
          {!state.open && <p role="status" className={`mt-4 rounded-xl border ${line} px-4 py-3 text-[15px]`}>The doors closed on {LAB.closesLabel}. Email support@stakeoutsearch.com to be told when the next cohort opens.</p>}
          <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-4">
            {LAB_OPTIONS.map((o) => <Option key={o.key} o={o} state={state} busy={busy} pay={pay} featured={o.key === 'agency'} />)}
          </div>
          <div className={`mt-6 rounded-2xl border ${line} bg-[#18181b] p-6`}>
            <p className={label}>WHAT EVERY MEMBER GETS, ON ANY PLAN</p>
            <ul className={`mt-3 grid list-disc grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-x-10 gap-y-2.5 pl-5 text-[15px] leading-[1.5] ${muted}`}>{LAB_CORE.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
          <p className={`${mono} mt-4 text-xs ${dim}`}>{state.paypal ? 'PayPal or card.' : 'Secure card checkout.'}{' '}One payment, no renewal. Your plan and lab access are set up by our team after payment, and you get an email at each step.</p>
        </section>

        <section className={wrap + ' mt-11'}>
          <p className={`text-[15px] ${dim}`}>Read what the lab is working on: <Link href="/intelligence" className={`${muted} underline underline-offset-4 hover:text-white`}>Stakeout Intelligence</Link></p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
