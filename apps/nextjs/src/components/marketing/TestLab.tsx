'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, ChevronDown, Clock3, FlaskConical, LibraryBig, Loader2, Network, PlayCircle, Smartphone, Sparkles, Users, Vote, type LucideIcon } from 'lucide-react';
import { SiteHeader, SiteFooter } from './SiteChrome';
import { LAB, LAB_BENEFITS, LAB_OFFICE_BETA, LAB_OPTIONS, LAB_TRY_FIRST, usd, type LabOption, type LabTier } from '@/lib/labOffer';
import type { LabReceipt, LabState } from '@/lib/lab';
import { metaTrack } from '@/lib/metaPixel';
import './marketing.css';
import './test-lab.css';

const benefitIcons: Record<string, LucideIcon> = {
  'office-beta': Sparkles,
  mastermind: Users,
  vault: LibraryBig,
  'device-pool': Smartphone,
  experiments: Vote,
  recordings: PlayCircle,
  'early-access': Sparkles,
};
type CheckoutError = { tier: LabTier | null; message: string };

function TimeRemaining({ now }: { now: number | null }) {
  if (now === null) return <span>Enrollment closes {LAB.closesLabel}.</span>;
  const minutes = Math.max(0, Math.ceil((Date.parse(LAB.closes) - now) / 60000));
  if (!minutes) return <span>Enrollment is closed.</span>;
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), mins = minutes % 60;
  return <span><strong>{days > 0 ? `${days}d ` : ''}{hours}h {mins}m</strong> left to join</span>;
}

function FreeLabel({ compact = false }: { compact?: boolean }) {
  return <span className={'tl-free' + (compact ? ' tl-free-compact' : '')}>FREE</span>;
}

function PlanOption({ option, state, open, busy, error, pay }: {
  option: LabOption;
  state: LabState;
  open: boolean;
  busy: string | null;
  error: CheckoutError | null;
  pay: (tier: LabTier, provider: 'paypal' | 'stripe') => void;
}) {
  const remaining = option.cap ? state.left[option.key] ?? option.cap : null;
  const soldOut = remaining === 0;
  const disabled = !open || soldOut || busy !== null;
  const processing = busy?.startsWith(option.key + ':') ?? false;
  const checkoutLabel = !open ? 'Enrollment closed' : soldOut ? 'All seats taken' : `Prepay ${option.name}`;
  const planError = error?.tier === option.key ? error.message : null;
  return (
    <article className={'tl-plan' + (processing ? ' tl-plan-processing' : '')} aria-labelledby={'lab-plan-' + option.key} aria-busy={processing}>
      <div className="tl-plan-top">
        <div className="tl-plan-name"><h3 id={'lab-plan-' + option.key}>{option.name}</h3><span>{option.months} months</span></div>
        {option.cap && <p className="tl-seat-count">{remaining} of {option.cap} seats available</p>}
        <p className="tl-plan-price-label">Plan prepayment</p>
        <p className="tl-monthly"><strong>{usd(option.cents)}</strong><span>one time</span></p>
        <p className="tl-plan-rate">{option.months} months at {usd(option.monthlyCents)} / month</p>
        <p className="tl-plan-description">{option.line}</p>
      </div>
      <ul className="tl-plan-includes">{option.includes.map((text) => <li key={text}><Check size={16} aria-hidden="true" /><span>{text}</span></li>)}</ul>
      <div className="tl-plan-total">
        <div><span>{option.months} × {usd(option.monthlyCents)}</span><strong>{usd(option.cents)}</strong></div>
        <p>One payment. No automatic renewal.</p>
      </div>
      <div className="tl-plan-bonus"><span><FlaskConical size={17} aria-hidden="true" />Entire Test Lab package</span><strong>$0</strong></div>
      <p className="tl-plan-bonus-note">Includes Office beta access with seven specialist workflows. All {LAB_BENEFITS.length} benefits free with your prepayment.</p>
      <div className="tl-plan-actions">
        {state.paypal && <button type="button" onClick={() => pay(option.key, 'paypal')} disabled={disabled} className="tl-button tl-button-primary" aria-label={`${checkoutLabel} for ${usd(option.cents)} with PayPal`}>{busy === option.key + ':paypal' ? <><Loader2 className="tl-spinner" size={17} aria-hidden="true" />Opening PayPal…</> : <>{checkoutLabel}<ArrowRight size={16} aria-hidden="true" /></>}</button>}
        {state.stripe && <button type="button" onClick={() => pay(option.key, 'stripe')} disabled={disabled} className={'tl-button ' + (state.paypal ? 'tl-button-secondary' : 'tl-button-primary')} aria-label={`${checkoutLabel} for ${usd(option.cents)} by card`}>{busy === option.key + ':stripe' ? <><Loader2 className="tl-spinner" size={17} aria-hidden="true" />Opening checkout…</> : state.paypal && open && !soldOut ? 'Or pay by card' : <>{checkoutLabel}<ArrowRight size={16} aria-hidden="true" /></>}</button>}
        {!state.paypal && !state.stripe && <a className="tl-button tl-button-secondary" href="mailto:support@stakeoutsearch.com">Contact support</a>}
        <p className="tl-payment-method">{state.paypal ? 'PayPal' + (state.stripe ? ' or secure card checkout' : '') : state.stripe ? 'Secure card checkout' : 'Checkout is temporarily unavailable'}</p>
      </div>
      {planError && <p role="alert" tabIndex={-1} id={'lab-error-' + option.key} className="tl-error tl-plan-error">{planError}</p>}
    </article>
  );
}

