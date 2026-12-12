'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, CirclePlay, Maximize2, MapPin, Menu, Play, Plus, X } from 'lucide-react';
import { DEMO, TRACKER_GRID, shareReportUrl, type RealPin } from '@/lib/demo-real-scans';
import { gaEvent } from '@/lib/ga';
import { HREF } from '../marketing/links';
import { GLOBAL_HEADER_LINKS } from '../marketing/globalHeaderCss';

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
        <a href="#sample-report" onFocus={() => setMore(false)}>Sample report</a>
        <a href="#pricing" onFocus={() => setMore(false)}>Pricing</a>
        <div className="sh-resources">
          <button ref={dropdown} type="button" onClick={() => setMore(!more)} aria-controls={more ? "sh-links" : undefined} aria-expanded={more}>Resources <ChevronDown size={15}/></button>
          {more && <div className="sh-links" id="sh-links">
            <a href={HREF.office}>Stakeout Office</a>
            <a href={HREF.mcp}>Claude &amp; ChatGPT</a>
            {resources.map(r => <a key={r.key} href={r.href}>{r.key === 'webinar' ? 'Webinars' : r.label}</a>)}
            <a href="#head-to-head">Interactive 7×7 grid</a>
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
  if (p.solo) return p.solo === DEMO.business
    ? 'Stuart’s was the only business in the local result.'
    : 'Google showed only ' + readableName(p.solo) + ' in the local result.';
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
const soloCount = (ours: boolean) => sample.pins.filter(p => p.solo && (p.solo === DEMO.business) === ours).length;
const onlyStuart = soloCount(true);
const onlyRival = soloCount(false);
const listed = sample.pins.filter(p => p.pack).length;
const noLocal = sample.pins.length - listed - onlyStuart - onlyRival;

function badge(p: RealPin, layer: Layer) {
  if (layer === 'Phone results') {
    if (p.solo) {
      const own = p.solo === DEMO.business;
      const Icon = own ? Check : X;
      return {
        label: <Icon aria-hidden="true" strokeWidth={3.25}/>,
        color: own ? 'own' : 'other',
        title: own ? '1-Box for Stuart’s Plumbing' : '1-Box for a competitor, ' + readableName(p.solo),
      };
    }
    if (!p.pack) return { label: '20+', color: 'none', title: '20+, no local list or business panel' };
  }
  const n = layer === 'Rank tracker' ? TRACKER_GRID[p.row][p.col] : p.rank;
  return { label: n ?? '20+', color: n == null || n > 10 ? 'low' : n <= 3 ? 'top' : 'mid', title: n == null ? 'Outside top 20' : 'Rank ' + n };
}

export function LakelandReport() {
  const [layer, setLayer] = useState<Layer>('Rank tracker');
  const [pin, setPin] = useState(() => sample.pins.find(p => p.id === 'R3C7')!);
  const start = useRef<{ x: number; y: number } | null>(null);
  const onPhone = layer === 'Phone results';
  const tracker = TRACKER_GRID[pin.row][pin.col];
  const local = pin.pack ? (pin.rank == null ? '20+' : '#' + pin.rank) : pin.solo === DEMO.business ? 'Stuart’s 1-Box' : pin.solo ? 'Competitor 1-Box' : '20+ · No list';
  const ai = !pin.aio ? 'No AI Overview' : !pin.aiCited ? 'Absent' : pin.aiPos ? '#' + pin.aiPos + ' of ' + pin.aiCount : 'Included';
  return <div className="sh-explorer">
    <div className="sh-map-side" data-phone={onPhone}
      onTouchStart={e => {
        const t = e.touches[0];
        start.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchCancel={() => { start.current = null; }}
      onTouchEnd={e => {
        const from = start.current;
        start.current = null;
        if (!from || e.touches.length) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - from.x;
        if (Math.abs(dx) > Math.max(44, Math.abs(t.clientY - from.y) * 1.5)) {
          setLayer(dx < 0 ? 'Phone results' : 'Rank tracker');
        }
      }}>
      <div className="sh-switch" role="group" aria-label="Map layer">
        {(['Rank tracker','Phone results'] as const).map(item => <button key={item} type="button" aria-pressed={layer === item} onClick={() => setLayer(item)}>{item}</button>)}
      </div>
      <p className="sh-map-caption" aria-live="polite" aria-atomic="true">
        {onPhone ? <><strong>{onlyRival + onlyStuart} of {sample.pins.length}</strong> searches showed a <strong>1-Box</strong>.<span>A Knowledge Panel for just one business.</span></>
          : <>The tracker reported a rank at <strong>all {sample.pins.length} pins.</strong><span>Pick a pin to compare the same search.</span></>}
      </p>
      <div className="sh-grid" role="group" aria-label="Select a Lakeland search location">
        {sample.pins.map(p => {
          const data = badge(p,layer);
          return <button key={p.id} type="button" aria-label={p.id + ', ' + data.title} title={p.id + ' · ' + data.title} aria-pressed={pin.id === p.id} onClick={() => {
            setPin(p);
            gaEvent('home_point_select', { point: p.id, layer });
          }}><span data-tone={data.color}>{data.label}</span></button>;
        })}
      </div>
      <div className="sh-map-key">
        {onPhone ? <div className="sh-only-key">
          <span><i data-tone="other"><X strokeWidth={3.25} aria-hidden="true"/></i>Competitor only <b>{onlyRival}</b></span>
          <span><i data-tone="own"><Check strokeWidth={3.25} aria-hidden="true"/></i>Stuart’s only <b>{onlyStuart}</b></span>
        </div> : <div className="sh-compare-hint">Select Phone results or swipe left.</div>}
        <div className="sh-legend">
          <span><i data-tone="top"/>1–3</span><span><i data-tone="mid"/>4–10</span>
          {onPhone ? <span><i data-tone="none">20+</i>No local list ({noLocal})</span> : <span><i data-tone="low"/>11+</span>}
        </div>
      </div>
    </div>
    <div className="sh-receipt">
      <div className="sh-location"><MapPin size={16}/>Lakeland, FL · {pin.zip} · {pin.id}</div>
      <div aria-live="polite" aria-atomic="true">
        <h3>{description(pin)}</h3>
        {pin.solo && <p className="sh-panel-note">Google showed a <strong>single-business Knowledge Panel (1-Box)</strong> in place of the usual 3-pack.</p>}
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

const pages = [
  { name: 'Visibility map', alt: 'Stuart’s Plumbing appeared in the local top three or Google’s AI Overview at 22 of 25 locations.' },
  { name: 'Search evidence', alt: 'At R2 C3 and R3 C3, Stuart’s was first in the AI cards. Its local ranks were eighth and third.' },
];

export function ExecutivePreview({ pdf }: { pdf: string }) {
  const [page, setPage] = useState(0);
  return <figure className="sh-pages">
    <div className="sh-page-select" role="group" aria-label="Preview a report page">
      {pages.map((p, i) => <button type="button" key={p.name} aria-pressed={i === page} onClick={() => {
        setPage(i);
        gaEvent('home_sample_page', { page: i + 1 });
      }}>{p.name}</button>)}
    </div>
    <a className="sh-sheet" href={pdf + '#page=' + (page + 1)} target="_blank" rel="noopener noreferrer"
      aria-label={'Open page ' + (page + 1) + ' of the sample PDF in a new tab'}>
      <img loading="lazy" decoding="async" width={1020} height={1320} src={'/home/lakeland-sample-' + (page + 1) + '.webp'} alt={pages[page].alt} />
      <span aria-hidden="true"><Maximize2 size={18} /></span>
    </a>
  </figure>;
}

// Times verified on the Dec 9 R2 C3 recording. The map above uses a separate scan.
const moments = [
  { at: 20, label: 'AI answer', time: '0:20' },
  { at: 63, label: 'Local 3-pack', time: '1:03' },
  { at: 72, label: 'Paid ads', time: '1:12' },
];

function SampleRecording({ pdf }: { pdf: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const pendingFrame = useRef<number | null>(null);

  function revealFrame(el: HTMLVideoElement) {
    // A visitor using the timeline on a small screen may have scrolled past the phone.
    const bounds = el.getBoundingClientRect();
    if (bounds.top < 84 || bounds.bottom > window.innerHeight) {
      el.scrollIntoView({ block: 'start' });
    }
  }

  function playFromStart() {
    const el = video.current;
    if (!el) return;
    revealFrame(el);
    pendingFrame.current = null;
    setStarted(true);
    if (el.readyState >= 1) el.currentTime = 0;
    void el.play().catch(() => {}); // Native controls remain available.
    gaEvent('home_sample_play', { seconds: 0 });
  }

  // The three listings are only visible briefly. Hold the chosen frame until the visitor resumes.
  function showFrame(at: number) {
    const el = video.current;
    if (!el) return;
    revealFrame(el);
    setStarted(true);
    el.pause();
    if (el.readyState >= 1) {
      el.currentTime = at;
    } else {
      pendingFrame.current = at;
      el.preload = 'auto';
      el.load();
    }
    gaEvent('home_sample_chapter', { seconds: at });
  }

  return <div className="sh-recording">
    <div className="sh-film">
      <video ref={video} src="/home/stuarts-dec9-r2c3.mp4" poster="/home/stuarts-dec9-r2c3.webp"
        width={540} height={960} preload="none" playsInline muted controls={started}
        onLoadedMetadata={e => {
          if (pendingFrame.current !== null) e.currentTarget.currentTime = pendingFrame.current;
          pendingFrame.current = null;
        }}
        onTimeUpdate={e => setElapsed(e.currentTarget.currentTime)}
        onEnded={() => setStarted(false)} onError={() => setFailed(true)}
        aria-label="Full mobile Chrome recording of emergency plumber near me in Lakeland, row 2 column 3"/>
      {failed ? <p role="alert">Video unavailable. <a href={pdf + '#page=2'} target="_blank" rel="noopener noreferrer">See the captured result in the PDF</a>.</p>
        : !started && <button type="button" className="sh-film-start" onClick={playFromStart}>
          <span><Play fill="currentColor" size={17} aria-hidden="true"/><span>Play <span className="sh-full">full </span>recording</span> <small>1:25</small></span>
        </button>}
    </div>
    <div className="sh-film-info">
      <div className="sh-film-heading">
        <div className="sh-location"><MapPin size={16} aria-hidden="true"/>Lakeland · R2 · C3</div>
        <h3>“Emergency plumber near me”</h3>
        <p>Dec 9, 2026 · Mobile Chrome</p>
      </div>
      {!failed && <div className="sh-moments" role="group" aria-label="Recording controls">
        {started && <button type="button" className="sh-restart" onClick={playFromStart}><Play size={16} aria-hidden="true"/>Play from start<span>0:00</span></button>}
        {moments.map(m => <button type="button" key={m.at} onClick={() => showFrame(m.at)} aria-label={'Pause at ' + m.time + ' for the ' + m.label}
          aria-current={started && elapsed >= m.at && elapsed < m.at + 2 ? 'time' : undefined}>
          <CirclePlay size={17} aria-hidden="true"/>{m.label}<span>{m.time}</span>
        </button>)}
      </div>}
      <a className="sh-inline" href={pdf + '#page=2'} target="_blank" rel="noopener noreferrer">See rank #8 in PDF</a>
    </div>
  </div>;
}

const steps = [
  { title: 'Replay a real search', text: 'At 0:20, Google lists Stuart’s Plumbing first in the AI Overview. At 1:03, three other plumbers fill the local pack. Play the full recording or pick a moment to pause there.' },
  { title: 'See who Google recommends', text: 'Check whether AI Overviews name the business or cite its site. Follow the conversation in the Google app to see who stays on the list when a buyer asks who can come out tonight.', image: '/home/report-ai-overview-coverage.jpg', alt: 'AI Overview coverage by business and cited website', link: 'Explore AI follow-ups', href: '/demo/ai-conversation?points=9' },
  { title: 'Compare visibility with call activity', text: 'Compare scans with Google Business Profile call taps using the listing add-on. If taps drop while Search Console impressions hold steady, replay those locations. If taps hold steady, check missed calls and GA4 leads.', image: '/media/demo/google-profiles-search-insights.jpg', alt: 'Search insights showing Business Profile activity, Search Console and Analytics', link: 'See connected reports', href: HREF.mcp },
];

export function Walkthrough({ pdf }: { pdf: string }) {
  const [active, setActive] = useState(0);
  const step = steps[active];
  return <div className="sh-steps">
    <div className="sh-chapters">
      {steps.map((s,i) => <div className="sh-chapter" key={s.title}>
        <h3><button type="button" onClick={() => setActive(i)} aria-expanded={i === active} aria-disabled={i === active} aria-controls={'sh-step-' + i}>{s.title}<Plus size={21}/></button></h3>
        <div className="sh-panel" id={'sh-step-' + i} hidden={i !== active}><p>{s.text}</p>{s.href && <a className="sh-inline" href={s.href}>{s.link}</a>}</div>
      </div>)}
    </div>
    {!step.image ? <SampleRecording pdf={pdf} /> : <a className="sh-screenshot" href={step.image} target="_blank" rel="noopener noreferrer" aria-label={'Enlarge ' + step.alt}>
      <img loading="lazy" key={step.image} src={step.image} alt={step.alt} />
    </a>}
  </div>;
}
