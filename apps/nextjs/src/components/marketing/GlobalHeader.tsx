import type { ReactNode } from 'react';
import { GLOBAL_HEADER_CSS, GLOBAL_HEADER_LINKS } from './globalHeaderCss';
import WebinarNavLabel from './WebinarNavLabel';
import { SessionAwareHeader } from '../SessionAwareHeader';

const SIGNUPS_OPEN = process.env.NEXT_PUBLIC_SIGNUPS_OPEN === 'true';
const Chevron = () => (
  <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="#5b6b80" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/**
 * The header on every public page: the same links everywhere, Sign in always in reach, and on a
 * phone a menu that drops down. `current` marks the page being read. `cta` is a page's own main
 * button (the homepage's pocket test, the pricing page's plans); without one it is "Get started"
 * while new accounts are open. The phone menu is a <details>, so it opens without any script.
 */
export default function GlobalHeader({ current, cta, home }: { current?: string; cta?: ReactNode; /** On the homepage the logo goes to the top of the page. */ home?: boolean }) {
  const main = cta ?? (SIGNUPS_OPEN ? <a className="gh-cta" href="/login?mode=register">Get started</a> : null);
  return (
    <SessionAwareHeader><header className="gh">
      <style dangerouslySetInnerHTML={{ __html: GLOBAL_HEADER_CSS }} />
      <div className="gh-in">
        <a className="gh-logo" href={home ? '#top' : '/'} aria-label="Stakeout Search home">
          <img src="/brand/stakeout-mark.png" alt="" width={40} height={40} />
          <span>Stakeout Search</span>
        </a>
        <nav className="gh-nav gh-wide" aria-label="Main">
          {GLOBAL_HEADER_LINKS.filter((l) => !l.quiet).map((l) => (
            <a key={l.key} className="gh-l" href={l.href} aria-current={current === l.key ? 'page' : undefined}>{l.key === 'webinar' ? <WebinarNavLabel /> : l.label}</a>
          ))}
        </nav>
        <div className="gh-side">
          <a className="gh-s" href="/login">Sign in</a>
          {main && <span className="gh-wide">{main}</span>}
          <details className="gh-m">
            <summary aria-label="Menu">
              <svg className="gh-open" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M3 6h16M3 11h16M3 16h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              <svg className="gh-close" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 5l12 12M17 5L5 17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </summary>
            <nav className="gh-menu" aria-label="Menu">
              {GLOBAL_HEADER_LINKS.map((l) => (
                <a key={l.key} className={'gh-row' + (l.quiet ? ' gh-q' : '')} href={l.href} aria-current={current === l.key ? 'page' : undefined}>
                  <span>{l.key === 'webinar' ? <WebinarNavLabel /> : l.label}</span><Chevron />
                </a>
              ))}
              {main && <div className="gh-foot">{main}</div>}
            </nav>
          </details>
        </div>
      </div>
    </header></SessionAwareHeader>
  );
}
