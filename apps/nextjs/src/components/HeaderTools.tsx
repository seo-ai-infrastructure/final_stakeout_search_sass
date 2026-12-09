'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bell, Building2, Check, CheckCircle2, ChevronDown, Layers, Plus, Search } from 'lucide-react';
import styles from './DashboardHeader.module.css';
import { usePathname } from 'next/navigation';
import { clientWorkspaceHref } from '@/lib/productNavigation';

type Client = { key: string; name: string; place: string; scans: number };
type Alert = { id: string; kind: 'change' | 'scan'; client: string; title: string; detail: string; at: string; href: string };
type Data = { clients: Client[]; alerts: Alert[] };
const SEEN = 'so_alerts_seen';
const ago = (iso: string) => { const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
const clientUrl = (key: string) => (key ? '/scans?client=' + encodeURIComponent(key) : '/scans');

/** One fetch for the whole header: the account's clients and its alerts. */
export function useHeaderData() {
  const [data, setData] = useState<Data>({ clients: [], alerts: [] });
  useEffect(() => {
    fetch('/api/header', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.clients) setData(d); }).catch(() => {});
  }, []);
  return data;
}

/** Closes a popover on a click outside it and on Escape. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return { open, setOpen, ref };
}

/** The client switcher: opens a client's scans (the Scans page filtered to that business). */
export function ClientSwitcher({ clients }: { clients: Client[] }) {
  const pathname = usePathname();
  const { open, setOpen, ref } = usePopover();
  const [q, setQ] = useState('');
  const [current, setCurrent] = useState('');
  useEffect(() => { setCurrent(new URLSearchParams(window.location.search).get('client') ?? ''); }, [pathname]);
  const selectedClientUrl = (key: string) => clientWorkspaceHref(pathname, key);
  const shown = useMemo(() => clients.filter((c) => !q.trim() || (c.name + ' ' + c.place).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40), [clients, q]);
  const picked = clients.find((c) => c.key === current);
  const clientLabel = picked ? picked.name : `All clients (${clients.length})`;
  if (!clients.length) return null;
  return (
    <div className={styles.toolWrap} ref={ref}>
      <span className={styles.slash} aria-hidden="true">/</span>
      <button type="button" className={styles.switcher} aria-label={`Switch client: ${clientLabel}`} title={clientLabel} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {picked ? <span className={styles.dot} aria-hidden="true" /> : <Building2 size={14} aria-hidden="true" />}
        <span className={styles.switcherName}>{clientLabel}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.panel + ' ' + styles.panelLeft}>
          <label className={styles.find}><Search size={14} aria-hidden="true" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a client or town" aria-label="Find a client or town" /></label>
          <ul role="listbox" aria-label="Clients" className={styles.list}>
            {!q.trim() && <li><a role="option" aria-selected={!current} href={selectedClientUrl('')} className={styles.row}><span className={styles.rowMain}><Layers size={15} aria-hidden="true" /><span><b>All clients ({clients.length})</b><small>Your shared client workspace</small></span></span>{!current && <Check size={15} aria-hidden="true" />}</a></li>}
            {shown.map((c) => (
              <li key={c.key}><a role="option" aria-selected={c.key === current} href={selectedClientUrl(c.key)} className={styles.row}><span className={styles.rowMain}><span className={styles.dot} aria-hidden="true" /><span><b>{c.name}</b><small>{[c.place, c.scans + (c.scans === 1 ? ' scan' : ' scans')].filter(Boolean).join(' · ')}</small></span></span>{c.key === current && <Check size={15} aria-hidden="true" />}</a></li>
            ))}
            {!shown.length && <li className={styles.none}>No client matches that.</li>}
          </ul>
          <a href="/new-scan" className={styles.panelFoot}><Plus size={14} aria-hidden="true" />Scan a new client</a>
        </div>
      )}
    </div>
  );
}

const PLACES: [string, string][] = [['New scan', '/new-scan'], ['Scans', '/scans'], ['Stakeout Office', '/office'], ['Prospects', '/prospects'], ['Locations', '/profiles'], ['AI Agents', '/profiles?tab=agents'], ['Playbooks', '/learn'], ['Fulfillment', '/services'], ['Plan and billing', '/profiles?tab=plan']];

