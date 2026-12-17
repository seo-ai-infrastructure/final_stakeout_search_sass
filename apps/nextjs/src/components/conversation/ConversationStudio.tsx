'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Blocks,
  Building2,
  ChevronDown,
  CirclePlay,
  Chrome,
  Map,
  MapPin,
  MessagesSquare,
  Plus,
  ScanLine,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { NewBusiness, businessRequest } from '@/app/admin/new-map-scan/NewBusiness';
import mapStyle from '@/app/admin/new-map-scan/builder.module.css';
import MapView, { colors } from '@/app/admin/new-map-scan/MapView';
import { minutes, type Selection, type Site, type Snapshot } from '@/app/admin/new-map-scan/plan';
import LabConversationHistory from '../LabConversationHistory';
import { labConversationReportHref, useLabConversationLaunch } from '../useLabConversationLaunch';
import { loopLayout, modes, patterns, reviewed } from './layout';
import s from './studio.module.css';

type Props = {
  sites: Site[];
  balance: number;
  workspaceKey: string;
  siteId: string;
  origin: { lat: number; lng: number; label: string } | null;
};
type Coverage = { snapshot: Snapshot; revision: string; key: string };
const stages = ['Discovery', 'Refinement', 'Comparison', 'Decision'];
const templates = [
  [
    'Local choice',
    'Which of these are open today?',
    'Who has the best recent reviews?',
    'Who would you call first and why?',
  ],
  [
    'Urgent service',
    'Who can help today?',
    'Which of them has the fastest response time?',
    'Who should I contact first?',
  ],
  [
    'Compare prices',
    'Who offers free estimates?',
    'Which ones are upfront about pricing?',
    'Who offers the best value and why?',
  ],
  [
    'Check reputation',
    'Who has the most experience?',
    'Which ones have recent five-star reviews?',
    'Which would you recommend and why?',
  ],
];
function Diagram({ id }: { id: string }) {
  const pts = patterns[id].points,
    step = 14 / Math.max(1, ...pts.flat().map(Math.abs));
  return (
    <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden>
      {pts.map(([x, y], i) => (
        <circle
          key={i}
          cx={20 + x * step}
          cy={20 + y * step}
          r={!x && !y ? 4.4 : step < 14 ? 2.65 : 3.3}
          fill={!x && !y ? '#ff6579' : 'currentColor'}
        />
      ))}
    </svg>
  );
}
function Modal({
  title,
  close,
  children,
  locked = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  locked?: boolean;
}) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = d.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={d}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) close();
      }}
      className={s.dialog}
    >
      <div className={s.row}>
        <h2>{title}</h2>
        <button disabled={locked} onClick={close} aria-label="Close">
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Segment({ items, value, pick }: { items: string[]; value: string; pick: (v: string) => void }) {
  return (
    <div className={s.segment}>
      {items.map((x) => (
        <button key={x} aria-pressed={x === value} onClick={() => pick(x)}>
          {x}
        </button>
      ))}
    </div>
  );
}
export default function ConversationStudio(props: Props) {
  const [sites, setSites] = useState(props.sites),
    [id, choose] = useState(props.sites[0]?.id),
    [adding, add] = useState(false);
  const site = sites.find((x) => x.id === id);
  const [books, save] = useState<{ title: string; questions: string[] }[]>([]);
  return (
    <>
      <div className={s.root}>
        <div className={s.wrap}>
          {site ? (
            <Builder
              key={site.id}
              {...props}
              site={site}
              sites={sites}
              choose={choose}
              add={() => add(true)}
              books={books}
              save={(title, questions) => save([...books, { title, questions }])}
            />
          ) : (
            <section className={s.empty}>
              <img src="/conversation-sparkle.svg" alt="" width="54" />
              <h1>AI Conversation Loop</h1>
              <p>Add a business to this workspace to start a four-turn scan.</p>
              <button className={s.primary} onClick={() => add(true)}>
                <Plus />
                New business
              </button>
            </section>
          )}
        </div>
      </div>
      {adding && (
        <div className={mapStyle.root + ' ' + mapStyle.modalHost}>
          <NewBusiness
            workspaceKey={props.workspaceKey}
            close={() => add(false)}
            saved={(b) => {
              setSites((prev) => [b, ...prev.filter((x) => x.id !== b.id)]);
              choose(b.id);
              add(false);
            }}
          />
        </div>
      )}
    </>
  );
}
function Builder({
  site,
  sites,
  choose,
  add,
  workspaceKey,
  balance,
  books,
  save,
}: Props & {
  site: Site;
  choose: (id: string) => void;
  add: () => void;
  books: { title: string; questions: string[] }[];
  save: (title: string, p: string[]) => void;
}) {
  const [questions, setQuestions] = useState([site.keywords[0] || '', ...templates[0].slice(1)]);
  const [panel, show] = useState(''),
    [pattern, shape] = useState('spokes'),
    [miles, space] = useState(4),
    [duration, time] = useState(15);
  const [mode, setMode] = useState<Selection['mode']>('grid'),
    [threshold, density] = useState(1500),
    [city, area] = useState(''),
    [width, buffer] = useState(1);
  const [term, keyword] = useState(site.keywords[0] || ''),
    [destination, route] = useState(''),
    [rival, competitor] = useState(''),
    [address, locate] = useState('');
  const [eligible, eligibility] = useState<boolean | null>(null),
    [lookupError, lookup] = useState(false);
  const [cache, store] = useState<Coverage | null>(null),
    [pending, loading] = useState(false),
    [error, fail] = useState('');
  const [ring, compare] = useState(false),
    [ghosts, ghost] = useState(false),
    [skip, exclude] = useState<string[]>([]);
  const [sending, busy] = useState(false),
    [problem, report] = useState(''),
    [title, name] = useState('');
  const [turn, play] = useState(-1),
    [pair, split] = useState(false),
    [playing, auto] = useState(false);
  const replay = turn >= 0;
  const lock = useRef(false),
    request = useRef<{ key: string; body: string } | null>(null);
  const advanced = mode !== 'grid';
  const selection = useMemo<Selection | null>(
    () =>
      mode === 'grid'
        ? null
        : mode === 'drive'
          ? { mode, minutes: duration > 15 ? 20 : 15 }
          : mode === 'density'
            ? { mode, threshold }
            : mode === 'boundaries'
              ? { mode, city }
              : mode === 'corridor'
                ? { mode, destination, width }
                : { mode, width, ...(address ? { address } : { term, rival }) },
    [mode, duration, threshold, city, destination, width, address, term, rival],
  );
  const choice = { pattern, miles, duration, selection };
  const signature = JSON.stringify(selection);
  const current = cache?.key === signature ? cache : null;
  const snap = current?.snapshot ?? null;
  const layout = useMemo(
    () => (advanced && !snap ? null : loopLayout(site, { pattern, miles, duration, selection }, snap)),
    [advanced, snap, site, pattern, miles, duration, selection],
  );
  const active = layout?.pins.filter((p) => !skip.includes(p.key)) || [],
    n = active.length;
  const status = useLabConversationLaunch(true, n, workspaceKey);
  const credits = status.balance ?? balance;
  const skipCount = layout ? layout.outside.length + layout.water.length : 0;
  const reset = () => {
    exclude([]);
    ghost(false);
    fail('');
    report('');
  };
  const toggle = useCallback(
    (key: string) =>
      exclude((old) =>
        old.includes(key)
          ? old.filter((k) => k !== key)
          : old.length + 1 < (layout?.pins.length ?? 0)
            ? [...old, key]
            : old,
      ),
    [layout],
  );
  useEffect(() => {
    const c = new AbortController();
    businessRequest(workspaceKey, { action: 'history', id: site.id }, c.signal)
      .then((r) => eligibility(!!r.eligible))
      .catch(() => {
        if (!c.signal.aborted) lookup(true);
      });
    return () => c.abort();
  }, [workspaceKey, site.id]);
  const [revision, refresh] = useState(0);
  const manual = mode === 'corridor' || mode === 'competitors';
  const [submitted, submit] = useState('');
  const canLoad = advanced && (!manual || submitted === signature);
  useEffect(() => {
    if (!canLoad) {
      loading(false);
      return;
    }
    const c = new AbortController();
    loading(true);
    fail('');
    store(null);
    fetch('/api/map-builder/coverage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Scan-Workspace': workspaceKey },
      body: JSON.stringify({ id: site.id, selection: JSON.parse(signature) }),
      signal: c.signal,
      redirect: 'error',
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw Error(data.error || 'Coverage unavailable.');
        if (!c.signal.aborted) store({ ...data, key: signature });
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message || 'Could not load this area.');
      })
      .finally(() => {
        if (!c.signal.aborted) loading(false);
      });
    return () => c.abort();
  }, [signature, canLoad, revision, workspaceKey, site.id]);
  useEffect(() => {
    if (!playing) return;
    if (turn >= 3) {
      auto(false);
      return;
    }
    const timer = setTimeout(() => play((t) => t + 1), 2300);
    return () => clearTimeout(timer);
  }, [playing, turn]);
  function changeMode(v: Selection['mode']) {
    if (mode === v) return;
    reset();
    submit('');
    setMode(v);
  }
  function preset(id: string) {
    if (pattern !== id) {
      reset();
      shape(id);
    }
    show('');
  }
  const prompts = questions.map((q) => q.trim());
  const invalid =
    prompts.some((q) => !q || q.length > 200) ||
    new Set(prompts.map((q) => q.normalize('NFC').replace(/\s+/gu, ' ').toLowerCase())).size !== 4;
  const warning = !n
    ? 'Choose coverage to see your session total.'
    : invalid
      ? 'Enter four different questions.'
      : status.listError ||
        (status.activeScan
          ? 'A conversation scan is already running.'
          : credits < n
            ? 'You need ' + (n - credits) + ' more phone sessions.'
            : status.loading
              ? 'Checking phone availability…'
              : !status.ready
                ? 'Phones are temporarily unavailable for this layout. Availability refreshes automatically.'
                : '');
  async function launch() {
    if (lock.current || warning || !layout || pending) return;
    lock.current = true;
    busy(true);
    report('');
    try {
      const body = JSON.stringify({
        siteId: site.id,
        business: site.name,
        choice,
        skip,
        coordinates: reviewed(layout, skip),
        sessions: n,
        prompts,
        revision: current?.revision,
      });
      if (request.current?.body !== body) request.current = { body, key: crypto.randomUUID() };
      const res = await fetch('/api/map-builder/conversation', {
        method: 'POST',
        body,
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-Scan-Workspace': workspaceKey,
          'Idempotency-Key': request.current.key,
        },
      });
      const result = await res.json();
      if (!res.ok || !result.scanId) throw Error(result.error || 'Check scan history before retrying.');
      window.location.assign(labConversationReportHref(result.scanId));
    } catch (e) {
      report(e instanceof Error ? e.message : 'Check scan history before retrying.');
      busy(false);
      lock.current = false;
      status.refresh();
    }
  }
  const summary = (count: number) => count + ' phone session' + (count === 1 ? '' : 's');
  const featured = ['spokes', 'grid', 'diamond', 'square'];
  const more = () => show('layouts');
  const samples = [
    '0M1R',
    '032R',
    '00M2',
    '21RR',
    'M2RR',
    '0030',
    '00RR',
    '3M1R',
    '02M0',
    'M001',
    '1R20',
    '22R2',
    '0M1R',
    '00MM',
    '3M2R',
    'M02R',
  ];
  const results =
    layout?.pins.map((p, i) => ({ key: p.key, turns: samples[i] })).filter((p) => !skip.includes(p.key)) ??
    [];
  const visible = (t: number) => results.filter((p) => p.turns[t] !== '0').length;
  const recommended = results.filter((p) => p.turns[turn] === 'R').length;
  const [selected, selectPoint] = useState('');
  const point = results.find((x) => x.key === selected);
  const close = () => show('');
  const stats = replay
    ? [
        [visible(pair ? 0 : turn) + ' / ' + n, pair ? 'Visible on T1' : 'Visible'],
        [pair ? visible(3) + ' / ' + n : recommended, pair ? 'Visible on T4' : 'Recommended'],
        [pair ? recommended : n - visible(turn), pair ? 'Recommended on T4' : 'Absent'],
      ]
    : [
        [n, 'Locations'],
        [4, 'Turns per location'],
        [n * 4, 'Total answers'],
        [summary(n), 'All four turns included'],
      ];
  return (
    <>
      <header className={s.hero}>
        <div className={s.heading}>
          <img src="/conversation-sparkle.svg" alt="" />
          <div>
            <h1>AI Conversation Loop</h1>
            <p>See who Google recommends from the first search to the final decision.</p>
          </div>
        </div>
        <div className={s.segment}>
          <button
            aria-pressed={!replay}
            onClick={() => {
              auto(false);
              play(-1);
              split(false);
              selectPoint('');
            }}
          >
            <SlidersHorizontal /> Build scan
          </button>
          <button
            disabled={!n || pending}
            aria-pressed={replay}
            onClick={() => {
              auto(false);
              play(0);
              split(false);
            }}
          >
            <CirclePlay /> Sample replay
          </button>
        </div>
      </header>
      <div className={s.workspace}>
        <section className={s.editor}>
          {!replay ? (
            <>
              <div className={s.identity}>
                <div className={s.row}>
                  <h2>Business</h2>
                  <small>
                    <Smartphone /> Google app · Android
                  </small>
                </div>
                <button className={s.biz} onClick={() => show('business')}>
                  <i>
                    <Building2 />
                  </i>
                  <span>
                    <b>{site.name}</b>
                    <small>{site.centerLabel || [site.centerLat, site.centerLng].join(', ')}</small>
                  </span>
                  <ChevronDown />
                </button>
              </div>
              <div className={s.questions}>
                <div className={s.row}>
                  <h2>Conversation</h2>
                  <button onClick={() => show('templates')}>
                    <Blocks /> Templates <ChevronDown />
                  </button>
                </div>
                {questions.map((q, i) => (
                  <label key={i} className={s.step}>
                    <b>0{i + 1}</b>
                    <span>
                      {stages[i]}
                      <input
                        aria-label={'Turn ' + (i + 1) + ' · ' + stages[i]}
                        maxLength={200}
                        value={q}
                        onChange={(e) =>
                          setQuestions(questions.map((x, j) => (i === j ? e.target.value : x)))
                        }
                        placeholder={i ? 'Type a follow-up' : 'Enter a local search'}
                      />
                    </span>
                  </label>
                ))}
              </div>
            </>
          ) : (
            <div className={s.questions}>
              <div className={s.row}>
                <h2>Conversation replay</h2>
                <small>Sample data</small>
              </div>
              <p>Illustrative answers only. Open a completed scan below for actual results.</p>
              {questions.map((q, i) => (
                <button
                  className={s.track}
                  key={i}
                  aria-pressed={i === turn}
                  onClick={() => {
                    auto(false);
                    split(false);
                    play(i);
                  }}
                >
                  <b>
                    {i + 1} · {stages[i]}
                  </b>
                  <strong>{Math.round((100 * visible(i)) / n)}%</strong>
                  <small>{q}</small>
                  <i style={{ width: (100 * visible(i)) / n + '%' }} />
                </button>
              ))}
            </div>
          )}
        </section>
        <section className={s.area}>
          <div className={s.row}>
            <h2>
              <Map /> {replay ? 'Sample replay' : 'Coverage'}
            </h2>
            {replay ? (
              <Segment
                items={['T1', 'T2', 'T3', 'T4']}
                value={'T' + (turn + 1)}
                pick={(v) => {
                  auto(false);
                  split(false);
                  play(Number(v[1]) - 1);
                }}
              />
            ) : (
              <Segment
                items={['Standard', 'Advanced']}
                value={advanced ? 'Advanced' : 'Standard'}
                pick={(v) => changeMode(v === 'Advanced' ? 'drive' : 'grid')}
              />
            )}
          </div>
          {replay ? (
            <button
              className={s.compare}
              aria-pressed={pair}
              onClick={() => {
                auto(false);
                play(3);
                split(!pair);
              }}
            >
              Compare T1 &amp; T4
            </button>
          ) : (
            <>
              {!advanced ? (
                <div className={s.tiles}>
                  {(featured.includes(pattern) ? featured : [pattern, ...featured.slice(1)]).map((k) => (
                    <button
                      key={k}
                      aria-label={patterns[k].name + ' · ' + patterns[k].points.length + ' locations'}
                      aria-pressed={pattern === k}
                      onClick={() => preset(k)}
                    >
                      <Diagram id={k} />
                      <span>
                        <strong>{patterns[k].points.length}</strong>
                        <small>{patterns[k].name}</small>
                      </span>
                    </button>
                  ))}
                  <button onClick={more}>
                    <Blocks />
                    <small>More</small>
                  </button>
                </div>
              ) : (
                <div className={s.advanced}>
                  <select
                    aria-label="Coverage mode"
                    value={mode}
                    onChange={(e) => changeMode(e.target.value as Selection['mode'])}
                  >
                    {Object.entries(modes).map(([v, label]) => (
                      <option disabled={v === 'competitors' && !eligible} key={v} value={v}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {mode === 'drive' && (
                    <select
                      aria-label="Drive time"
                      value={duration}
                      onChange={(e) => {
                        reset();
                        time(+e.target.value);
                      }}
                    >
                      {minutes
                        .filter((t) => t <= 20)
                        .map((t) => (
                          <option key={t} value={t}>
                            {t} min drive
                          </option>
                        ))}
                    </select>
                  )}
                  {mode === 'density' && (
                    <select
                      aria-label="Population density"
                      value={threshold}
                      onChange={(e) => {
                        reset();
                        density(+e.target.value);
                      }}
                    >
                      {[0, 500, 1500, 3000, 5000, 10000].map((x) => (
                        <option key={x} value={x}>
                          {x ? x + '+ people / mi²' : 'All densities'}
                        </option>
                      ))}
                    </select>
                  )}
                  {mode === 'boundaries' && (
                    <select
                      aria-label="City or ZIP"
                      value={city}
                      onChange={(e) => {
                        reset();
                        area(e.target.value);
                      }}
                    >
                      <option value="">Local ZIP area</option>
                      {snap?.cities?.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {manual && (
                    <select
                      aria-label="Buffer"
                      value={width}
                      onChange={(e) => {
                        reset();
                        buffer(+e.target.value);
                        submit('');
                      }}
                    >
                      {[0.5, 1, 2].map((x) => (
                        <option key={x} value={x}>
                          {x} mi buffer
                        </option>
                      ))}
                    </select>
                  )}
                  {mode === 'corridor' && (
                    <input
                      aria-label="Destination"
                      placeholder="Destination address or town"
                      maxLength={200}
                      value={destination}
                      onChange={(e) => {
                        reset();
                        route(e.target.value);
                        submit('');
                      }}
                    />
                  )}
                  {mode === 'competitors' && (
                    <>
                      <input
                        aria-label="Previous Chrome keyword"
                        placeholder="Previous Chrome keyword"
                        disabled={!!address}
                        value={term}
                        onChange={(e) => {
                          reset();
                          keyword(e.target.value);
                          competitor('');
                          submit('');
                        }}
                      />
                      <input
                        aria-label="Competitor address"
                        placeholder="Or competitor address"
                        value={address}
                        onChange={(e) => {
                          reset();
                          locate(e.target.value);
                          competitor('');
                          submit('');
                        }}
                      />
                      {!!snap?.rivals?.length && (
                        <select
                          aria-label="Competitor"
                          value={rival || snap.selected}
                          onChange={(e) => {
                            reset();
                            competitor(e.target.value);
                            submit(JSON.stringify({ ...selection, rival: e.target.value }));
                          }}
                        >
                          {snap.rivals.map((r) => (
                            <option key={r.name}>{r.name}</option>
                          ))}
                        </select>
                      )}
                    </>
                  )}
                  {manual && (
                    <button
                      disabled={pending}
                      onClick={() => {
                        reset();
                        submit(signature);
                        refresh((x) => x + 1);
                      }}
                    >
                      Load coverage
                    </button>
                  )}
                  {eligible === false && (
                    <small>Complete one Chrome scan for this business to unlock Competitors.</small>
                  )}
                  {lookupError && <small>Could not check competitor history. Reload to retry.</small>}
                </div>
              )}
              {(advanced || pattern !== 'single') && (
                <div className={s.controls}>
                  <span>Spacing</span>
                  <div className={s.segment}>
                    {[3, 4, 5].map((d) => (
                      <button
                        key={d}
                        aria-pressed={miles === d}
                        onClick={() => {
                          if (miles !== d) {
                            reset();
                            space(d);
                          }
                        }}
                      >
                        {d} mi
                        {snap && (
                          <small>
                            {miles === d ? n : loopLayout(site, { ...choice, miles: d }, snap).pins.length}{' '}
                            pins
                          </small>
                        )}
                      </button>
                    ))}
                  </div>
                  <div className={s.meter}>
                    <span>
                      {Array.from({ length: 16 }, (_, i) => (
                        <i key={i} data-on={i < n} />
                      ))}
                    </span>
                    {n} / 16 locations
                  </div>
                </div>
              )}
              {mode === 'drive' && (
                <button className={s.compare} aria-pressed={ring} onClick={() => compare(!ring)}>
                  Compare equal distances · 3 mi radius
                </button>
              )}
            </>
          )}
          {layout ? (
            <MapView
              layout={layout}
              skip={skip}
              toggle={toggle}
              drive={mode === 'drive'}
              ghosts={ghosts && !replay}
              ring={mode === 'drive' && ring}
              loop={{ outline: layout.outline, turn, pair, results, select: selectPoint, selected }}
            />
          ) : (
            <div className={s.wait} role="status">
              {pending
                ? 'Checking coverage and mapped water…'
                : error || 'Enter the location details and load coverage.'}
              {error && <button onClick={() => refresh((x) => x + 1)}>Retry</button>}
            </div>
          )}
          {replay ? (
            <div className={s.legend}>
              R · Recommended　 M · Mentioned　 1–3 · List position　 – · Absent
              {point && (
                <b>
                  {point.turns
                    .split('')
                    .map(
                      (x, i) =>
                        'T' +
                        (i + 1) +
                        ' ' +
                        (x === '0'
                          ? 'Absent'
                          : x === 'R'
                            ? 'Recommended'
                            : x === 'M'
                              ? 'Mentioned'
                              : '#' + x),
                    )
                    .join(' · ')}
                </b>
              )}
            </div>
          ) : (
            <div className={s.legend}>
              {layout && (
                <>
                  <span>
                    <i style={{ background: '#f5283e' }} />
                    Business{!advanced && pattern === 'square' ? ' · reference only' : ''}
                  </span>
                  {mode === 'drive' ? (
                    minutes
                      .filter((t) => t <= duration)
                      .map((t, i) => (
                        <span key={t}>
                          <i style={{ background: colors[i] }} />
                          {minutes[i - 1] || 0}–{t} min
                        </span>
                      ))
                  ) : (
                    <span>
                      <i style={{ background: colors[1] }} />
                      Scan point
                    </span>
                  )}
                  {!!skipCount && (
                    <button onClick={() => ghost(!ghosts)}>
                      {ghosts ? 'Hide' : 'Show'} skipped ({skipCount})
                    </button>
                  )}
                  {skip.length ? (
                    <button onClick={() => exclude([])}>Restore {skip.length} excluded</button>
                  ) : (
                    n > 1 && <small>Tap pins to exclude</small>
                  )}
                  {!!layout.limited && (
                    <small>
                      Showing the 16 nearest locations. {layout.limited} additional points omitted.
                    </small>
                  )}
                  {snap && (
                    <small>
                      {snap.detail} · {layout.water.length} water exclusions
                      {snap.originOnly ? ' · Business included outside mask' : ''}
                    </small>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </div>
      <section className={s.estimate} aria-live="polite">
        {stats.map(([value, label], i) => {
          const Icon = [MapPin, MessagesSquare, Sparkles, Smartphone][i];
          return (
            <div key={i}>
              <i>
                <Icon />
              </i>
              <span>
                <strong>{value}</strong>
                <small>{label}</small>
              </span>
            </div>
          );
        })}
        {replay ? (
          <button
            className={s.primary}
            onClick={() => {
              split(false);
              if (turn === 3) play(0);
              auto(!playing);
            }}
          >
            {playing ? 'Pause' : 'Play four turns'}
          </button>
        ) : (
          <button
            className={s.primary}
            disabled={!!warning || sending || pending}
            onClick={() => {
              report('');
              show('review');
            }}
          >
            <ScanLine />
            Review scan
          </button>
        )}
      </section>
      <div className={s.foot}>
        <a href="/new-scan">
          <Chrome /> Chrome Search
        </a>
        <span>{credits.toLocaleString('en-US')} phone sessions available</span>
      </div>
      {!replay && warning && (
        <p className={s.warning} role="status">
          {warning}{' '}
          {status.activeScan && <a href={labConversationReportHref(status.activeScan.id)}>View scan</a>}
        </p>
      )}
      <LabConversationHistory scans={status.scans} listError={status.listError} />
      {panel === 'business' && (
        <Modal title="Workspace businesses" close={close}>
          <button
            className={s.primary}
            onClick={() => {
              close();
              add();
            }}
          >
            <Plus />
            New business
          </button>
          {sites.map((b) => (
            <button
              className={s.option}
              key={b.id}
              aria-pressed={site.id === b.id}
              onClick={() => {
                choose(b.id);
                close();
              }}
            >
              <b>{b.name}</b>
              <small>{b.centerLabel}</small>
            </button>
          ))}
        </Modal>
      )}
      {panel === 'layouts' && (
        <Modal title="Select a layout" close={close}>
          <div className={s.catalog}>
            {Object.entries(patterns).map(([k, p]) => (
              <button key={k} aria-pressed={pattern === k} onClick={() => preset(k)}>
                <Diagram id={k} />
                <span>
                  {p.name}
                  <small>
                    {p.points.length} locations · {4 * p.points.length} answers
                  </small>
                </span>
              </button>
            ))}
          </div>
          <p>The 4 × 4 grid tests 16 locations around the business. The center marker uses no session.</p>
        </Modal>
      )}
      {panel === 'templates' && (
        <Modal title="Conversation templates" close={close}>
          <p>Choose follow-ups for your first question or reuse a saved set.</p>
          {templates.map(([t, ...qs]) => (
            <button
              className={s.option}
              key={t}
              onClick={() => {
                setQuestions([questions[0], ...qs]);
                close();
              }}
            >
              <b>{t}</b>
              <small>{qs[0]}</small>
            </button>
          ))}
          {books.map((b, i) => (
            <button
              className={s.option}
              key={i}
              onClick={() => {
                setQuestions(b.questions);
                close();
              }}
            >
              {b.title}
              <small>{b.questions[0]}</small>
            </button>
          ))}
          <input
            placeholder="Template name"
            aria-label="Template name"
            value={title}
            maxLength={45}
            onChange={(e) => name(e.target.value)}
          />
          <button
            disabled={!title.trim() || invalid}
            onClick={() => {
              save(title.trim(), prompts);
              name('');
              close();
            }}
          >
            Save all four prompts for this visit
          </button>
        </Modal>
      )}
      {panel === 'review' && layout && (
        <Modal title="Review four-turn scan" locked={sending} close={close}>
          <h3>{site.name}</h3>
          <small>{site.centerLabel}</small>
          <p>
            {advanced
              ? modes[mode] + (mode === 'drive' ? ' · ' + duration + ' min' : '')
              : patterns[pattern].name}
            {n > 1 ? ' · ' + miles + ' mi spacing' : ''} · Google app on Android
          </p>
          {!advanced && pattern === 'square' && (
            <small>Only the blue pins will run. The center marks your business.</small>
          )}
          {prompts.map((p, i) => (
            <p key={i}>
              <b>T{i + 1}</b>　{p}
            </p>
          ))}
          <h3>
            {n} locations × 4 turns · {4 * n} answers
          </h3>
          <p>
            One phone session covers all four turns per location. You’ll have{' '}
            {Math.max(0, credits - n).toLocaleString('en-US')} sessions left.
          </p>
          {(problem || warning) && (
            <p role="alert" className={s.warning}>
              {problem || warning}{' '}
              {status.activeScan && (
                <a href={labConversationReportHref(status.activeScan.id)}>Open active scan</a>
              )}
            </p>
          )}
          <button className={s.primary} disabled={!!warning || sending} onClick={launch}>
            {sending ? 'Starting scan…' : 'Run scan · ' + summary(n)}
          </button>
        </Modal>
      )}
    </>
  );
}
