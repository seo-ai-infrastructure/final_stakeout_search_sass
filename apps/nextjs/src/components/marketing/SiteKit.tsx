'use client';
import { useState, type ReactNode } from 'react';
import { HREF } from './links';
export { HREF } from './links';
import { BONUS_POINTS, CLOSER, PROMO, WELCOME, usd } from '@/lib/pricing';

/** The pieces the home and pricing pages share: colors, links, icons, the header, the footer and the offer bar. */

export const ACCENT = '#FF5500';
export const TONE = { accent: ACCENT, accentSoft: ACCENT + '1F', accentLine: ACCENT + '66', accentGlow: ACCENT + '26' };
export const MONO = "'JetBrains Mono', ui-monospace, monospace";

/** How many 5×5 audits the Black Friday bonus phone sessions buy. */
const BONUS_AUDITS = BONUS_POINTS / WELCOME.credits;

export function Check({ size = 18, top = 2 }: { size?: number; top?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', marginTop: top }}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
export function Yes() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Included" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
export function No() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="2.6" strokeLinecap="round" role="img" aria-label="Not included" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
      <path d="M6 12h12" />
    </svg>
  );
}
export function Arrow({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m13 5 7 7-7 7" />
    </svg>
  );
}
function Wordmark({ size }: { size: number }) {
  return (
    <span style={{ fontWeight: 800, fontSize: size, lineHeight: 1.2, letterSpacing: '0.08em', whiteSpace: 'nowrap' }}>
      STAKEOUT <span style={{ color: '#E8590C' }}>SEARCH</span>
    </span>
  );
}

