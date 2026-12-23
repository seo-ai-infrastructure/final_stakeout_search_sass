'use client';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Plus,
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
import {
  build,
  cap,
  minutes,
  type Selection,
  type Layout,
  presets,
  recommend,
  scales,
  type Mode,
  type Site,
  type Snapshot,
} from './plan';
import s from './builder.module.css';
import { NewBusiness, businessRequest } from './NewBusiness';
import { GoogleIdPrompt } from './GoogleIdPrompt';
import { pendingSetup } from './routing';
import { firstScanMessage } from './businessRules';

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
type Props = {
  sites: Site[];
  siteId: string;
  origin: Pick<Snapshot, 'lat' | 'lng' | 'label'> | null;
  loopPath?: string;
  workspaceKey: string;
  balance: number;
  price: number;
};
function Heading({ balance, loopPath }: Pick<Props, 'balance' | 'loopPath'>) {
  return (
    <div className={s.heading}>
      <h1>New map scan</h1>
      <span>
        <Chrome /> Chrome Search
      </span>
      <div className={s.builderTools}>
        {loopPath && <a href={loopPath}><img src="/conversation-sparkle.svg" width={19} height={19} alt="" />AI Conversation Loop</a>}
        <a href="/new-scan?builder=classic">
          Classic builder <ArrowRight />
        </a>
        <b>
          <Coins />
          {num(balance)} sessions
        </b>
      </div>
    </div>
  );
}
export default function Builder(props: Props) {
  useEffect(() => {
    try {
      if (pendingSetup(window.sessionStorage.getItem('stakeout.scanPrefill'), Date.now()))
        window.location.replace('/new-scan?builder=classic');
    } catch {
      /* Storage can be disabled. */
    }
  }, []);
  const [sites, setSites] = useState(props.sites);
  const [selected, pickSite] = useState(props.siteId);
  const [adding, add] = useState(false);
  const site = sites.find((b) => b.id === selected) ?? sites[0];
  return (
    <>
      {site ? (
        <LocationBuilder
          key={site.id}
          {...props}
          sites={sites}
          site={site}
          onSelect={pickSite}
          onAdd={() => add(true)}
          onIdentified={(b) => setSites((list) => list.map((x) => (x.id === b.id ? { ...x, kgmid: b.kgmid } : x)))}
        />
      ) : (
        <div className={s.root}>
          <div className={s.shell}>
            <Heading balance={props.balance} loopPath={props.loopPath} />
            <section className={s.emptySetup}>
              <div className={s.newIcon}>
                <Building2 />
              </div>
              <h2>Add your first business</h2>
              <p>
                Save the location and keywords to this workspace. You’ll review the map and session cost before
                launching.
              </p>
              <button className={s.cta} onClick={() => add(true)}>
                <Plus /> New business
              </button>
            </section>
          </div>
        </div>
      )}
      {adding && (
        <div className={s.root + ' ' + s.modalHost}>
          <NewBusiness
            workspaceKey={props.workspaceKey}
            close={() => add(false)}
            saved={(b) => {
              setSites((list) => [b, ...list]);
              pickSite(b.id);
              add(false);
            }}
          />
        </div>
      )}
    </>
  );
}
function LocationBuilder({
  sites,
  siteId,
  origin,
  balance,
  price,
  site,
  onSelect,
  onAdd,
  onIdentified,
  loopPath,
  workspaceKey,
}: Props & {
  site: Site;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onIdentified: (site: Site) => void;
}) {
  const [history, setHistory] = useState<'loading' | 'locked' | 'eligible' | 'failed'>('loading');
  const [retry, recheck] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    businessRequest(workspaceKey, { action: 'history', id: site.id }, c.signal)
      .then((data) => {
        if (!c.signal.aborted) setHistory(data.eligible ? 'eligible' : 'locked');
      })
      .catch(() => {
        if (!c.signal.aborted) setHistory('failed');
      });
    return () => c.abort();
  }, [site.id, retry, workspaceKey]);
  const eligible = history === 'eligible';
  const [terms, type] = useState(site.keywords[0] || '');
  const keys = words(terms);
  const [mode, changeMode] = useState<Mode>('drive');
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
    square = mode === 'grid';
  const [threshold, density] = useState(1500),
    [city, municipality] = useState(''),
    [width, buffer] = useState(1);
  const [rival, focusRival] = useState(''),
    [target, editTarget] = useState(''),
    [destination, setDestination] = useState(''),
    [address, locate] = useState('');
  const [version, refresh] = useState(0);
  const [result, setResult] = useState<{ id: string; revision?: string; snapshot?: Snapshot; error?: string }>();
  const intent: Selection = drive
    ? { mode, minutes: Math.max(15, minutes[band]) }
    : mode === 'density'
      ? { mode, threshold }
      : mode === 'boundaries'
        ? { mode, city }
        : mode === 'corridor'
          ? { mode, width, destination }
          : mode === 'competitors'
            ? { mode, width, rival, term: keys[0], address }
            : { mode };
  const query = JSON.stringify({ id: site.id, selection: intent });
  // (Coverage is kept by business, its Google ID included: once that is added, it is asked for again.)
  const id = query + '#' + version + '#' + (site.kgmid ?? '');
  const current = result?.id === id ? result : null;
  const snap = current?.snapshot || null;
  const force = useRef(false);
  const message =
    mode === 'corridor' && !destination
      ? 'Enter a destination to map the driving route.'
      : mode === 'competitors' && !keys[0] && !address
        ? 'Enter a keyword or competitor address.'
        : '';
  const pending = !square && !message && !current;
  useEffect(() => {
    if (square || message) return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const payload = { ...JSON.parse(query), refresh: force.current };
          force.current = false;
          const r = await fetch('/api/map-builder/coverage', {
            method: 'POST',
            headers: { 'X-Scan-Workspace': workspaceKey, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal,
          });
          const data = await r.json();
          if (!controller.signal.aborted)
            setResult(
              r.ok && data.snapshot?.mode === payload.selection.mode
                ? { id, ...data }
                : { id, error: data.error || 'Refresh the map and try again.' },
            );
        } catch {
          if (!controller.signal.aborted)
            setResult({ id, error: 'Coverage unavailable. Check your sign-in and retry.' });
        }
      },
      mode === 'competitors' ? 550 : 80,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id, query, square, message]);
  function resetPins() {
    exclude([]);
    setManual(null);
    show(false);
  }
  function update() {
    force.current = true;
    resetPins();
    refresh((n) => n + 1);
  }
  const unavailable = !square && !snap;
  const center =
    origin && site.id === siteId ? origin : { lat: site.centerLat, lng: site.centerLng, label: site.centerLabel };
  const which = drive ? band : 0;

  const cost = price * Math.max(1, keys.length);
  const plans = useMemo(
    () =>
      scales.map((miles): Layout =>
        !square && !snap
          ? {
              center: [center.lat, center.lng],
              label: center.label,
              mode,
              rings: [],
              outside: [],
              pins: [],
              water: [],
            }
          : build(site, snap, { mode, band: which, size, miles }),
      ),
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
      !snap || !drive
        ? []
        : presets.map((_, i) => {
            if (!snap.zones[i]) return 'Load area';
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
  const draft =
    (mode === 'corridor' || mode === 'competitors') &&
    target.trim() !== (mode === 'corridor' ? destination : address);
  const warn = !site.kgmid
    ? 'Add the business’s Google ID to review.'
    : draft
      ? 'Apply the address change before review.'
      : unavailable
        ? pending
          ? 'Preparing coverage…'
          : 'Choose an available area to review.'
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
    if (mode !== m) {
      editTarget('');
      locate('');
      setDestination('');
      focusRival('');
      municipality('');
    }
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
        const response = await fetch('/api/map-builder/launch', {
          method: 'POST',
          redirect: 'error',
          headers: {
            'X-Scan-Workspace': workspaceKey,
            'Content-Type': 'application/json',
            'Idempotency-Key': token.current + '-' + i,
          },
          body: JSON.stringify({
            id: site.id,
            name: site.name,
            domain: site.domain || '',
            kgmid: site.kgmid || '',
            center: layout.center.join(','),
            options: { mode, band: which, size, miles },
            selection: intent,
            revision: current?.revision,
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
    <div className={s.root}>
      <div className={s.shell}>
        <Heading balance={balance} loopPath={loopPath} />
        <div className={s.work}>
          <aside className={s.card}>
            <section>
              <h2>
                <span>
                  Business <small>· {sites.length} saved</small>
                </span>
                <button className={s.addBusiness} onClick={onAdd}>
                  <Plus /> New business
                </button>
              </h2>
              <label className={s.select}>
                <Building2 />
                <span>
                  <b>{site.name}</b>
                  <small>{layout.label || layout.center.join(', ')}</small>
                </span>
                <ChevronDown />
                <select
                  title="Saved businesses in this workspace"
                  aria-label="Business"
                  value={site.id}
                  onChange={(e) => onSelect(e.target.value)}
                >
                  {sites.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} · {b.centerLabel}
                    </option>
                  ))}
                </select>
              </label>
              {!site.kgmid && <GoogleIdPrompt workspaceKey={workspaceKey} site={site} saved={onIdentified} />}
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
                  focusRival('');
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
                  <button aria-pressed={!square} onClick={() => choose('drive')}>
                    Advanced
                  </button>
                </span>
              </h2>

              <div className={s.line}>
                Grid spacing {drive && '· ' + minutes[band] + ' min'}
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
                    Auto · {unavailable ? '—' : scales[recommended] + ' mi'}
                  </button>
                )}
              </div>
              <div className={s.steps}>
                {plans.slice(0, !square && ((drive && band >= 3) || recommended >= 3) ? 5 : 3).map((p, i) => (
                  <button
                    key={i}
                    aria-pressed={index === i}
                    onClick={() => {
                      setManual(i);
                      exclude([]);
                    }}
                  >
                    <b>{scales[i]} mi</b>
                    <small>{unavailable ? '—' : p.pins.length + ' pins'}</small>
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
                  <button
                    key={m}
                    disabled={m === 'competitors' && !eligible}
                    aria-describedby={m === 'competitors' && !eligible ? 'first-scan-note' : undefined}
                    aria-pressed={m === mode}
                    onClick={() => choose(m)}
                  >
                    {m === 'competitors' && !eligible ? <LockKeyhole /> : <Icon />}
                    {title}
                  </button>
                ))}
              </div>
            )}
            {!square && !eligible && (
              <div className={s.unlock} role="status" id="first-scan-note">
                <LockKeyhole />
                <span>
                  {history === 'loading'
                    ? 'Checking scan history…'
                    : history === 'locked'
                      ? firstScanMessage
                      : 'Could not verify scan history. Competitors is locked.'}
                </span>
                {history !== 'loading' && (
                  <button
                    onClick={() => {
                      setHistory('loading');
                      recheck((n) => n + 1);
                    }}
                  >
                    Check again
                  </button>
                )}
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
                      {minutes[i]}
                      <small>MIN</small>
                    </strong>
                    <span>
                      <b>{p}</b>
                      <small>{previews[i] || (i === band && pending ? 'Loading…' : 'Load area')}</small>
                    </span>
                    {band === i && <Check />}
                  </button>
                ))}
              </div>
            )}
            {!square && (
              <div className={s.filters}>
                {mode === 'density' && (
                  <label>
                    Population per mi²
                    <select
                      value={threshold}
                      onChange={(e) => {
                        density(+e.target.value);
                        resetPins();
                      }}
                    >
                      {[0, 500, 1500, 3000, 5000, 10000].map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? 'All block groups' : 'At least ' + num(n)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {mode === 'boundaries' && (
                  <label>
                    Area
                    <select
                      value={city || snap?.selected || ''}
                      onChange={(e) => {
                        municipality(e.target.value);
                        resetPins();
                      }}
                    >
                      <option value="">ZIP area at origin</option>
                      {(snap?.cities || result?.snapshot?.cities || []).map((c) => (
                        <option value={c.id} key={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {mode === 'competitors' && (
                  <label>
                    Observed rival
                    <select
                      value={address ? 'address' : rival || snap?.selected || ''}
                      onChange={(e) => {
                        focusRival(e.target.value);
                        locate('');
                        editTarget('');
                        resetPins();
                      }}
                    >
                      <option value="">Most observed · first keyword</option>
                      {address && (
                        <option value="address" disabled>
                          Using street address
                        </option>
                      )}
                      {snap?.rivals?.map((r) => (
                        <option key={r.name} value={r.name}>
                          {r.name} · {r.count} locations
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(mode === 'corridor' || mode === 'competitors') && (
                  <>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!target.trim()) return;
                        if (mode === 'corridor') setDestination(target.trim());
                        else locate(target.trim());
                        resetPins();
                      }}
                    >
                      <input
                        value={target}
                        onChange={(e) => editTarget(e.target.value)}
                        maxLength={200}
                        aria-label={mode === 'corridor' ? 'Driving destination' : 'Competitor address'}
                        placeholder={
                          mode === 'corridor' ? 'Destination, city and state' : 'Or enter a competitor address'
                        }
                      />
                      <button disabled={!target.trim()} type="submit">
                        {mode === 'corridor' ? 'Route' : 'Map address'}
                      </button>
                    </form>
                    <label>
                      Buffer
                      <select
                        value={width}
                        onChange={(e) => {
                          buffer(+e.target.value);
                          resetPins();
                        }}
                      >
                        {[0.5, 1, 2].map((n) => (
                          <option key={n} value={n}>
                            {n} mi
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {!message && (
                  <button onClick={update} disabled={pending} className={s.refresh}>
                    <RotateCcw />
                    {pending ? 'Loading…' : 'Refresh'}
                  </button>
                )}
              </div>
            )}
            {!square && (
              <div className={s.source} role="status">
                {message ||
                  current?.error ||
                  (pending ? 'Checking geography and excluding mapped water…' : snap?.detail)}
                {snap?.originOnly && <strong>Business origin included separately outside this area.</strong>}
              </div>
            )}
            <MapView layout={layout} skip={skip} toggle={toggle} ring={ring} ghosts={ghosts} drive={drive} />
            <div className={s.meta}>
              {square
                ? 'Standard grid · Check for water manually'
                : snap?.stamp
                  ? 'Census water excluded · ' + new Date(snap.stamp).toLocaleString()
                  : 'Waiting for coverage'}
              {!square && (
                <button aria-pressed={ghosts} onClick={() => show(!ghosts)}>
                  {ghosts ? 'Hide' : 'Show'} skipped ({layout.outside.length} outside
                  {' · ' + layout.water.length + ' water'})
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
                    {i ? minutes[i - 1] : 0}–{minutes[i]} min ·{' '}
                    {on.filter((p) => p.band === i && !p.center).length}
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
        {!square && (
          <p>
            {snap?.detail}
            {snap?.originOnly ? ' · Business origin included separately.' : ''}
          </p>
        )}
        <div className={s.summary}>
          <b>
            {square
              ? size + ' × ' + size + ' grid'
              : drive
                ? minutes[band] + ' min drive'
                : modes.find(([m]) => m === mode)?.[1]}{' '}
            · {miles} mi spacing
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
    </div>
  );
}
