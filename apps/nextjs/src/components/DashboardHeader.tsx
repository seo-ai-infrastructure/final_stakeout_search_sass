'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LockKeyhole, Menu, X } from 'lucide-react';
import { UserSessionBadge } from './UserSessionBadge';
import { AlertsBell, ClientSwitcher, JumpTo, useHeaderData } from './HeaderTools';
import styles from './DashboardHeader.module.css';
import type { NavigationProps } from '@/lib/navigation';
import { OfficeBetaAnnouncement } from './OfficeBetaAnnouncement';
import { productHref } from '@/lib/productNavigation';

export type DashboardHeaderProps = NavigationProps & { publicNavigation?: boolean };

export function DashboardHeader({ isAdmin, researchLibrary, prospecting, profilesOpen, connected, user, publicNavigation = false }: DashboardHeaderProps) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const header = useHeaderData();
  // Places only: New scan is the button on the right; plan and sign-out are in the account menu. Listings and AI agents are two tabs of the same page.
  const [profileTab, setProfileTab] = useState('');
  const [activeClient, setActiveClient] = useState('');
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setProfileTab(params.get('tab') ?? '');
    setActiveClient(params.get('client') ?? '');
  }, [pathname]);
  const onProfiles = pathname === '/profiles' || pathname.startsWith('/profiles/');
  const links: { href: string; label: string; hard?: boolean; on?: boolean; admin?: boolean; connect?: boolean; tone?: 'red' | 'yellow' }[] = [
    { href: '/scans', label: 'Scans' },
    { href: '/office', label: 'Office' },
    ...(prospecting ? [{ href: '/prospects', label: 'Prospects' }] : []),
    ...(profilesOpen ? [
      { href: '/profiles', label: connected ? 'Locations' : 'Connect Google', connect: !connected, hard: true, on: onProfiles && profileTab !== 'agents' },
      { href: '/profiles?tab=agents', label: 'AI Agents', hard: true, on: onProfiles && profileTab === 'agents' },
    ] : []),
    { href: '/intelligence', label: 'Intelligence' },
    { href: '/learn', label: 'Playbooks', tone: 'red' },
    { href: '/webinars', label: 'Webinars', hard: true },
    { href: '/intelligence-lab', label: 'Intelligence Lab' },
    { href: '/services', label: 'Fulfillment', tone: 'yellow' },
  ];

  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const renderLinks = () => links.map((link) => {
    const active = link.on ?? (pathname === link.href || pathname.startsWith(link.href + '/') || (link.href === '/scans' && pathname.startsWith('/new-scan')));
    const inner = <>
      <span>{link.label}</span>
      {link.admin && <span className={styles.adminBadge} title="Only admins can see this"><LockKeyhole size={10} aria-hidden="true" />Admin only</span>}
      {link.connect && <span className={styles.free}>Free</span>}
    </>;
    const common = { className: styles.navLink, 'aria-current': active ? ('page' as const) : undefined, 'data-connect': link.connect ? true : undefined, 'data-tone': link.tone };
    // The two tabs of the Connected Accounts page are opened afresh, so the page shows the right one.
    return link.hard
      ? <a key={link.href} href={productHref(link.href, activeClient)} {...common}>{inner}</a>
      : <Link key={link.href} href={productHref(link.href, activeClient)} {...common} onClick={() => setMenuOpen(false)}>{inner}</Link>;
  });

  // Pages only the admin can open, on a strip of their own so they are never buried in a menu.
  const adminLinks: [string, string][] = [['/admin/gbp-sprints', 'GBP sprint orders'], ['/admin/devices', 'Device fleet'], ['/admin/scans', 'All scans'], ['/admin/webinar', 'Webinar registrations']];

  return <><header className={styles.header}>
    <div className={styles.bar}>
      <Link href={productHref('/scans', activeClient)} className={styles.brand} aria-label="Stakeout Search: scans" onClick={() => setMenuOpen(false)}>
        <img src="/brand/stakeout-header-3d.svg" alt="" width={159} height={43} className={styles.brandMark} />
      </Link>
      <ClientSwitcher clients={header.clients} />
      <nav className={styles.desktopNav} aria-label="Workspace">{renderLinks()}</nav>
      <div className={styles.tools}><JumpTo clients={header.clients} /><AlertsBell alerts={header.alerts} /></div>
      <div className={styles.account}><UserSessionBadge initialUser={user} admin={isAdmin} readOnlyNavigation={publicNavigation} /></div>
      <button ref={toggleRef} type="button" className={styles.menuToggle} aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="workspace-navigation" onClick={() => setMenuOpen((value) => !value)}>
        {menuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
      </button>
    </div>
    {menuOpen && <div className={styles.mobileMenu}>
      <button type="button" className={styles.backdrop} tabIndex={-1} aria-label="Close navigation menu" onClick={() => setMenuOpen(false)} />
      <nav id="workspace-navigation" className={styles.menuPanel} aria-label="Workspace menu">{renderLinks()}</nav>
    </div>}
  </header>
  {isAdmin && <nav className={styles.adminBar} aria-label="Admin pages">
    <span className={styles.adminBarLabel}><LockKeyhole size={12} aria-hidden="true" />Admin</span>
    {adminLinks.map(([href, label]) => <Link key={href} href={href} className={styles.adminBarLink} aria-current={pathname === href || pathname.startsWith(href + '/') ? 'page' : undefined}>{label}</Link>)}
    {researchLibrary && !publicNavigation && <a className={styles.adminBarLink} href="/admin/research-library">Research library</a>}
  </nav>}
  <OfficeBetaAnnouncement /></>;
}