/** Jump to (Ctrl K or ⌘K): a page, or a client's scans. */
export function JumpTo({ clients }: { clients: Client[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v); }
      else if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => { if (open) setQ(''); }, [open]);
  const t = q.trim().toLowerCase();
  const places = PLACES.filter(([label]) => !t || label.toLowerCase().includes(t));
  const found = clients.filter((c) => !t || (c.name + ' ' + c.place).toLowerCase().includes(t)).slice(0, 8);
  const first = places[0]?.[1] ?? (found[0] ? clientUrl(found[0].key) : null);
  return (
    <>
      <button type="button" className={styles.jump} onClick={() => setOpen(true)} aria-label="Jump to a page or a client (Ctrl K)" title="Jump to a page or a client">
        <Search size={14} aria-hidden="true" /><span className={styles.jumpText}>Jump to</span><kbd className={styles.kbd}>Ctrl K</kbd>
      </button>
      {open && (
        <div className={styles.overlay} onMouseDown={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Jump to" className={styles.palette} onMouseDown={(e) => e.stopPropagation()}>
            <form className={styles.find} onSubmit={(e) => { e.preventDefault(); if (first) window.location.assign(first); }}>
              <Search size={15} aria-hidden="true" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jump to a page or a client" aria-label="Jump to a page or a client" />
            </form>
            <ul className={styles.list}>
              {places.length > 0 && <li className={styles.heading}>Pages</li>}
              {places.map(([label, href]) => <li key={href}><a href={href} className={styles.row}><span className={styles.rowMain}><span><b>{label}</b></span></span></a></li>)}
              {found.length > 0 && <li className={styles.heading}>Clients</li>}
              {found.map((c) => <li key={c.key}><a href={clientUrl(c.key)} className={styles.row}><span className={styles.rowMain}><Building2 size={15} aria-hidden="true" /><span><b>{c.name}</b><small>{c.place}</small></span></span></a></li>)}
              {!places.length && !found.length && <li className={styles.none}>Nothing matches that.</li>}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

/** The alerts bell: listing changes the watchdog found, and scans that finished. */
export function AlertsBell({ alerts }: { alerts: Alert[] }) {
  const { open, setOpen, ref } = usePopover();
  const [seen, setSeen] = useState<number>(Number.MAX_SAFE_INTEGER);
  useEffect(() => { try { setSeen(Number(window.localStorage.getItem(SEEN)) || 0); } catch { setSeen(0); } }, []);
  const unread = alerts.filter((a) => Date.parse(a.at) > seen).length;
  const markRead = () => { const now = Date.now(); setSeen(now); try { window.localStorage.setItem(SEEN, String(now)); } catch { /* this visit only */ } };
  return (
    <div className={styles.toolWrap} ref={ref}>
      <button type="button" className={styles.bell} aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `Alerts: ${unread} new` : 'Alerts'} onClick={() => setOpen((v) => !v)}>
        <Bell size={16} aria-hidden="true" />
        {unread > 0 && <span className={styles.count} aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Alerts" className={styles.panel + ' ' + styles.panelRight + ' ' + styles.feed}>
          <div className={styles.feedHead}><b>Alerts{unread > 0 && <span className={styles.newTag}>{unread} new</span>}</b>{unread > 0 && <button type="button" onClick={markRead}>Mark all read</button>}</div>
          <ul className={styles.list}>
            {alerts.map((a) => (
              <li key={a.id}><a href={a.href} className={styles.alert} data-new={Date.parse(a.at) > seen ? true : undefined}>
                {a.kind === 'change' ? <AlertTriangle size={16} aria-hidden="true" className={styles.warn} /> : <CheckCircle2 size={16} aria-hidden="true" className={styles.ok} />}
                <span><span className={styles.alertTop}><b>{a.client}</b><small>{ago(a.at)}</small></span><span className={styles.alertTitle}>{a.title}</span><span className={styles.alertDetail}>{a.detail}</span></span>
              </a></li>
            ))}
            {!alerts.length && <li className={styles.none}>Nothing new. Listing changes and finished scans show here.</li>}
          </ul>
          <a href="/profiles?tab=changes" className={styles.panelFoot}>See every listing change</a>
        </div>
      )}
    </div>
  );
}
