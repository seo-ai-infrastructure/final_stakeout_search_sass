'use client';
import { useState, useMemo, useRef, useCallback } from 'react';
import {
  ArrowRight,
  Building2,
  Car,
  Check,
  ChevronDown,
  Chrome,
  Clock3,
  Coins,
  Grid3X3,
  Info,
  Layers,
  LockKeyhole,
  MapPin,
  MonitorSmartphone,
  Pentagon as PolygonIcon,
  RotateCcw,
  Route,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { OFFERED_GRID_SIZES } from '@stakeout/core/gridSizes';
import MapView, { colors } from './MapView';
import { build, cap, launchable, presets, recommend, scales, type Mode, type Site, type Snapshot } from './plan';
import s from './builder.module.css';

const modes = [
  ['drive', 'Drive time', Car],
  ['density', 'Density', Layers],
  ['boundaries', 'Boundaries', PolygonIcon],
  ['corridor', 'Corridor', Route],
  ['competitors', 'Competitors', Users],
] as const;
const num = (n: number) => n.toLocaleString('en-US');
const timingNames = { now: 'Scan now', queue: 'Next available', later: 'Schedule once' };
function words(raw: string) {
  const list = [
    ...new Set(
      raw
        .split(/[,\n]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  return list.filter((t, i) => list.findIndex((v) => v.toLowerCase() === t.toLowerCase()) === i);
}
type Result = { scanId: string; creditsCharged: number };
export default function Builder({
  sites,
  siteId,
  snapshot,
  balance,
  price,
}: {
  sites: Site[];
  siteId: string;
  snapshot: Snapshot;
  balance: number;
  price: number;
}) {
  const first = sites.find((b) => b.id === siteId) || sites[0];
  const [site, setSite] = useState(first);
  const snap = site.id === siteId ? snapshot : null;
  const [terms, type] = useState(first.keywords[0] || '');
  const keys = words(terms);
  const [mode, changeMode] = useState<Mode>(snap ? 'drive' : 'grid');
  const [band, zone] = useState(2),
    [size, grid] = useState(5),
    [manual, setManual] = useState<number | null>(null);
  const [skip, exclude] = useState<string[]>([]),
    [ring, compare] = useState(false),
    [ghosts, show] = useState(false);
  const [timing, speed] = useState<keyof typeof timingNames>('now'),
    [date, pick] = useState(''),
    [time, hour] = useState('09:00');
  const [tz, timezone] = useState('');
  const [busy, wait] = useState(false),
    [error, problem] = useState(''),
    [results, record] = useState<Result[]>([]);
  const dialog = useRef<HTMLDialogElement>(null),
    lock = useRef(false),
    token = useRef('');
  const drive = mode === 'drive',
    square = mode === 'grid',
    demo = !launchable(mode);
  const cost = price * Math.max(1, keys.length);
  const plans = useMemo(
    () => scales.map((miles) => build(site, snap, { mode, band, size, miles })),
    [site, snap, mode, band, size],
  );
  const recommended = square
    ? 1
    : recommend(
        plans.map((p) => p.pins.length),
        balance,
        cost,
      );
  const index = manual ?? recommended,
    miles = scales[index],
    layout = plans[index];
  const previews = useMemo(
    () =>
      !snap
        ? []
        : presets.map((_, i) => {
            const counts = scales.map(
              (mi) => build(site, snap, { mode: 'drive', band: i, size: 5, miles: mi }).pins.length,
            );
            const best = recommend(counts, balance, cost);
            return scales[best] + ' mi · ' + counts[best] + ' pins';
          }),
    [site, snap, balance, cost],
  );
  const on = layout.pins.filter((p) => !skip.includes(p.key));
  const active = on.length,
    ignored = layout.water.length + layout.outside.length + skip.length;
  const quote = active * price,
    total = keys.length * quote;
  const finished = results.length === keys.length && keys.length > 0;
  const warn = demo
    ? 'Illustrative coverage only. Choose a drive time or standard grid to launch.'
    : active > cap
      ? 'Over ' + cap + ' pins. Widen spacing or exclude points.'
      : active < 3
        ? 'Keep at least three pins.'
        : !keys.length
          ? 'Enter a keyword to review.'
          : keys.some((k) => k.length > 200) || keys.length > 10
            ? 'Use up to 10 keywords, each 200 characters or less.'
            : total > balance
              ? 'Short by ' + num(total - balance) + ' sessions. Reduce pins or keywords.'
              : timing === 'later' && (!time || !date)
                ? 'Choose a date and time.'
                : '';
  const toggle = useCallback(
    (key: string) => exclude((old) => (old.includes(key) ? old.filter((x) => x !== key) : [...old, key])),
    [],
  );
  function choose(m: Mode) {
    changeMode(m);
    exclude([]);
    show(false);
    setManual(null);
  }
  function review() {
    if (warn || lock.current) return;
    timezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    token.current = crypto.randomUUID();
    problem('');
    record([]);
    dialog.current?.showModal();
  }
  async function submit() {
    if (warn || lock.current || finished) return;
    lock.current = true;
    wait(true);
    problem('');
    try {
      const done = results.slice();
      for (let i = done.length; i < keys.length; i++) {
        const response = await fetch('/admin/new-map-scan/launch', {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': token.current + '-' + i },
          body: JSON.stringify({
            id: site.id,
            name: site.name,
            domain: site.domain || '',
            kgmid: site.kgmid || '',
            center: layout.center.join(','),
            options: { mode, band, size, miles },
            skip,
            keyword: keys[i],
            timing,
            date,
            time,
            tz,
            quote,
          }),
        });
        const data = await response.json();
        if (!response.ok || !data.scanId) {
          problem(data.error || 'Unable to confirm scan. Check your scan history before retrying.');
          return;
        }
        done.push(data);
        record([...done]);
      }
    } catch {
      problem('Could not confirm the last request. Retry here with the same launch key or check scan history.');
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <main className={s.root}>
      <header className={s.header}>
        <div>
          <a href="/scans">
            <img src="/brand/stakeout-header-3d.svg" alt="Stakeout Search" width={132} height={36} />
          </a>
          <span className={s.private}>
            <LockKeyhole />
            Private admin
          </span>
          <span className={s.balance}>
            <Coins />
            {num(balance)} <i>sessions</i>
          </span>
        </div>
      </header>
      <div className={s.shell}>
        <div className={s.heading}>
          <h1>New map scan</h1>
          <span>
            <Chrome />
            Chrome Search
          </span>
          <a href="/new-scan">
            Classic builder <ArrowRight />
          </a>
        </div>
        <div className={s.work}>
          <aside className={s.card}>
            <section>
              <h2>
                Business <small>Saved locations</small>
              </h2>
              <label className={s.select}>
                <Building2 />
                <span>
                  <b>{site.name}</b>
                  <small>{layout.label || layout.center.join(', ')}</small>
                </span>
                <ChevronDown />
                <select
                  aria-label="Business"
                  value={site.id}
                  onChange={(e) => {
                    const b = sites.find((t) => t.id === e.target.value)!;
                    setSite(b);
                    type(b.keywords[0] || '');
                    choose(b.id === siteId ? 'drive' : 'grid');
                    compare(false);
                  }}
                >
                  {sites.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} · {b.centerLabel}
                    </option>
                  ))}
                </select>
              </label>
              <div className={s.space} />
              <h2>
                <label htmlFor="pilot-keys">Keywords</label> <small>{keys.length} of 10</small>
              </h2>
              <textarea
                id="pilot-keys"
                aria-label="Keywords"
                value={terms}
                rows={2}
                placeholder="One per line or comma-separated"
                onChange={(e) => {
                  type(e.target.value);
                  exclude([]);
                }}
              />
              <div className={s.tags}>
                {site.keywords
                  .filter((k) => !keys.includes(k))
                  .slice(0, 3)
                  .map((k, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        type([...keys, k].join('\n'));
                        exclude([]);
                      }}
                    >
                      + {k}
                    </button>
                  ))}
              </div>
            </section>
            <section>
              <h2>Scan objective</h2>
              <details className={s.audit}>
                <summary>
                  <ScanLine />
                  <span>
                    <b>First-screen audit</b>
                    <small>Can customers call before they scroll?</small>
                  </span>
                  <ChevronDown />
                </summary>
                <p>
                  Review each mobile Chrome recording for ads, AI answers, Local Pack placement and the first
                  visible call button.
                </p>
              </details>
            </section>
            <section>
              <h2>
                Coverage{' '}
                <span className={s.switcher}>
                  <button aria-pressed={square} onClick={() => choose('grid')}>
                    Standard
                  </button>
                  <button aria-pressed={!square} disabled={!snap} onClick={() => choose('drive')}>
                    Advanced
                  </button>
                </span>
              </h2>
              {!snap && <p>Drive-time coverage is available for the pilot location only.</p>}
              <div className={s.line}>
                Grid spacing {drive && '· ' + (band + 1) * 5 + ' min'}
                {!square && (
                  <button
                    className={s.auto}
                    aria-pressed={manual === null}
                    onClick={() => {
                      setManual(null);
                      exclude([]);
                    }}
                  >
                    <Sparkles />
                    Auto · {scales[recommended]} mi
                  </button>
                )}
              </div>
              <div className={s.steps}>
                {plans.map((p, i) => (
                  <button
                    key={i}
                    aria-pressed={index === i}
                    onClick={() => {
                      setManual(i);
                      exclude([]);
                    }}
                  >
                    <b>{scales[i]} mi</b>
                    <small>{p.pins.length} pins</small>
                  </button>
                ))}
              </div>
              {!square && (
                <details className={s.why}>
                  <summary>
                    <Info /> How Auto chooses spacing
                  </summary>
                  <p>
                    Auto picks the tightest spacing with 3–{cap} land pins that fits your balance across all
                    keywords. Manual choices stay until you select Auto or change coverage. Changing the grid or
                    keywords resets excluded pins.
                  </p>
                </details>
              )}
              <button className={s.compare} role="switch" aria-checked={ring} onClick={() => compare(!ring)}>
                <i />
                Compare equal distances <small>3 mi</small>
                <span />
              </button>
              <div className={s.stat}>
                <span>
                  <b>{active}</b> active · {ignored} skipped
                </span>
                {!!skip.length ? (
                  <button onClick={() => exclude([])}>
                    <RotateCcw />
                    Restore {skip.length}
                  </button>
                ) : (
                  <em>{num(ignored * keys.length * price)} saved</em>
                )}
              </div>
            </section>
          </aside>
          <article className={s.card + ' ' + s.mapcard}>
            {square ? (
              <div className={s.sizes}>
                {OFFERED_GRID_SIZES.map((n) => (
                  <button
                    key={n}
                    aria-pressed={n === size}
                    onClick={() => {
                      grid(n);
                      exclude([]);
                    }}
                  >
                    <Grid3X3 />
                    {n} × {n}
                  </button>
                ))}
              </div>
            ) : (
              <div className={s.tabs}>
                {modes.map(([m, title, Icon]) => (
                  <button key={m} aria-pressed={m === mode} onClick={() => choose(m)}>
                    <Icon />
                    {title}
                  </button>
                ))}
              </div>
            )}
            {drive && (
              <div className={s.presets}>
                {presets.map((p, i) => (
                  <button
                    key={p}
                    aria-pressed={band === i}
                    style={{ '--tone': colors[i] } as React.CSSProperties}
                    onClick={() => {
                      zone(i);
                      choose('drive');
                    }}
                  >
                    <strong>
                      {5 * (i + 1)}
                      <small>MIN</small>
                    </strong>
                    <span>
                      <b>{p}</b>
                      <small>{previews[i]}</small>
                    </span>
                    {band === i && <Check />}
                  </button>
                ))}
              </div>
            )}
            {demo && (
              <div className={s.notice}>
                <Info />
                Preview only · Illustrative shape, no live geographic data
              </div>
            )}
            <MapView layout={layout} skip={skip} toggle={toggle} ring={ring} ghosts={ghosts} drive={drive} />
            <div className={s.meta}>
              {drive
                ? 'Geoapify snapshot · No live traffic · Census water excluded'
                : square
                  ? 'Standard grid · Check for water manually'
                  : 'Illustrative mask'}
              {!square && (
                <button aria-pressed={ghosts} onClick={() => show(!ghosts)}>
                  {ghosts ? 'Hide' : 'Show'} skipped ({layout.outside.length} outside
                  {drive ? ' · ' + layout.water.length + ' water' : ''})
                </button>
              )}
            </div>
            <div className={s.legend}>
              <span>
                <i style={{ background: '#f33244' }} />
                Origin
              </span>
              {drive ? (
                colors.slice(0, band + 1).map((c, i) => (
                  <span key={i}>
                    <i style={{ background: c }} />
                    {5 * i}–{5 * i + 5} min · {on.filter((p) => p.band === i && !p.center).length}
                  </span>
                ))
              ) : (
                <span>
                  <i style={{ background: colors[1] }} />
                  Scan point
                </span>
              )}
              <small>Tap pins to exclude</small>
            </div>
            <div className={s.capture}>
              <b>
                <MonitorSmartphone />
                Mobile Chrome
              </b>
              <span>Local Pack</span>
              <span>AI Overviews</span>
              <span>Ads & LSAs</span>
              <span>Call visibility</span>
              <span>Recording</span>
            </div>
          </article>
        </div>
        <footer className={s.foot}>
          <div className={s.run}>
            <Clock3 />
            <select
              aria-label="When to run"
              value={timing}
              onChange={(e) => speed(e.target.value as typeof timing)}
            >
              {Object.entries(timingNames).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
            {timing === 'later' ? (
              <>
                <input type="date" aria-label="Run date" value={date} onChange={(e) => pick(e.target.value)} />
                <input type="time" aria-label="Run time" value={time} onChange={(e) => hour(e.target.value)} />
                <small>Local time · 2 hours to 60 days ahead</small>
              </>
            ) : (
              <small>One time</small>
            )}
          </div>
          <div className={warn ? s.warning : s.ok}>
            {!warn && <ShieldCheck />}
            {warn || num(balance - total) + ' left after this scan'}
          </div>
          <div className={s.bill}>
            <strong>{num(total)} phone sessions</strong>
            <small>
              {active} pins × {keys.length} keyword{keys.length === 1 ? '' : 's'}
              {price !== 1 ? ' × ' + price : ''}
            </small>
          </div>
          <button className={s.cta} disabled={!!warn} onClick={review}>
            Review scan <ArrowRight />
          </button>
        </footer>
      </div>
      <dialog
        className={s.dialog}
        ref={dialog}
        onCancel={(e) => {
          if (busy || results.length) e.preventDefault();
        }}
      >
        <h2>
          {finished ? 'Scan submitted' : 'Review Chrome scan'}
          {!busy && !results.length && (
            <button aria-label="Close" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          )}
        </h2>
        <h3>{site.name}</h3>
        <p>
          <MapPin /> {layout.label} · {layout.center.join(', ')}
        </p>
        {drive && (
          <p>
            Using the street address from the saved drive-time snapshot. The business profile will stay unchanged.
          </p>
        )}
        <div className={s.summary}>
          <b>
            {square ? size + ' × ' + size + ' grid' : 5 * (band + 1) + ' min drive'} · {miles} mi spacing
          </b>
          <p>
            {active} pins per keyword · {timingNames[timing]} {timing === 'later' && date + ' ' + time + ' ' + tz}
          </p>
          {keys.map((key, i) => (
            <div key={key}>
              {key}
              {results[i] ? (
                <a href={'/scans/' + encodeURIComponent(results[i].scanId)}>Open report ↗</a>
              ) : (
                <span>{quote}</span>
              )}
            </div>
          ))}
        </div>
        {error && (
          <p className={s.warning} role="alert">
            {error}
          </p>
        )}
        {finished ? (
          <>
            <p>
              {num(results.reduce((n, r) => n + r.creditsCharged, 0))} sessions charged. Follow progress in your
              scan history.
            </p>
            <a className={s.cta} href={'/scans/' + encodeURIComponent(results[0].scanId)}>
              View first scan <ArrowRight />
            </a>
          </>
        ) : (
          <>
            <p>Launching uses real phones and charges your account. Each keyword creates a separate scan.</p>
            <button className={s.cta} disabled={busy} onClick={submit}>
              {busy
                ? 'Submitting ' + (results.length + 1) + ' of ' + keys.length + '…'
                : (error ? 'Retry remaining' : 'Confirm launch') +
                  ' · ' +
                  num(quote * (keys.length - results.length)) +
                  ' sessions'}
            </button>
          </>
        )}
        {(!!results.length || !!error) && !busy && (
          <a className={s.history} href="/scans">
            Go to scan history
          </a>
        )}
      </dialog>
    </main>
  );
}