export default function TestLab({ state, receipt, problem }: { state: LabState; receipt: LabReceipt | null; problem: string | null }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<CheckoutError | null>(problem ? { tier: null, message: problem } : null);
  const [now, setNow] = useState<number | null>(null);
  const open = state.open && (now === null || now < Date.parse(LAB.closes));
  const firstPlan = LAB_OPTIONS[0];

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (error) document.getElementById(error.tier ? 'lab-error-' + error.tier : 'lab-return-error')?.focus();
  }, [error]);

  async function pay(tier: LabTier, provider: 'paypal' | 'stripe') {
    if (busy) return;
    if (!state.open || Date.now() >= Date.parse(LAB.closes)) {
      setNow(Date.now());
      setError({ tier, message: 'Enrollment closed on ' + LAB.closesLabel + '. Contact support@stakeoutsearch.com about a future Lab.' });
      return;
    }
    setBusy(tier + ':' + provider);
    setError(null);
    try {
      const response = await fetch('/api/lab', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tier, provider }) });
      const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !data.url) throw new Error(data.error || 'Checkout could not open. Please try again.');
      const selected = LAB_OPTIONS.find(o => o.key === tier);
      metaTrack('InitiateCheckout', { currency: 'USD', ...(selected ? { value: selected.cents / 100 } : {}) });
      window.location.href = data.url;
    } catch (e) {
      const alternative = provider === 'paypal' && state.stripe ? ' You can also choose card checkout.' : '';
      setError({ tier, message: (e instanceof Error ? e.message : 'Checkout could not open. Please try again.') + alternative });
      setBusy(null);
    }
  }

  return (
    <div className="mk lab-offer">
      <SiteHeader current="lab" />
      <main id="lab-main">
        <div className="tl-shell">
          {receipt && <section role="status" className="tl-receipt"><CheckCircle2 size={25} aria-hidden="true" /><div><p className="tl-eyebrow">Payment received</p><h2>You’re in: {receipt.option}.</h2><p>Your {receipt.plan} plan for {receipt.months} months and your free Test Lab access are being set up by our team. Your prepayment also includes <strong>{LAB_OFFICE_BETA.name}</strong> with seven specialist workflows. {receipt.email ? `Watch ${receipt.email}` : 'Watch your email'} for your confirmation, beta invitation details and first session date.</p></div></section>}
          {error?.tier === null && <p role="alert" tabIndex={-1} id="lab-return-error" className="tl-error tl-return-error">{error.message}</p>}
        </div>

        <section className="tl-shell tl-hero" aria-labelledby="lab-hero-title">
          <div className="tl-hero-copy">
            <p className="tl-eyebrow"><span className="tl-eyebrow-mark" aria-hidden="true" />Stakeout Test Lab<span className="tl-eyebrow-divider" aria-hidden="true">/</span>{open ? 'Enrollment reopened' : 'Enrollment closed'}</p>
            <h1 id="lab-hero-title">Three months of your plan.<br /><span>Office beta + the Lab, free.</span></h1>
            <p className="tl-hero-lead">Prepay three months of Stakeout Search at the standard monthly rate. Get <strong>Stakeout Office beta access with seven specialist workflows</strong>, plus the three-month mastermind and full Test Lab package <strong>free.</strong></p>
            <div className="tl-funding-note"><Network size={20} aria-hidden="true" /><div><p className="tl-funding-label">The reason for the offer</p><h2>Fund the mobile network infrastructure.</h2><p>Your upfront payment helps fund the build. <strong>That’s why this offer has a short deadline.</strong></p></div></div>
            <div className="tl-hero-actions"><a href="#options" className="tl-button tl-button-primary">{open ? 'Choose your plan' : 'View the plans'}<ArrowRight size={18} aria-hidden="true" /></a><a href="#included" className="tl-text-link">See everything you get<ChevronDown size={16} aria-hidden="true" /></a></div>
            <div className="tl-deadline"><Clock3 size={16} aria-hidden="true" /><div>{open ? <TimeRemaining now={now} /> : <span>Enrollment is closed.</span>}<p>{open ? 'Closes ' + LAB.closesLabel : 'Closed ' + LAB.closesLabel}</p><p><strong>First mastermind: {LAB.firstMeetingLabel}.</strong></p></div></div>
          </div>

          <aside className="tl-summary" aria-label="What your prepayment includes">
            <div className="tl-package-label"><span>Member access</span><span>Cohort {String(LAB.cohort).padStart(2, '0')}</span></div>
            <div className="tl-summary-heading"><span className="tl-summary-symbol" aria-hidden="true"><FlaskConical size={23} /></span><div><p className="tl-eyebrow">Included with every plan</p><h2>The complete Lab package</h2></div></div>
            <div className="tl-summary-price"><div><strong>$0</strong><span>extra for the Lab</span></div><p>Included free with<br />any three-month plan</p></div>
            <ul className="tl-summary-benefits">{LAB_BENEFITS.map((benefit) => <li key={benefit.id}><Check size={17} aria-hidden="true" /><span>{benefit.id === 'mastermind' ? 'Six live mastermind sessions' : benefit.title}</span><FreeLabel compact /></li>)}</ul>
            <div className="tl-summary-footer"><span>You pay for your plan.<br /><strong>We add Office beta + the Lab.</strong></span><span className="tl-summary-term">{LAB_BENEFITS.length} benefits<br /><strong>Included free</strong></span></div>
          </aside>
        </section>

        <section id="included" className="tl-shell tl-section tl-included" aria-labelledby="lab-included-title">
          <div className="tl-section-heading"><div><p className="tl-eyebrow">Included on every plan</p><h2 id="lab-included-title">Your software is the purchase.<br />Everything below is the bonus.</h2></div><p>Join the limited Office beta and get three months inside the Lab’s research and live discussions. All {LAB_BENEFITS.length} benefits come free with your plan prepayment.</p></div>
          <div className="tl-benefit-grid">{LAB_BENEFITS.map((benefit) => { const Icon = benefitIcons[benefit.id] ?? FlaskConical; return <article className="tl-benefit" key={benefit.id}><div className="tl-benefit-top"><span className="tl-icon"><Icon size={23} aria-hidden="true" /></span><FreeLabel /></div><p className="tl-card-kicker">{benefit.kicker}</p><h3>{benefit.title}</h3><p className="tl-card-copy">{benefit.description}</p>{benefit.id === 'early-access' && <a href="#try-it-first" className="tl-text-link">Explore what’s next<ArrowRight size={15} aria-hidden="true" /></a>}</article>; })}</div>
        </section>

        <section id="try-it-first" className="tl-shell tl-section tl-try-section" aria-labelledby="lab-try-title">
          <div className="tl-try-intro"><p className="tl-eyebrow"><Sparkles size={15} aria-hidden="true" />Try It First</p><h2 id="lab-try-title">A closer look at<br />what comes next.</h2><p>Lab members get early access to new research and tools as they become available, with a place to test them and share feedback.</p><span className="tl-research-note">Research previews · Released as available</span></div>
          <div className="tl-try-grid">{LAB_TRY_FIRST.map((item) => <article key={item.id} className={'tl-try-card' + (item.id === 'predictive-ml' ? ' tl-try-featured' : '')}><div className="tl-try-card-top"><p className="tl-card-kicker">{item.kicker}</p>{item.id === 'predictive-ml' && <span className="tl-new">NEW</span>}</div><h3>{item.title}</h3><p>{item.description}</p></article>)}</div>
        </section>

        <section id="options" className="tl-pricing-section" aria-labelledby="lab-pricing-title">
          <div className="tl-shell">
            <div className="tl-section-heading tl-pricing-heading"><div><p className="tl-eyebrow">Choose the plan you need</p><h2 id="lab-pricing-title">Same plan pricing.<br />Office beta included.</h2></div><div><p>Prepay three months at the regular monthly rate. Stakeout Office beta access and the full Test Lab package add <strong>$0</strong> to your total.</p><p className="tl-pricing-deadline"><Clock3 size={15} aria-hidden="true" />{open ? 'Enrollment closes ' : 'Enrollment closed '}{LAB.closesLabel}</p></div></div>
            {!open && <div className="tl-closed" role="status"><Clock3 size={22} aria-hidden="true" /><div><h3>This enrollment window has closed.</h3><p><a href="mailto:support@stakeoutsearch.com">Contact support</a> to ask about the next Test Lab.</p></div></div>}
            {open && !state.paypal && !state.stripe && <div className="tl-closed" role="status"><div><h3>Checkout is temporarily unavailable.</h3><p><a href="mailto:support@stakeoutsearch.com">Contact support@stakeoutsearch.com</a> for help with your plan prepayment.</p></div></div>}
            <div className="tl-checkout-note tl-proration-note"><CheckCircle2 size={19} aria-hidden="true" /><p><strong>Recently purchased a monthly plan?</strong> We’ll apply a prorated credit for the unused portion toward your three-month prepayment. Email <a href="mailto:support@stakeoutsearch.com">support@stakeoutsearch.com</a> before purchasing so we can arrange the adjustment.</p></div>
            <div className="tl-plan-grid">{LAB_OPTIONS.map((option) => <PlanOption key={option.key} option={option} state={state} open={open} busy={busy} error={error} pay={pay} />)}</div>
            <div className="tl-checkout-note"><CheckCircle2 size={17} aria-hidden="true" /><p>One-time purchase. This offer does not automatically renew. Our team sets up your plan, Lab and Office beta access after payment. Your beta invitation and session information arrive by email.</p></div>
          </div>
        </section>

        <section className="tl-shell tl-section tl-faq-section" aria-labelledby="lab-questions-title">
          <div className="tl-faq-intro"><p className="tl-eyebrow">Before you join</p><h2 id="lab-questions-title">A clear offer.<br />A clear reason.</h2><p>We want to expand our mobile network infrastructure nationally, with AT&amp;T, Verizon and T-Mobile as part of that goal. Prepayments help fund the upfront investment.</p><p>Our aim is broader testing coverage and lower operating costs, so we can deliver more scans for your money and a higher-quality product. This is the build we’re funding, and why we’re opening a short enrollment window.</p><Link href="/intelligence" className="tl-text-link">Explore Stakeout Intelligence<ArrowRight size={16} aria-hidden="true" /></Link></div>
          <div className="tl-faq-list">
            <details open><summary>What exactly am I paying for?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>Three months of your chosen Stakeout Search plan, paid in advance at its standard monthly rate. For example, {firstPlan.name} is {usd(firstPlan.monthlyCents)} per month, so your three-month payment is {usd(firstPlan.cents)}. Stakeout Office beta access, the mastermind, Intelligence Vault, private testing, experiment voting, recordings and Try It First access are all included free.</p></div></details>
            <details><summary>Which Stakeout Office specialists can I use?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>Office includes seven specialist workflows: Visibility Analyst, GBP Specialist, Reporting Specialist, Data Scientist, Conversion Optimization Specialist, AI Visibility Strategist, and Map &amp; OneBox Specialist. They prepare saved, sourced briefs from completed scans and the authorized connections you select. Each desk shows its actual worker status; available sources determine what its brief can establish.</p></div></details>
            <details><summary>Do I have to add my clients again for Office?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>No. Stakeout Office uses your existing Stakeout account and shared client setup. Select your owned scans, connected listings and authorized Google properties for an assignment. The specialists keep source coverage and evidence attached to their work.</p></div></details>
            <details><summary>How does the mastermind work?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>Our first live mastermind is {LAB.firstMeetingLabel}. There are six live sessions over three months: one every two weeks. We discuss the research, review tests and work through member campaigns. Every session is recorded so you can revisit it or catch up if you miss the live call. Your session details arrive by email after your access is set up.</p></div></details>
            <details><summary>I recently purchased a monthly plan. Do I get credit?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>Yes. We’ll apply a prorated credit for the unused portion of your monthly plan toward your three-month prepayment. Email <a href="mailto:support@stakeoutsearch.com">support@stakeoutsearch.com</a> with your account email before purchasing, and our team will calculate the credit and arrange the adjustment.</p></div></details>
            <details><summary>When can I use the Try It First tools?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>Early access opens as each tool or research preview becomes available. That includes predictive machine learning, Apple Maps, Gemini and voice search. These are research previews that we develop and test with members, with access opening as the capabilities become ready.</p></div></details>
            <details><summary>Why does the offer have a deadline?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>We are collecting plan prepayments to help fund mobile network infrastructure upfront. A short enrollment window helps us plan that investment now. This offer closes {LAB.closesLabel}.</p></div></details>
            <details><summary>What happens after I pay?<ChevronDown size={18} aria-hidden="true" /></summary><div><p>Our team sets up your three-month plan and Test Lab access. You receive confirmation, then your account details, Office beta invitation and first session information by email. Office access includes all seven specialist workflows. If you need help, contact <a href="mailto:support@stakeoutsearch.com">support@stakeoutsearch.com</a>.</p></div></details>
          </div>
        </section>

        <section className="tl-shell tl-final-section" aria-labelledby="lab-final-title"><div><p className="tl-eyebrow">Your plan. Three months. Office beta + the Lab.</p><h2 id="lab-final-title">Put your next three months<br />to work.</h2></div><div><a href="#options" className="tl-button tl-button-primary">{open ? 'Get Office beta + the Lab' : 'View enrollment details'}<ArrowRight size={18} aria-hidden="true" /></a><p>{open ? 'Closes ' : 'Closed '}{LAB.closesLabel}</p></div></section>
      </main>
      <SiteFooter />
    </div>
  );
}
