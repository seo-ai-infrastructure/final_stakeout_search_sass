// apps/nextjs/src/components/UserSessionBadge.tsx
'use client';
import React, { useEffect, useRef, useState } from 'react';
import { gaUser } from '@/lib/ga';
import { useRouter } from 'next/navigation';
import { ChevronDown, ClipboardList, CreditCard, Link2, List, LogOut, Plus, Smartphone, X, Zap } from 'lucide-react';
import Link from 'next/link';
import { CreditTopUpModal } from '@/components/CreditTopUpModal';
import { paidMessage } from '@/lib/pricing';
import { trackPurchase } from '@/lib/googleTag';
import { notifyNavigationSessionChanged } from '@/lib/navigationSession';
import styles from './UserSessionBadge.module.css';
type SessionUser = { email: string; name?: string | null; creditBalance: number; /** This month on the plan (see /api/user/me); null without a plan. */ usage?: { plan: string; monthly: number; left: number; resetsAt: string | null } | null; /** A plan nearly used up this month (see /api/user/me). */ boost?: { due: boolean; left: number; monthly: number; month: number } | null; /** Signed in as a team member: who, and whose account (paused: no seat for them now). */ team?: { email: string; owner: string | null; paused: boolean } | null };
/** The Boost offer is shown once per billing month in this browser (storage can be missing or refuse: then once per visit). */
const offerKey = (month: number) => 'stakeout:boost-offer:' + month;
function offerSeen(month: number) { try { return window.localStorage.getItem(offerKey(month)) === '1'; } catch { return false; } }
function markOfferSeen(month: number) { try { window.localStorage.setItem(offerKey(month), '1'); } catch { /* once per visit then */ } }
export function UserSessionBadge({ initialUser, admin = false, readOnlyNavigation = false }: { initialUser?: SessionUser; admin?: boolean; readOnlyNavigation?: boolean } = {}) {
  const router = useRouter();
  const [account, setUser] = useState<SessionUser | null>(initialUser ?? null);
  const [buying, setBuying] = useState(false);
  const [want, setWant] = useState('');
  const [paid, setPaid] = useState('');
  // The Boost offer, when the plan's month is nearly used up and it has not been shown this month.
  const [offer, setOffer] = useState<{ left: number; monthly: number; month: number } | null>(null);
  // From a button on the site (?buy=<item>, such as the $5 first audit): open the price list on that item, tidy the address.
  useEffect(() => {
    if (readOnlyNavigation) return;
    const q = new URLSearchParams(window.location.search);
    const item = q.get('buy');
    if (!item) return;
    q.delete('buy');
    window.history.replaceState(null, '', window.location.pathname + (q.size ? '?' + q : '') + window.location.hash);
    setWant(item);
    setBuying(true);
  }, [readOnlyNavigation]);
  // Back from Stripe (?paid=<checkout id>): record the payment, show the new balance, tidy the address.
  useEffect(() => {
    if (readOnlyNavigation) return;
    const q = new URLSearchParams(window.location.search);
    const id = q.get('paid');
    if (!id) return;
    q.delete('paid');
    window.history.replaceState(null, '', window.location.pathname + (q.size ? '?' + q : '') + window.location.hash);
    if (id === 'cancelled') return;
    setPaid('Confirming your payment…');
    fetch('/api/billing/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: id }) })
      .then(async (r) => ({ ok: r.ok, d: await r.json() }))
      .then(({ ok, d }) => {
        setPaid(ok ? paidMessage(d) : d.error || 'Your payment is still being confirmed. Your phone sessions will appear shortly.');
        // The ad conversion, once per checkout (refunds and free checkouts aren't counted).
        if (ok && !d.refunded) trackPurchase({ id, cents: Number(d.cents), item: typeof d.plan === 'string' ? d.plan : typeof d.key === 'string' ? d.key : undefined });
        window.dispatchEvent(new Event('balance-change'));
      })
      .catch(() => setPaid('Your payment is still being confirmed. Your phone sessions will appear shortly.'));
  }, [readOnlyNavigation]);
  useEffect(() => {
    // A public article's navigation must never settle a subscription or grant monthly sessions.
    if (readOnlyNavigation) return;
    const update = () =>
      fetch('/api/user/me', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.email) { setUser(data); gaUser(data.plan, data.email); }
          if (data?.boost?.due && !offerSeen(data.boost.month)) setOffer({ left: data.boost.left, monthly: data.boost.monthly, month: data.boost.month });
        })
        .catch(() => {});
    void update();
    window.addEventListener('balance-change', update);
    return () => window.removeEventListener('balance-change', update);
  }, [readOnlyNavigation]);
  // The session panel, closed the same way.
  const [usageOpen, setUsageOpen] = useState(false);
  const usageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!usageOpen) return;
    const away = (e: MouseEvent) => { if (usageRef.current && !usageRef.current.contains(e.target as Node)) setUsageOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setUsageOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [usageOpen]);
  // The account menu closes on a click outside it and on Escape.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [menuOpen]);
  async function handleLogout() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Sign out failed');
      notifyNavigationSessionChanged('signed-out');
      if (readOnlyNavigation) window.location.assign('/login');
      else { router.push('/login'); router.refresh(); }
    } catch {
      setPaid('Unable to sign out. Please try again.');
    }
  }
  const user = readOnlyNavigation ? initialUser ?? null : account;
  if (!user) return null;
  return (
    <div className={styles.session}>
      {paid && (
        <p role="status" className={styles.paid}>
          {paid}
          <button type="button" onClick={() => setPaid('')} aria-label="Dismiss"><X size={15} aria-hidden="true" /></button>
        </p>
      )}
      <div className={styles.menuWrap} ref={usageRef}>
        <button
          type="button"
          onClick={() => setUsageOpen((v) => !v)}
          title="Phone sessions: what is left and how to get more"
          aria-haspopup="dialog"
          aria-expanded={usageOpen}
          aria-label={user.creditBalance.toLocaleString() + ' phone sessions. See what is left and get more'}
          className={styles.points}
        >
          <Zap className="h-3.5 w-3.5" />
          <span>{user.creditBalance.toLocaleString()}<span className={styles.unit}>sessions</span></span>
        </button>
        {usageOpen && (
          <div role="dialog" aria-label="Phone sessions" className={styles.menu + ' ' + styles.usage}>
            <div className={styles.usageTop}><b>Phone sessions</b>{user.usage && <span className={styles.planTag}>{user.usage.plan}</span>}</div>
            {user.usage && user.usage.monthly > 0 ? (
              <>
                <div className={styles.usageLine}><span><b>{user.usage.left.toLocaleString()}</b> of {user.usage.monthly.toLocaleString()} left this month</span>{user.usage.resetsAt && <span>Resets {new Date(user.usage.resetsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>}</div>
                <div className={styles.meter}><span style={{ width: Math.max(2, Math.min(100, (user.usage.left / user.usage.monthly) * 100)) + '%' }} data-low={user.usage.left < user.usage.monthly * 0.2 ? true : undefined} /></div>
              </>
            ) : (
              <div className={styles.usageLine}><span><b>{user.creditBalance.toLocaleString()}</b> in your balance</span></div>
            )}
            <p className={styles.usageNote}>One grid point uses one phone session, so a 5×5 scan uses 25.</p>
            <div className={styles.usageActions}>
              <button type="button" onClick={() => {
                setUsageOpen(false);
                if (readOnlyNavigation) window.location.assign('/scans?buy=all');
                else setBuying(true);
              }}>Add sessions</button>
              <a href="/profiles?tab=plan">{user.usage ? 'Upgrade' : 'See plans'}</a>
            </div>
          </div>
        )}
      </div>
      {offer && !buying && (
        <section role="dialog" aria-label="Running low on phone sessions" className="fixed bottom-4 right-4 z-40 w-[min(92vw,360px)] space-y-3 rounded-xl border border-emerald-500/40 bg-slate-900 p-4 text-sm text-slate-200 shadow-2xl">
          <p className="text-base font-bold text-white">Running low on phone sessions</p>
          <p>{offer.left.toLocaleString()} of this month’s {offer.monthly.toLocaleString()} plan sessions are left. A Boost adds 250 more for $39, or move up a plan for more every month.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => { markOfferSeen(offer.month); setOffer(null); setWant('boost-250'); setBuying(true); }} className="min-h-[40px] flex-1 rounded-lg bg-emerald-400 px-3 font-bold text-slate-950">Get the Boost</button>
            <button type="button" onClick={() => { markOfferSeen(offer.month); setOffer(null); }} className="min-h-[40px] rounded-lg border border-slate-600 px-3 text-slate-200">Not now</button>
          </div>
        </section>
      )}
      {!readOnlyNavigation && <CreditTopUpModal
        isOpen={buying}
        want={want}
        onClose={() => setBuying(false)}
        userId=""
        currentBalance={user.creditBalance}
        onBalanceUpdated={(n) => setUser((u) => (u ? { ...u, creditBalance: n } : u))}
      />}
      <Link href="/new-scan" className={styles.newScan} aria-label="New scan"><Plus size={15} strokeWidth={2.6} aria-hidden="true" /><span>New scan</span></Link>
      <div className={styles.menuWrap} ref={menuRef}>
        <button type="button" className={styles.menuButton} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Account menu" onClick={() => setMenuOpen((v) => !v)}>
          <span className={styles.avatar} aria-hidden="true">{(user.name || user.email).trim().charAt(0).toUpperCase()}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {menuOpen && (
          <div role="menu" className={styles.menu}>
            <p className={styles.menuWho} title={user.team?.paused ? 'The account that added you has no seat for you on its plan right now.' : undefined}>{user.team ? (user.team.owner && !user.team.paused ? `${user.team.email} · in ${user.team.owner}’s account` : `${user.team.email} · team access paused`) : user.name || user.email}</p>
            <a role="menuitem" href="/profiles" className={styles.menuItem}><Link2 size={15} aria-hidden="true" />Connected accounts</a>
            <a role="menuitem" href="/profiles?tab=plan" className={styles.menuItem}><CreditCard size={15} aria-hidden="true" />Plan and billing</a>
            {admin && <Link role="menuitem" href="/admin/gbp-sprints" className={styles.menuItem} onClick={() => setMenuOpen(false)}><ClipboardList size={15} aria-hidden="true" />GBP sprint orders<span className={styles.menuTag}>Admin</span></Link>}
            {admin && <Link role="menuitem" href="/admin/devices" className={styles.menuItem} onClick={() => setMenuOpen(false)}><Smartphone size={15} aria-hidden="true" />Device fleet<span className={styles.menuTag}>Admin</span></Link>}
            {admin && <Link role="menuitem" href="/admin/scans" className={styles.menuItem} onClick={() => setMenuOpen(false)}><List size={15} aria-hidden="true" />All scans<span className={styles.menuTag}>Admin</span></Link>}
            {admin && <Link role="menuitem" href="/admin/webinar" className={styles.menuItem} onClick={() => setMenuOpen(false)}><List size={15} aria-hidden="true" />Webinar registrations<span className={styles.menuTag}>Admin</span></Link>}
            <button type="button" role="menuitem" onClick={handleLogout} className={styles.menuItem + ' ' + styles.menuOut}><LogOut size={15} aria-hidden="true" />Sign out</button>
          </div>
        )}
      </div>
    </div>
  );
}