/** The bar above the header: Black Friday while it lasts, then the way in (the Closer Pack with the plans, the $5 first audit before them). */
export function OfferBanner({ live, href, plans }: { live: boolean; href: string; plans?: boolean }) {
  return (
    <a href={href} style={{ display: 'block', background: '#1A0F08', borderBottom: '1px solid rgba(255, 85, 0, 0.35)', color: '#FFD9C2', textAlign: 'center', padding: '11px clamp(16px, 2vw, 24px)', fontSize: 14, lineHeight: 1.5, fontWeight: 500 }}>
      {live ? (
        <>
          <span style={{ color: ACCENT, fontWeight: 700 }}>{PROMO.name}:</span> start your first {plans ? 'plan' : 'seat'} by {PROMO.endsText} and get {BONUS_POINTS} bonus phone sessions free, {['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][BONUS_AUDITS] || BONUS_AUDITS} 5×5 audits’ worth{plans ? ' →' : <>. Your first 5×5 audit is {usd(WELCOME.cents)} →</>}
        </>
      ) : (
        <>
          {plans
            ? <><span style={{ color: ACCENT, fontWeight: 700 }}>{CLOSER.name}: {usd(CLOSER.cents)}.</span> Two 5×5 audits on our 5G lines and a revenue brief, no subscription →</>
            : <><span style={{ color: ACCENT, fontWeight: 700 }}>First 5×5 real-device audit: {usd(WELCOME.cents)}.</span> It comes off your first month on any seat →</>}
        </>
      )}
    </a>
  );
}

const NAV: [string, string][] = [
  ['ai-overviews', 'Recorded search'],
  ['report', 'Client reports'],
  ['google-listings', 'Listing tools'],
];

const ctaSmall = { display: 'inline-flex', alignItems: 'center', minHeight: 44, boxSizing: 'border-box', background: ACCENT, color: '#0B1017', fontWeight: 700, padding: '10px 18px', borderRadius: 10, fontSize: 14, lineHeight: 1.3, whiteSpace: 'nowrap' } as const;

const ctaQuiet = { ...ctaSmall, background: '#131a24', color: '#f1f5f9', border: '1px solid #425060', fontWeight: 650 } as const;

/** The sticky header. On the home page its links scroll; elsewhere they lead to the home page. */
/** `quiet` turns the header's own button into a dark outline, for pages whose $1 bar under it carries the one orange button. */
export function SiteNav({ page, plans, quiet }: { page: 'home' | 'pricing'; plans?: boolean; quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  const home = page === 'home';
  const links = NAV.map(([id, label]) => ({
    id,
    label,
    href: (home ? '' : '/') + '#' + id,
    onClick: () => setOpen(false),
  }));
  const pricingLink = { padding: '13px 0', ...(page === 'pricing' ? { color: '#F1F5F9', fontWeight: 700, boxShadow: `inset 0 -2px 0 ${ACCENT}` } : {}) };
  return (
    <header style={{ position: 'sticky', top: 0, zIndex: 30, background: 'rgba(11, 16, 23, 0.94)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
      <div style={{ maxWidth: 1240, margin: '0 auto', padding: '8px clamp(16px, 2vw, 24px)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px 28px' }}>
        <a href={home ? '#top' : '/'} aria-label="Stakeout Search home" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' }}>
          <img src="/brand/stakeout-mark.png" alt="" width={34} height={34} style={{ width: 34, height: 34 }} />
          <Wordmark size={18} />
        </a>
        <nav aria-label="Main" className="so-wide" style={{ flex: '1 1 auto', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0 20px', fontSize: 14, lineHeight: 1.4, color: '#CBD5E1' }}>
          {links.map((l) => (
            <a key={l.id} href={l.href} onClick={l.onClick} style={{ padding: '13px 0' }}>{l.label}</a>
          ))}
          <a href={HREF.pricing} aria-current={page === 'pricing' ? 'page' : undefined} style={pricingLink}>Pricing</a>
        </nav>
        <div className="so-wide" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <a href={HREF.login} style={{ padding: '13px 14px', fontSize: 14, lineHeight: 1.4, color: '#CBD5E1' }}>Log in</a>
          {/* On the pricing page the plans come first: the Proof Pack is a link under them. */}
          <a className="so-btn" href={plans ? (page === 'pricing' ? HREF.plans : HREF.closer) : HREF.firstAudit} style={quiet ? ctaQuiet : ctaSmall}>{plans ? (page === 'pricing' ? 'Choose a plan' : `Live 5G Proof · ${usd(CLOSER.cents)}`) : `Run my ${usd(WELCOME.cents)} audit`}</a>
        </div>
        {home && (plans
          ? <a className={'lp-mobile-audit so-btn' + (quiet ? ' is-quiet' : '')} href={HREF.closer} aria-label={CLOSER.name + ', ' + usd(CLOSER.cents)}>{usd(CLOSER.cents)} proof</a>
          : <a className={'lp-mobile-audit so-btn' + (quiet ? ' is-quiet' : '')} href={HREF.firstAudit} aria-label={'Run my ' + usd(WELCOME.cents) + ' audit'}>{usd(WELCOME.cents)} audit</a>)}
        <button
          type="button"
          className="so-burger"
          aria-expanded={open}
          aria-controls="so-menu"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen(!open)}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', background: 'transparent', border: '1px solid rgba(255, 255, 255, 0.16)', borderRadius: 10, color: '#F1F5F9' }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      <nav id="so-menu" aria-label="Menu" className="so-menu" data-open={open} style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', padding: '8px clamp(16px, 2vw, 24px) 18px' }}>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', fontSize: 16, lineHeight: 1.4 }}>
          {links.map((l) => (
            <li key={l.id}>
              <a href={l.href} onClick={l.onClick} style={{ display: 'block', padding: '12px 0', color: '#CBD5E1' }}>{l.label}</a>
            </li>
          ))}
          <li>
            <a href={HREF.pricing} onClick={() => setOpen(false)} aria-current={page === 'pricing' ? 'page' : undefined} style={{ display: 'block', padding: '12px 0', color: page === 'pricing' ? '#F1F5F9' : '#CBD5E1', fontWeight: page === 'pricing' ? 700 : 400 }}>Pricing</a>
          </li>
          <li>
            <a href={HREF.login} style={{ display: 'block', padding: '12px 0', color: '#CBD5E1' }}>Log in</a>
          </li>
        </ul>
        <a className="so-btn" href={plans ? (page === 'pricing' ? HREF.plans : HREF.closer) : HREF.firstAudit} style={{ ...ctaSmall, marginTop: 10, width: '100%', justifyContent: 'center', minHeight: 48, fontSize: 16 }}>{plans ? (page === 'pricing' ? 'Choose a plan' : `Get the ${CLOSER.name} · ${usd(CLOSER.cents)}`) : `Run my ${usd(WELCOME.cents)} audit`}</a>
      </nav>
    </header>
  );
}

/** The footer, with a line about where the page's numbers come from. */
export function SiteFoot({ note }: { note: ReactNode }) {
  const link = { padding: '13px 0' };
  return (
    <footer style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
      <div style={{ maxWidth: 1240, margin: '0 auto', padding: '40px clamp(16px, 2vw, 24px) 48px', display: 'flex', flexWrap: 'wrap', gap: '24px 48px', justifyContent: 'space-between' }}>
        <div style={{ flex: '1 1 360px', minWidth: 0 }}>
          <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/brand/stakeout-mark.png" alt="" width={28} height={28} style={{ width: 28, height: 28 }} />
            <Wordmark size={16} />
          </p>
          <p style={{ margin: '14px 0 0', fontSize: 13.5, lineHeight: 1.65, color: '#94A3B8', maxWidth: 580 }}>{note}</p>
          <p style={{ margin: '14px 0 0', fontSize: 12.5, lineHeight: 1.6, color: '#94A3B8' }}>© 2026 Marketing Divine LLC d/b/a Stakeout Search. Not affiliated with Google LLC.</p>
        </div>
        <nav aria-label="Footer" style={{ flex: '1 1 300px', display: 'flex', flexWrap: 'wrap', alignContent: 'flex-start', gap: '0 22px', fontSize: 14, lineHeight: 1.4, color: '#CBD5E1' }}>
          <a href={HREF.pricing} style={link}>Pricing</a>
          <a href={HREF.demo} style={link}>Live demo</a>
          <a href={HREF.truth} style={link}>The truth about grids</a>
          <a href={HREF.integrity} style={link}>Device integrity</a>
          <a href={HREF.agency} style={link}>Agency Rescue Sprints</a>
          <a href={HREF.privacy} style={link}>Privacy</a>
          <a href={HREF.terms} style={link}>Terms</a>
          <a href={HREF.login} style={link}>Log in</a>
          <a href={HREF.support} style={link}>support@stakeoutsearch.com</a>
        </nav>
      </div>
    </footer>
  );
}

export type FaqItem = [question: string, answer: ReactNode];

/** Questions and answers, one open at a time (the first to start with). */
export function Faq({ id, items, wide }: { id: string; items: FaqItem[]; wide?: boolean }) {
  const [open, setOpen] = useState(0);
  return (
    <section id={id} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
      <div style={{ maxWidth: wide ? 900 : 920, margin: '0 auto', padding: wide ? 'clamp(64px, 8vw, 104px) clamp(16px, 2vw, 24px)' : 'clamp(56px, 7vw, 96px) clamp(16px, 2vw, 24px)' }}>
        <h2 style={{ margin: 0, fontWeight: 800, fontSize: wide ? 'clamp(32px, 3.6vw, 52px)' : 'clamp(30px, 3.2vw, 46px)', lineHeight: 1.12, letterSpacing: '-0.025em' }}>Questions</h2>
        <div style={{ marginTop: wide ? 32 : 28, borderTop: '1px solid rgba(255, 255, 255, 0.1)' }}>
          {items.map(([q, a], i) => {
            const on = i === open;
            return (
              <div key={q} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.1)' }}>
                <h3 style={{ margin: 0, fontSize: 'inherit', lineHeight: 'inherit' }}>
                  <button
                    type="button"
                    id={`${id}-q${i + 1}`}
                    aria-expanded={on}
                    aria-controls={`${id}-a${i + 1}`}
                    onClick={() => setOpen(on ? -1 : i)}
                    style={{ width: '100%', minHeight: 56, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '18px 0', background: 'transparent', border: 'none', color: '#F1F5F9', fontFamily: 'inherit', fontSize: 17, lineHeight: 1.45, fontWeight: 600, textAlign: 'left' }}
                  >
                    <span>{q}</span>
                    <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: 999, border: '1px solid rgba(255, 255, 255, 0.16)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, lineHeight: 1, color: ACCENT }}>{on ? '−' : '+'}</span>
                  </button>
                </h3>
                {on && (
                  <div id={`${id}-a${i + 1}`} role="region" aria-labelledby={`${id}-q${i + 1}`} style={{ padding: '0 48px 20px 0', fontSize: 15.5, lineHeight: 1.7, color: '#CBD5E1' }}>
                    {a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
