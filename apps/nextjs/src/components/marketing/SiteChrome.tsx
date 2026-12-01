import Link from 'next/link';
import GlobalHeader from './GlobalHeader';

/** New accounts are closed unless NEXT_PUBLIC_SIGNUPS_OPEN=true. */
export const SIGNUPS_OPEN = process.env.NEXT_PUBLIC_SIGNUPS_OPEN === 'true';

/** The "create an account" button, or "Sign in" while new accounts are closed. */
export function JoinLink({ className }: { className: string }) {
  return SIGNUPS_OPEN ? (
    <Link href="/login?mode=register" className={className}>Create your account</Link>
  ) : (
    <Link href="/login" className={className}>Sign in</Link>
  );
}

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="Stakeout Search home">
      <img src="/brand/stakeout-mark.png" alt="" width={44} height={44} className="h-11 w-11" />
      <span className="mk-display text-lg font-semibold tracking-wide">Stakeout Search</span>
    </Link>
  );
}

/** The public header, shared by every page (GlobalHeader). */
export function SiteHeader({ current }: { current?: string }) {
  return <GlobalHeader current={current} />;
}

export function SiteFooter({ note }: { note?: string }) {
  return (
    <footer className="border-t border-[#1b2431]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-[#9aa7b8] sm:px-8">
        <Logo />
        <nav className="flex flex-wrap gap-5" aria-label="Footer">
          <Link href="/truth" className="hover:text-white">The truth about grids</Link>
          <Link href="/demo" className="hover:text-white">Live demo</Link>
          <Link href="/pricing" className="hover:text-white">Pricing</Link>
          <Link href="/login" className="hover:text-white">Sign in</Link>
          <Link href="/privacy" className="hover:text-white">Privacy</Link>
          <Link href="/terms" className="hover:text-white">Terms</Link>
          <a href="mailto:support@stakeoutsearch.com" className="hover:text-white">support@stakeoutsearch.com</a>
        </nav>
        <p className="w-full text-xs text-[#6b7686]">
          © 2026 Marketing Divine LLC d/b/a Stakeout Search. Not affiliated with Google. Google Maps is a trademark of Google LLC.{note ? ' ' + note : ''}
        </p>
      </div>
    </footer>
  );
}
