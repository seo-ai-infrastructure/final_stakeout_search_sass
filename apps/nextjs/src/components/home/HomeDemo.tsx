'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, CirclePlay, MapPin, Menu, Plus, X } from 'lucide-react';
import { DEMO, TRACKER_GRID, shareReportUrl, type RealPin } from '@/lib/demo-real-scans';
import { gaEvent } from '@/lib/ga';
import { HREF } from '../marketing/links';
import { GLOBAL_HEADER_LINKS } from '../marketing/globalHeaderCss';
import { REPORT_URL } from './data';

const sample = DEMO.scans.grid;
const resources = GLOBAL_HEADER_LINKS.filter(r => r.key !== 'pricing' && r.key !== 'office');
// Time offsets verified against the original Nov 15 phone recording at R3C7.
const chapters = [
  { time: 5, label: 'Local ads' },
  { time: 28, label: 'AI answer' },
  { time: 143, label: 'Map pack' },
];
const readableName = (name: string) => name.replace("Stuart's", 'Stuart’s');

export function HomeNav({ logo, action }: { logo: ReactNode; action: ReactNode }) {
  const [mobile, setMobile] = useState(false);
  const [more, setMore] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const hamburger = useRef<HTMLButtonElement>(null);
  const dropdown = useRef<HTMLButtonElement>(null);
  const close = () => { setMobile(false); setMore(false); };
  useEffect(() => {
    const dismiss = (e: Event) => { if (!nav.current?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (more) { setMore(false); dropdown.current?.focus(); }
      else if (mobile) { setMobile(false); hamburger.current?.focus(); }
    };
    const onClick = (e: MouseEvent) => {
      const placement = (e.target as Element)?.closest<HTMLElement>('.sh-start')?.dataset.cta;
      if (placement) gaEvent('home_offer_click', { placement });
    };
    document.addEventListener('click', onClick);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [more, mobile]);
  return <header ref={nav} className="sh-header" onClick={e => {
    if ((e.target as Element).closest('a, .sh-start')) close();
  }}>
    <div className="sh-wrap sh-nav">
      <a href="#top" aria-label="Stakeout Search home">{logo}</a>
      <button className="sh-hamburger" type="button" ref={hamburger} aria-label={mobile ? 'Close navigation' : 'Open navigation'} aria-expanded={mobile} aria-controls="sh-nav" onClick={() => {setMobile(!mobile);setMore(false);}}>{mobile ? <X/> : <Menu/>}</button>
      <nav id="sh-nav" aria-label="Main" data-open={mobile}>
        <a className="sh-mobile-login" href={HREF.login}>Sign in</a>
        <a href="#how-it-works" onFocus={() => setMore(false)}>How it works</a>
        <a href="#head-to-head" onFocus={() => setMore(false)}>Sample report</a>
        <a href="#pricing" onFocus={() => setMore(false)}>Pricing</a>
        <div className="sh-resources">
          <button ref={dropdown} type="button" onClick={() => setMore(!more)} aria-controls={more ? "sh-links" : undefined} aria-expanded={more}>Resources <ChevronDown size={15}/></button>
          {more && <div className="sh-links" id="sh-links">
            <a href={HREF.office}>Stakeout Office</a>
            <a href={HREF.mcp}>Claude &amp; ChatGPT</a>
            {resources.map(r => <a key={r.key} href={r.href}>{r.key === 'webinar' ? 'Webinars' : r.label}</a>)}
            <a href="#call-guarantee">30-day guarantee</a>
            <a href="#faq">Common questions</a>
          </div>}
        </div>
      </nav>
      <div className="sh-access" onFocus={close}><a href={HREF.login}>Sign in</a>{action}</div>
    </div>
  </header>;
}

function description(p: RealPin) {
  if (p.solo) return 'Google showed only ' + readableName(p.solo) + ' in the local result.';
  if (!p.pack) return 'Google showed no local list or single-business panel here.';
  if (p.rank == null) return 'Stuart’s was missing from the local list.';
  const ads = p.adsAbove;
  if (ads == null || !ads) return 'Stuart’s ranked #' + p.rank + ' in the local list.';
  return 'Stuart’s ranked #' + p.rank + ' in the local list. ' + ads + (ads === 1 ? ' ad appeared' : ' ads appeared') + ' above it.';
}

export function SearchReplay({ pin, className, origin, ariaLabel, children }: {
  pin: RealPin; className: string; origin: string; ariaLabel?: string; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const src = '/api/proof/' + pin.pinId + '?kind=video&share=' + sample.shareToken;
  function jump(time: number) {
    const el = video.current;
    if (!el) return;
    el.currentTime = time;
    void el.play().catch(() => {}); // The native controls remain available if autoplay is blocked.
  }
  function play() {
    setError(false);
    setOpen(true);
    dialog.current?.showModal();
    gaEvent('home_recording_open', { placement: origin, point: pin.id });
  }
  return <>
    <button type="button" className={className} onClick={play} aria-label={ariaLabel} aria-haspopup="dialog">{children}</button>
    <dialog ref={dialog} className="sh-modal" aria-label="Search recording" onClick={e => {
      if (e.target === dialog.current) dialog.current.close();
    }} onClose={() => { video.current?.pause(); setOpen(false); }}>
      <div className="sh-player">
        <div className="sh-player-head">
          <strong>Lakeland, FL · {pin.id}</strong>
          <button type="button" aria-label="Close recording" onClick={() => dialog.current?.close()}><X size={22}/></button>
        </div>
        {open && !error && <video ref={video} src={src} controls playsInline autoPlay muted onError={() => setError(true)} aria-label={'Original mobile search for ' + DEMO.keyword} />}
        {open && !error && pin.id === 'R3C7' && <div className="sh-jumps" role="group" aria-label="Jump to a section of this recording">
          {chapters.map(c => <button key={c.time} type="button" onClick={() => jump(c.time)}>{c.label}</button>)}
        </div>}
        {error && <p role="alert">The video couldn’t play here. <a href={src} target="_blank" rel="noopener noreferrer">Open the original video</a>.</p>}
        <div className="sh-player-notes"><p>{description(pin)}</p>
          <small>{sample.date} · Android Chrome · Residential</small>
          <a href={HREF.sevenGrid}>View the full report</a>
        </div>
      </div>
    </dialog>
  </>;
}

type Layer = 'Rank tracker' | 'Phone results';
function badge(p: RealPin, layer: Layer) {
  if (layer === 'Phone results') {
    if (p.solo) return { label: 'S', color: p.solo === DEMO.business ? 'own' : 'other', title: 'Single business, ' + p.solo };
    if (!p.pack) return { label: '—', color: 'none', title: 'No local result' };
  }
  const n = layer === 'Rank tracker' ? TRACKER_GRID[p.row][p.col] : p.rank;
  return { label: n ?? '20+', color: n == null || n > 10 ? 'low' : n <= 3 ? 'top' : 'mid', title: n == null ? 'Outside top 20' : 'Rank ' + n };
}

export function LakelandReport() {
  const [layer, setLayer] = useState<Layer>('Rank tracker');
  const [pin, setPin] = useState(() => sample.pins.find(p => p.id === 'R3C7')!);
  const tracker = TRACKER_GRID[pin.row][pin.col];
  const local = pin.pack ? (pin.rank == null ? '20+' : '#' + pin.rank) : pin.solo ? 'Single business' : 'No list';
  const ai = !pin.aio ? 'No AI Overview' : !pin.aiCited ? 'Absent' : pin.aiPos ? '#' + pin.aiPos + ' of ' + pin.aiCount : 'Included';
  return <div className="sh-explorer" id="sample-report">
    <div className="sh-map-side">
      <div className="sh-switch" role="group" aria-label="Map layer">
        {(['Rank tracker','Phone results'] as const).map(item => <button key={item} type="button" aria-pressed={layer === item} onClick={() => setLayer(item)}>{item}</button>)}
      </div>
      <div className="sh-grid" role="group" aria-label="Select a Lakeland search location">
        {sample.pins.map(p => {
          const data = badge(p,layer);
          return <button key={p.id} type="button" aria-label={p.id + ', ' + data.title} title={p.id + ' · ' + data.title} aria-pressed={pin.id === p.id} onClick={() => {
            setPin(p);
            gaEvent('home_point_select', { point: p.id, layer });
          }}><span data-tone={data.color}>{data.label}</span></button>;
        })}
      </div>
      <div className="sh-legend">
        <span><i data-tone="top"/>1–3</span><span><i data-tone="mid"/>4–10</span>
        {layer === 'Rank tracker' ? <span><i data-tone="low"/>11+</span> : <>
          <span><i data-tone="own"/>S · Stuart’s</span><span><i data-tone="other"/>S · Rival</span><span>— No list</span>
        </>}
      </div>
    </div>
    <div className="sh-receipt">
      <div className="sh-location"><MapPin size={16}/>Lakeland, FL · {pin.zip} · {pin.id}</div>
      <div aria-live="polite" aria-atomic="true">
        <h3>{description(pin)}</h3>
        <dl>
          <div><dt>Tracker rank</dt><dd>#{tracker}</dd></div>
          <div><dt>Local result on phone</dt><dd>{local}</dd></div>
          <div><dt>Ads above Stuart’s</dt><dd>{pin.adsAbove ?? '—'}</dd></div>
          <div><dt>Stuart’s in AI Overview</dt><dd>{ai}</dd></div>
        </dl>
      </div>
      <div className="sh-actions">
        <SearchReplay className="sh-button sh-secondary" pin={pin} origin="report"><CirclePlay size={19}/>Replay this search</SearchReplay>
        <a className="sh-inline" href={shareReportUrl(sample)}>Full report</a>
      </div>
      <p className="sh-meta">{sample.date} · Android Chrome · Residential network</p>
    </div>
  </div>;
}

const steps = [
  { title: 'Check the first screen', text: 'Pick a business, keyword and service area. Open any pin to see which local ads, sponsored listings and call buttons appeared before the organic results.', image: '/home/report-point-inspector.jpg', alt: 'Point inspector with a phone replay, search ads and local rankings', link: 'Open a 5G report', href: REPORT_URL },
  { title: 'See who Google recommends', text: 'Check whether AI Overviews name the business or cite its site. Follow the conversation in the Google app to see who stays on the list when a buyer asks who can come out tonight.', image: '/home/report-ai-overview-coverage.jpg', alt: 'AI Overview coverage by business and cited website', link: 'Explore AI follow-ups', href: '/demo/ai-conversation?points=9' },
  { title: 'Compare visibility with call activity', text: 'Compare scans with Google Business Profile call taps using the listing add-on. If taps drop while Search Console impressions hold steady, replay those locations. If taps hold steady, check missed calls and GA4 leads.', image: '/media/demo/google-profiles-search-insights.jpg', alt: 'Search insights showing Business Profile activity, Search Console and Analytics', link: 'See connected reports', href: HREF.mcp },
];

export function Walkthrough() {
  const [active, setActive] = useState(0);
  const step = steps[active];
  return <div className="sh-steps">
    <div className="sh-chapters">
      {steps.map((s,i) => <div className="sh-chapter" key={s.title}>
        <h3><button type="button" onClick={() => setActive(i)} aria-expanded={i === active} aria-disabled={i === active} aria-controls={'sh-step-' + i}>{s.title}<Plus size={21}/></button></h3>
        <div className="sh-panel" id={'sh-step-' + i} hidden={i !== active}><p>{s.text}</p><a className="sh-inline" href={s.href}>{s.link}</a></div>
      </div>)}
    </div>
    <a className="sh-screenshot" href={step.image} target="_blank" rel="noopener noreferrer" aria-label={'Enlarge ' + step.alt}>
      <img loading="lazy" key={step.image} src={step.image} alt={step.alt} />
    </a>
  </div>;
}
