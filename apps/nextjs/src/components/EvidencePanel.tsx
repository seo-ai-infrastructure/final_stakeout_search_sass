'use client';
import { pinAi } from '@stakeout/core/aiFlags';
import { rankColor, rankTextColor, RANK_SCALE, NA_COLOR, ONE_BOX_COLOR } from '../lib/gridColumns';
import { reportOneBox, REPORT_MAP_COLORS } from '../lib/reportMapStyle';
import { useEffect, useMemo, useState } from 'react';
import type { GridPinData, GridScanData } from './GeoGridDashboard';
import { describeArea, LEVEL_LABEL } from '../lib/censusLayer';
import { opportunityOrder, pointShares } from '../lib/buyingPower';

type Listing = { name: string; rating: string | null; reviews: string | null; meta: string; quote: string | null; ad: boolean; pos: number | null; distance?: string | null };
type Ahead = { name: string; pos: number | null; rating: string | null; reviews: string | null; distance?: string | null };
type Evidence = {
  pinId: string;
  resultsPage: {
    location: string | null;
    googleLocation: string | null;
    localServicesAds: { title: string | null; listings: Listing[] };
    aiPreview: string | null;
    pack: Listing[];
    peopleAlsoSearch: string[];
    web: { site: string; url: string; title: string; ad: boolean }[];
  } | null;
  firstScreen?: Evidence['resultsPage'];
  capture?: Record<string, string> | null;
  events?: { time: string; event: string }[];
  localFinder: Listing[];
  finderShown?: boolean | null;
  aiOverview: { paragraphs: string[]; businesses: Listing[]; related?: Listing[] } | null;
  aiLayout?: { answer: { kind: 'p' | 'h'; text: string }[]; sources: { title: string; site: string; date: string | null; snippet: string }[] } | null;
  aiCopy?: {
    intro: string[];
    businesses: { pos: number; name: string; kgmid: string; url: string; rating: string | null; reviews: string | null; category: string | null; lines: string[] }[];
    citations: { n: number; url: string }[];
    verified: boolean;
    /** The whole answer in Google's order: headings, paragraphs, bullets and businesses (an index into `businesses`). */
    blocks?: ({ kind: 'heading' | 'text' | 'bullet'; text: string } | { kind: 'business'; business: number })[];
  } | null;
  /** The AI Overview was captured before it was expanded: only its first part is in the evidence. */
  aiCollapsed?: boolean;
  maps?: MapsCard[] | null;
  mapsAdsAbove?: number | null;
  ranks: {
    maps?: number | null; pack: number | null; finder: number | null; ai: number | null };
};
type View = 'video' | 'first' | 'page' | 'finder' | 'ai' | 'maps';
type MapsCard = { name: string; ad: boolean; adKind: 'local_services' | 'sponsored' | null; pos: number | null; listPos: number; rating: string | null; reviews: string | null; lines: string[]; quote: string | null; distance: string | null };

const norm = (s: string) =>
  s.toLowerCase().replace(/&/g, ' and ').replace(/\b(llc|inc|co|corp|company|ltd)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Use the API's bundle-aware cache. A retry can replace evidence under the same point ID. */
export function usePinEvidence(pinId: string | undefined, enabled: boolean, shareToken?: string, attempt?: Pick<GridPinData, 'startedAt' | 'status'> | null) {
  const key = JSON.stringify([pinId, shareToken, attempt?.startedAt, attempt?.status]);
  const [state, setState] = useState<{ key: string; ev: Evidence | null } | null>(null);
  useEffect(() => {
    if (!pinId || !enabled) return;
    const controller = new AbortController();
    setState(null);
    fetch('/api/evidence/' + pinId + (shareToken ? '?share=' + encodeURIComponent(shareToken) : ''), { cache: 'no-store', signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((ev: Evidence) => {
        if (!controller.signal.aborted) setState({ key, ev });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, ev: null });
      });
    return () => controller.abort();
  }, [pinId, enabled, shareToken, key]);
  const current = state?.key === key ? state : null;
  return { id: pinId ?? '', ev: enabled ? current?.ev ?? null : null, loading: Boolean(pinId && enabled && !current) };
}

export function EvidencePanel({
  scan,
  selected,
  onSelect,
  shareToken,
}: {
  scan: GridScanData;
  selected: string | null;
  onSelect: (id: string) => void;
  shareToken?: string;
}) {
  const pins = useMemo(() => [...scan.pins].sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx), [scan.pins]);
  const pin = pins.find((p) => p.id === selected) ?? pins.find((p) => p.status === 'COMPLETED') ?? pins[0];
  const [view, setView] = useState<View>('video');
  // A refused point may retain a bundle for inspection.
  const readable = pin?.status === 'COMPLETED' || (pin?.status === 'FAILED' && (pin.hasBundle ?? Boolean(pin.dumpsTarUrl)));
  const { ev, loading } = usePinEvidence(pin?.id, readable, shareToken, pin);
  const shares = useMemo(() => pointShares(scan.pins), [scan.pins]);
  const opportunities = useMemo(() => opportunityOrder(scan.pins), [scan.pins]);

  if (!pin) return <p className="text-slate-400">No points in this scan yet.</p>;
  const target = norm(scan.targetBusiness);
  const isTarget = (n: string) => norm(n) === target;
  const share = pin ? shares.get(pin.id) : undefined;
  const oppRank = pin ? opportunities.indexOf(pin.id) : -1;
  const census = pin?.census;
  const area = census?.bg?.inc != null && census.bg.rel !== 0
    ? describeArea('bg', census.bg)
    : census?.tract
      ? describeArea('tract', census.tract)
      : null;
  const zipArea = census?.zcta ? describeArea('zcta', census.zcta) : null;
  const organic: Ahead[] = ev?.maps
    ? ev.maps.filter((c) => !c.ad).map((c) => ({ name: c.name, pos: c.pos, rating: c.rating, reviews: c.reviews, distance: c.distance }))
    : (ev?.localFinder ?? []).filter((l) => !l.ad);
  const aiNamed: Ahead[] = ev?.aiCopy?.businesses?.length
    ? ev.aiCopy.businesses.map((b) => ({ name: b.name, pos: b.pos, rating: b.rating, reviews: b.reviews }))
    : (ev?.aiOverview?.businesses ?? []).map((b, i) => ({ name: b.name, pos: b.pos ?? i + 1, rating: b.rating, reviews: b.reviews }));
  const ahead = organic.length
    ? { source: ev?.maps ? 'Maps app results' : 'Local Finder', list: organic }
    : aiNamed.length
      ? { source: 'AI Overview list', list: aiNamed }
      : null;
  const you = ahead?.list.find((l) => isTarget(l.name));
  const advertisers = ev
    ? [...new Set([
        ...(ev.resultsPage?.localServicesAds.listings ?? []).map((l) => l.name),
        ...(ev.resultsPage?.pack ?? []).filter((l) => l.ad).map((l) => l.name),
        ...ev.localFinder.filter((l) => l.ad).map((l) => l.name),
        ...(ev.resultsPage?.web ?? []).filter((w) => w.ad).map((w) => w.title.split(' · ')[0]),
      ])]
    : [];
  const adsAbove = (list: Listing[]) => {
    const i = list.findIndex((l) => !l.ad && isTarget(l.name));
    return (i < 0 ? list : list.slice(0, i)).filter((l) => l.ad).length;
  };
  const isMaps = Boolean(ev?.maps) || scan.targetType === 'mobile_maps';
  const panels = new Map(pins.map((p) => [p.id, isMaps ? null : reportOneBox(p, scan.targetType, scan.targetBusiness)] as const));
  const panel = panels.get(pin.id);
  const tabs: [View, string][] = isMaps
    ? [['video', 'Video'], ['maps', 'Maps results']]
    : [['video', 'Video'], ['page', 'Results page'], ['finder', panel ? 'OneBox' : 'Local Finder']];
  if (!isMaps && ev?.firstScreen) tabs.splice(1, 0, ['first', 'First screen']);
  if (!isMaps && (ev?.aiCopy || ev?.aiOverview || ev?.resultsPage?.aiPreview)) tabs.push(['ai', 'AI Overview']);

  return (
    <div className="grid gap-6 xl:grid-cols-[280px_minmax(340px,380px)_1fr]">
      {/* Grid points */}
      <section aria-label="Grid points" className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="text-sm font-bold">Grid points</h2>
        <p className="mt-1 text-xs text-slate-400">Pick a point to see exactly what that phone saw.</p>
        <div className="mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${scan.gridSize}, minmax(0, 1fr))` }}>
          {pins.map((p) => {
            const on = p.id === pin.id;
            const reading = !isMaps && p.status === 'COMPLETED' ? p.packRank : undefined;
            const rank = reading ? reading.kind === 'ranked' ? reading.rank : null : p.status === 'COMPLETED' ? p.rankFound : null;
            const unknown = reading?.kind === 'unknown';
            const noLocal = reading ? reading.kind === 'none' : p.status === 'COMPLETED' && !rank && p.proxyMeta?.noLocal;
            const box = panels.get(p.id);
            const fill = box?.fill ?? (unknown || noLocal ? NA_COLOR : rankColor(p.status, rank));
            const description = box ? box.detail + ' Panel holder: ' + box.holder
              : p.status !== 'COMPLETED' ? p.status.toLowerCase()
              : unknown ? 'local rank unknown' : rank ? 'rank ' + rank : noLocal ? 'no local results' : 'not in the list';
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelect(p.id)}
                aria-pressed={on}
                style={{ gridColumn: p.colIdx + 1, gridRow: p.rowIdx + 1 }}
                aria-label={`Row ${p.rowIdx + 1}, column ${p.colIdx + 1}: ${description}`}
                title={box ? description : undefined}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl border-2 transition-colors ${on ? 'border-emerald-400 bg-slate-800' : 'border-slate-800 bg-slate-950 hover:border-slate-600'}`}
              >
                {/* The same colour scale as the map pins. */}
                <span
                  className="min-w-[36px] rounded-full px-2 py-0.5 text-center text-xs font-extrabold"
                  style={{
                    backgroundColor: fill,
                    color: rankTextColor(fill),
                    border: box ? '1px solid ' + box.border : undefined,
                    // The same ring as on the map: the business is named in this point's AI Overview.
                    boxShadow: p.status === 'COMPLETED' && pinAi(p).visible === true ? '0 0 0 3px #c084fc' : undefined,
                  }}
                >
                  {box?.text ?? (p.status !== 'COMPLETED' ? (p.status === 'FAILED' ? '×' : '…') : unknown ? '?' : rank ? '#' + rank : noLocal ? 'N/A' : '20+')}
                </span>
                {scan.gridSize <= 7 && <span className="text-[10px] text-slate-500">R{p.rowIdx + 1}·C{p.colIdx + 1}</span>}
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-400">
          {RANK_SCALE.map(([label, color]) => (
            <span key={label} className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
              {label}
            </span>
          ))}
          {[...panels.values()].some((p) => p?.own) && (
            <span className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-full border border-yellow-300" style={{ background: REPORT_MAP_COLORS.first }} />
              1-Box · Own panel
            </span>
          )}
          {[...panels.values()].some((p) => p?.own === false) && (
            <span className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-full border border-yellow-300" style={{ background: ONE_BOX_COLOR }} />
              1-Box · Other business
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-full bg-slate-700" style={{ boxShadow: '0 0 0 2px #c084fc' }} />
            named in the AI Overview
          </span>
        </div>
      </section>

      {/* Phone */}
      <section aria-label="What the phone saw" className="flex flex-col items-center gap-3">
        {pin.status === 'FAILED' && (pin.hasBundle ?? Boolean(pin.dumpsTarUrl)) && (
          <p role="status" className="max-w-[360px] rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-200">Refused point: this evidence was kept so you can see why. It has no rank and was refunded.</p>
        )}
        <div role="group" aria-label="Phone view" className="flex flex-wrap justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setView(k)}
              aria-pressed={view === k}
              className={`min-h-[40px] rounded-lg px-3 text-sm font-bold ${view === k ? 'bg-emerald-400 text-slate-950' : 'text-slate-300 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="w-full max-w-[360px] rounded-[44px] border border-slate-700 bg-slate-900 p-3 shadow-2xl">
          <div className="flex h-5 items-center justify-center"><span className="h-2.5 w-2.5 rounded-full bg-slate-950" /></div>
          <div className="h-[640px] overflow-y-auto rounded-[30px] bg-white text-[#1f2328]">
            {view === 'video' ? (
              pin.videoUrl ? (
                <video key={pin.id} src={pin.videoUrl} controls playsInline preload="metadata" className="h-full w-full bg-black object-contain" />
              ) : (
                <Empty text="No recording for this point." />
              )
            ) : pin.status !== 'COMPLETED' && !(pin.status === 'FAILED' && (pin.hasBundle ?? Boolean(pin.dumpsTarUrl))) ? (
              <Empty text={`This point is ${pin.status.toLowerCase()}.`} />
            ) : view === 'finder' && panel ? (
              <div className="p-5 text-sm leading-relaxed text-gray-700">
                <p className="text-xs font-bold text-gray-500">Google OneBox</p>
                <p className="mt-1 text-lg font-bold text-gray-900">{panel.holder}</p>
                <p className="mt-2">{panel.detail}</p>
              </div>
            ) : loading ? (
              <Empty text="Rebuilding the page from this point’s snapshot…" />
            ) : !ev ? (
              <Empty text="The snapshot for this point isn’t available." />
            ) : view === 'maps' ? (
              ev.maps?.length ? (
                <MapsView cards={ev.maps} isTarget={isTarget} keyword={scan.keyword} />
              ) : (
                <Empty text="No Maps results were captured for this point." />
              )
            ) : view === 'first' && ev.firstScreen ? (
              <PageView ev={{ ...ev, resultsPage: ev.firstScreen }} isTarget={isTarget} keyword={scan.keyword} />
            ) : view === 'finder' ? (
              ev.finderShown === false ? (
                ev.resultsPage?.pack.length ? (
                  <div className="p-5 text-sm leading-relaxed text-gray-700">
                    <p className="font-bold text-gray-900">The Local Finder was not opened</p>
                    <p className="mt-1">This page showed a map pack without a “More businesses” button, so the rank comes from the map pack itself. See it under Results page.</p>
                  </div>
                ) : (
                  <div className="p-5 text-sm leading-relaxed text-gray-700">
                    <p className="font-bold text-gray-900">No Local Finder captured</p>
                    <p className="mt-1">{pin.packRank?.kind === 'unknown'
                      ? 'The capture does not establish a local rank at this point.'
                      : aiNamed.length ? 'See the AI Overview tab for businesses in the AI answer.' : 'See the Results page for the available evidence.'}</p>
                  </div>
                )
              ) : (
                <FinderView list={ev.localFinder} isTarget={isTarget} googleLocation={ev.resultsPage?.googleLocation ?? null} />
              )
            ) : view === 'ai' ? (
              <AiView ev={ev} isTarget={isTarget} target={scan.targetBusiness} targetKgmid={scan.targetKgmid} />
            ) : (
              <PageView ev={ev} isTarget={isTarget} keyword={scan.keyword} />
            )}
          </div>
          <div className="h-4" />
        </div>
        <p className="max-w-[360px] text-center text-xs leading-relaxed text-slate-400">
          {view === 'video'
            ? 'The real screen recording from this point’s phone.'
            : view === 'first'
              ? 'The page exactly as it first loaded, before any scrolling: what a searcher sees first.'
              : 'Rebuilt from this point’s captured snapshot, in Google’s order. Ads are labelled and never ranked.'}
        </p>
      </section>

      {/* Ranks, ads, receipt */}
      <section aria-label="This point" className="flex flex-col gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-sm font-bold">{scan.targetBusiness} at R{pin.rowIdx + 1}·C{pin.colIdx + 1}</h2>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {isMaps ? (
              <>
                <Stat label="Maps rank" value={ev ? (ev.ranks.maps ?? null) : pin.rankFound} note={ev?.maps ? `${ev.mapsAdsAbove ?? 0} ad(s) above` : 'organic rank'} />
                <Stat label="Ads" value={null} text={ev?.maps ? String(ev.maps.filter((c) => c.ad).length) : '—'} note="paid cards in the list" />
                <Stat label="Ask Maps" value={null} text="Soon" note="AI answers in Maps" />
              </>
            ) : (
              <>
                {panel ? (
                  <div className="col-span-2 rounded-xl bg-slate-950/60 p-3">
                    <div className="text-xs text-slate-400">OneBox · {panel.own ? 'Own panel' : 'Other business'}</div>
                    <div className={`mt-1 break-words font-bold ${panel.own ? 'text-emerald-300' : 'text-slate-200'}`}>{panel.holder}</div>
                    <div className="text-[11px] text-slate-400">Google showed one business without a local pack.</div>
                  </div>
                ) : (
                  <>
                    <Stat label="3-pack" value={ev?.ranks.pack} note={ev?.resultsPage ? adsAbove(ev.resultsPage.pack) + ' ad(s) above' : '—'} />
                    <Stat label="Local Finder" value={ev ? ev.ranks.finder : pin.rankFound}
                      text={pin.packRank?.kind === 'unknown' ? '?' : undefined}
                      note={pin.finderTruncated ? 'Only the first page was captured' : ev ? adsAbove(ev.localFinder) + ' ad(s) above' : 'organic rank'} />
                  </>
                )}
                <Stat
                  label="AI Overview"
                  value={ev?.ranks.ai}
                  note={ev?.aiCopy || ev?.aiOverview || ev?.resultsPage?.aiPreview ? (ev?.ranks.ai ? 'mentioned' : 'not mentioned') : 'none shown'}
                  text={ev && !ev.aiCopy && !ev.aiOverview && !ev.resultsPage?.aiPreview ? 'None' : undefined}
                />
              </>
            )}
          </div>
          {advertisers.length > 0 && (
            <>
              <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-slate-400">Advertisers here · never ranked</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {advertisers.map((a) => (
                  <span key={a} className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-200">{a}</span>
                ))}
              </div>
            </>
          )}
        </div>
        {ahead && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-sm font-bold">Who&apos;s ahead here</h2>
            <p className="mt-1 text-xs text-slate-400">
              {ahead.source} at this point
              {organic.length > 0 ? ', with each business’s distance from the phone as Google showed it' : ''}.
            </p>
            <ol className="mt-3 space-y-2 text-sm">
              {ahead.list.slice(0, 3).map((l) => (
                <AheadRow key={l.name} l={l} you={isTarget(l.name)} showDistance={organic.length > 0} />
              ))}
              {you && (you.pos ?? 99) > 3 && (
                <>
                  <li className="text-center text-xs text-slate-500">…</li>
                  <AheadRow l={you} you showDistance={organic.length > 0} />
                </>
              )}
            </ol>
            {!you && <p className="mt-3 text-xs text-slate-400">{scan.targetBusiness} isn&apos;t in this list here.</p>}
            {organic.length > 0 && organic.slice(0, 3).some((l) => !l.distance) && (
              <p className="mt-3 text-xs text-slate-500">
                No distance means the business hides its address (a service-area business), so Google shows none.
              </p>
            )}
          </div>
        )}
        {(area || zipArea || share !== undefined) && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-sm font-bold">This point&apos;s neighborhood</h2>
            {share !== undefined && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-950/60 p-3">
                  <p className="text-xs text-slate-400">Share of this grid&apos;s buying power</p>
                  <p className="text-2xl font-bold">{(share * 100).toFixed(1)}%</p>
                  <p className="text-xs text-slate-500">owner-occupied homes × median income of its tract</p>
                </div>
                <div className="rounded-xl bg-slate-950/60 p-3">
                  <p className="text-xs text-slate-400">Opportunity</p>
                  <p className="text-2xl font-bold">
                    {pin.status !== 'COMPLETED' ? '…' : oppRank >= 0 ? `#${oppRank + 1} of ${opportunities.length}` : 'Top 3'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {pin.status !== 'COMPLETED'
                      ? 'once this point is scanned'
                      : oppRank === 0
                        ? 'the most valuable point you are not winning'
                        : oppRank > 0
                          ? 'among points where you are outside the top 3'
                          : 'you are already top 3 here'}
                  </p>
                </div>
              </div>
            )}
            {area && (
              <div className="mt-3 text-sm">
                <p className="text-xs text-slate-400">
                  {area.name} · {LEVEL_LABEL[area.level]}
                </p>
                {area.rows.map((r) => (
                  <p key={r.label}>
                    <span className="text-slate-400">{r.label}:</span> {r.value}
                  </p>
                ))}
              </div>
            )}
            {zipArea && (
              <p className="mt-2 text-sm">
                <span className="text-slate-400">{zipArea.name}:</span> {zipArea.rows[0].value},{' '}
                {zipArea.rows[1].value.split(' (')[0]} homeowners
              </p>
            )}
            <p className="mt-3 text-[11px] text-slate-500">
              U.S. Census Bureau, ACS 2020–2024 5-year estimates for the area around this point, not information about
              individual households or searchers.
            </p>
          </div>
        )}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-sm font-bold">Receipt</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-400">GPS</dt><dd>{pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}</dd>
            <dt className="text-slate-400">Area</dt><dd>{[pin.city, pin.stateCode, pin.census?.zcta?.id ?? pin.zip].filter(Boolean).join(' ')}</dd>
            {pin.proxyMeta?.isp && (<><dt className="text-slate-400">Exit</dt><dd>{pin.proxyMeta.isp}</dd></>)}
            {ev?.resultsPage?.googleLocation && (<><dt className="text-slate-400">Google’s location</dt><dd className="text-emerald-300">{ev.resultsPage.googleLocation}</dd></>)}
            <dt className="text-slate-400">Status</dt><dd>{pin.status.toLowerCase()}</dd>
            {ev?.capture && (
              <>
                <dt className="text-slate-400">AI Overview</dt>
                <dd>{(ev.capture.aio ?? '').replaceAll('_', ' ')}{ev.capture.aio_expansion && ev.capture.aio_expansion !== 'not_applicable' ? ' · ' + ev.capture.aio_expansion.replaceAll('_', ' ') : ''}</dd>
                <dt className="text-slate-400">3-pack</dt><dd>{(ev.capture.pack ?? '').replaceAll('_', ' ')}</dd>
                <dt className="text-slate-400">Local Finder</dt>
                <dd>{ev.capture.finder_end === 'control_seen' ? 'whole list captured' : (ev.capture.finder ?? '').replaceAll('_', ' ')}</dd>
              </>
            )}
          </dl>
          {ev?.events && ev.events.length > 0 && (
            <details className="mt-4 rounded-xl bg-slate-950/60 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-slate-200">Run timeline ({ev.events.length} steps)</summary>
              <ol className="mt-2 space-y-1 text-xs text-slate-300">
                {ev.events.map((e, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="shrink-0 font-mono text-slate-500">{e.time.slice(11, 19)}</span>
                    <span>{e.event.replaceAll('_', ' ')}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
          {!shareToken && (pin.metaJsonUrl || pin.dumpsTarUrl) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {pin.metaJsonUrl && <a className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-emerald-300 hover:border-emerald-400" href={pin.metaJsonUrl}>Receipt</a>}
              {pin.dumpsTarUrl && <a className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-emerald-300 hover:border-emerald-400" href={pin.dumpsTarUrl}>Raw bundle (admin)</a>}
              {pin.aioCaptureUrl && <a className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-emerald-300 hover:border-emerald-400" href={pin.aioCaptureUrl} target="_blank" rel="noreferrer">AI capture (admin)</a>}
              {pin.aioReadUrl && <a className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-emerald-300 hover:border-emerald-400" href={pin.aioReadUrl} target="_blank" rel="noreferrer">AI page read (admin)</a>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/** The Maps app's results list, rebuilt from the point's snapshots in the app's order. */
function MapsView({ cards, isTarget, keyword }: { cards: MapsCard[]; isTarget: (n: string) => boolean; keyword: string }) {
  return (
    <div className="text-gray-900">
      <div className="mx-3 mt-3 flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-[13px] shadow ring-1 ring-gray-200">
        <span className="min-w-0 flex-1 truncate">{keyword}</span>
        <span className="text-gray-400">✕</span>
      </div>
      <p className="mx-4 mb-1 mt-4 text-lg font-bold">Results</p>
      <ol className="divide-y divide-gray-100">
        {cards.map((c) => {
          const you = !c.ad && isTarget(c.name);
          return (
            <li key={c.name} className={'flex gap-3 px-4 py-3 ' + (you ? 'bg-emerald-50 ring-2 ring-inset ring-emerald-400' : '')}>
              <span className={'mt-0.5 grid h-6 min-w-6 place-items-center rounded-full px-1 text-[11px] font-bold ' + (c.ad ? 'bg-gray-100 text-gray-500' : you ? 'bg-emerald-500 text-white' : 'bg-gray-800 text-white')}>
                {c.ad ? 'Ad' : c.pos}
              </span>
              <div className="min-w-0 flex-1 text-[12.5px] leading-snug">
                {c.ad && (
                  <p className="text-[11px] font-bold text-gray-500">
                    Sponsored{c.adKind === 'local_services' ? ' · Google Verified' : ''}
                  </p>
                )}
                <p className="text-[15px] font-semibold text-gray-900">{c.name}</p>
                {c.rating && (
                  <p className="text-gray-600">
                    <span className="font-semibold text-gray-800">{c.rating}</span> <span className="text-amber-500">★</span>
                    {c.reviews ? ` (${c.reviews})` : ''}
                  </p>
                )}
                {c.lines.map((l) => (
                  <p key={l} className="text-gray-600">
                    {l}
                  </p>
                ))}
                {c.quote && <p className="mt-1 italic text-gray-500">“{c.quote}”</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function AheadRow({ l, you, showDistance }: { l: Ahead; you: boolean; showDistance: boolean }) {
  return (
    <li className={'flex items-baseline justify-between gap-3 rounded-lg px-2 py-1 ' + (you ? 'bg-emerald-500/10 text-emerald-200' : '')}>
      <span className="min-w-0">
        <span className="font-bold">#{l.pos ?? '–'}</span> {l.name}
        {you && <span className="ml-1 text-xs">(you)</span>}
        {l.rating && (
          <span className="ml-1 text-xs text-slate-400">
            ★{l.rating}
            {l.reviews ? ` (${l.reviews})` : ''}
          </span>
        )}
      </span>
      {showDistance && <span className="shrink-0 text-xs text-slate-400">{l.distance ?? 'no distance shown'}</span>}
    </li>
  );
}

function Stat({ label, value, note, text }: { label: string; value: number | null | undefined; note: string; text?: string }) {
  return (
    <div className="rounded-xl bg-slate-950/60 p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-extrabold ${value ? (value <= 3 ? 'text-emerald-300' : value <= 10 ? 'text-amber-300' : 'text-rose-300') : 'text-slate-300'}`}>
        {text ?? (value ? '#' + value : '–')}
      </div>
      <div className="text-[11px] text-slate-500">{note}</div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-500">{text}</div>;
}

function Card({ l, isTarget, adLabel = 'Sponsored' }: { l: Listing; isTarget: (n: string) => boolean; adLabel?: string }) {
  const me = !l.ad && isTarget(l.name);
  return (
    <li className={`rounded-xl p-3 ${me ? 'border-2 border-emerald-600 bg-emerald-50' : l.ad ? 'border border-amber-200 bg-amber-50' : 'border border-gray-200 bg-white'}`}>
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 text-[11px] font-extrabold ${me ? 'bg-emerald-600 text-white' : l.ad ? 'bg-amber-300 text-amber-950' : 'bg-gray-100 text-gray-600'}`}>
            {l.ad ? 'Ad' : l.pos}
          </span>
          <span className="text-[13.5px] font-bold leading-snug">{l.name}</span>
        </span>
        <span className={`shrink-0 text-[10.5px] font-bold ${l.ad ? 'text-amber-700' : me ? 'text-emerald-700' : 'text-gray-500'}`}>
          {l.ad ? adLabel + ' · not ranked' : me ? 'Your business' : 'Organic'}
        </span>
      </div>
      <div className="mt-1 text-xs text-gray-700">
        {l.rating ? l.rating + ' ★' : ''}
        {l.reviews ? ' (' + l.reviews + ')' : ''}
        {l.meta ? ' · ' + l.meta : ''}
      </div>
      {l.quote && <div className="mt-1 text-[11.5px] italic text-gray-500">“{l.quote}”</div>}
    </li>
  );
}

function PageView({ ev, isTarget, keyword }: { ev: Evidence; isTarget: (n: string) => boolean; keyword: string }) {
  const p = ev.resultsPage;
  if (!p) return <Empty text="No results-page snapshot for this point." />;
  return (
    <div>
      <div className="border-b border-gray-200 px-3 pb-2 pt-3">
        <div className="rounded-full border border-gray-300 px-3 py-2 text-[13px]">{keyword}</div>
        {p.location && <p className="mt-2 text-xs text-gray-600"><strong className="text-gray-800">{p.location}</strong> · Choose area</p>}
      </div>
      <div className="space-y-4 p-3">
        {p.localServicesAds.listings.length > 0 && (
          <section>
            <p className="mb-2 text-xs font-bold text-gray-700">Sponsored · {p.localServicesAds.title}</p>
            <ul className="space-y-2">{p.localServicesAds.listings.map((l, i) => <Card key={'l' + i} l={l} isTarget={isTarget} adLabel="Local Services ad" />)}</ul>
          </section>
        )}
        {p.aiPreview && (
          <section className="rounded-xl bg-violet-50 p-3">
            <p className="text-xs font-bold text-violet-800">AI Overview (as first shown)</p>
            <p className="mt-1 line-clamp-6 whitespace-pre-line text-xs text-gray-700">{p.aiPreview}</p>
          </section>
        )}
        {p.pack.length > 0 && (
          <section>
            <p className="mb-2 text-sm font-extrabold">Businesses</p>
            <ul className="space-y-2">{p.pack.map((l, i) => <Card key={'p' + i} l={l} isTarget={isTarget} />)}</ul>
            <div className="mt-2 rounded-full border border-gray-300 py-2 text-center text-xs font-semibold">More businesses</div>
          </section>
        )}
        {p.peopleAlsoSearch.length > 0 && (
          <section>
            <p className="mb-2 text-xs font-bold text-gray-700">People also search for</p>
            <div className="flex flex-col gap-1.5">{p.peopleAlsoSearch.map((q) => <span key={q} className="rounded-lg bg-gray-100 px-2.5 py-2 text-xs">{q}</span>)}</div>
          </section>
        )}
        {p.web.length > 0 && (
          <section>
            <p className="mb-2 text-xs font-bold text-gray-700">Web results</p>
            <ul className="space-y-2">
              {p.web.map((w, i) => (
                <li key={'w' + i} className={`rounded-xl p-3 ${w.ad ? 'border border-amber-200 bg-amber-50' : 'border border-gray-200'}`}>
                  <div className="text-[11px] text-gray-500">{w.ad ? 'Sponsored · not ranked' : w.site + (w.url ? ' · ' + w.url : '')}</div>
                  <div className="mt-0.5 text-[13px] text-[#1a0dab]">{w.title}</div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {p.googleLocation && <p className="rounded-xl bg-gray-100 p-3 text-[11.5px] text-gray-700">{p.googleLocation}</p>}
      </div>
    </div>
  );
}

function FinderView({ list, isTarget, googleLocation }: { list: Listing[]; isTarget: (n: string) => boolean; googleLocation: string | null }) {
  if (!list.length) return <Empty text="No Local Finder snapshot for this point." />;
  return (
    <div>
      <p className="border-b border-gray-200 px-3 pb-2 pt-3 text-sm font-extrabold">Places</p>
      <ul className="space-y-2 p-3">{list.map((l, i) => <Card key={'f' + i} l={l} isTarget={isTarget} />)}</ul>
      {googleLocation && <p className="mx-3 mb-3 rounded-xl bg-gray-100 p-3 text-[11.5px] text-gray-700">{googleLocation}</p>}
    </div>
  );
}

/** Display text of a copied AI Overview line: its link markers ("[1] (https://…)") are shown as sources instead. */
const cleanAi = (t: string) => t.replace(/,?\s*\[\d+\]\s*\([^)]*\)/g, '').replace(/\s*\(https?:[^)]*\)/g, '').replace(/\s+([.,])/g, '$1').trim();
const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
/** Shown when the evidence holds only the first part of an AI Overview, so a short answer is not taken for the whole. */
function AiCollapsedNote() {
  return (
    <p className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[12px] leading-relaxed text-amber-900">
      <span className="font-bold">Only the first part was captured.</span> Google showed this answer collapsed and it was not expanded on this run. Re-run the point to capture the full answer and its sources.
    </p>
  );
}

export function AiView({ ev, isTarget, target, targetKgmid }: { ev: Evidence; isTarget: (n: string) => boolean; target: string; targetKgmid?: string | null }) {
  const ai = ev.aiOverview;
  const copy = ev.aiCopy;
  const layout = ev.aiLayout;
  // With the scan's Google ID, an entry that links a Google listing is the business only if it
  // links that one (two offices with the same name differ); otherwise the name decides.
  const isMe = (b: { name: string; kgmid: string }) => (targetKgmid && b.kgmid ? b.kgmid === targetKgmid : isTarget(b.name));
  // An answer with cited sources: shown as Google lays it out, the answer first, then each source.
  if (layout && !(copy && copy.businesses.length)) {
    const name = target.trim().toLowerCase();
    const mentions = (t: string) => name.length > 2 && t.toLowerCase().includes(name);
    const named = layout.answer.some((a) => mentions(a.text)) || layout.sources.some((x) => mentions(x.title) || mentions(x.site) || mentions(x.snippet));
    return (
      <div className="space-y-4 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-extrabold text-violet-800">✦ AI Overview</p>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${named ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
            {named ? `${target} is named` : `${target} is not named`}
          </span>
        </div>
        <div className="space-y-2 rounded-xl bg-violet-50/60 p-3">
          {layout.answer.map((a, i) =>
            a.kind === 'h' ? (
              <p key={i} className="pt-1 text-[13px] font-bold text-gray-900">{a.text}</p>
            ) : (
              <p key={i} className={`text-[13.5px] leading-relaxed text-gray-900 ${mentions(a.text) ? 'rounded bg-emerald-100 px-1' : ''}`}>{a.text}</p>
            ),
          )}
        </div>
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">
            Sources Google cited ({layout.sources.length})
          </p>
          <ol className="space-y-2">
            {layout.sources.map((x, i) => {
              const me = mentions(x.title) || mentions(x.site) || mentions(x.snippet);
              return (
                <li key={i} className={`rounded-xl p-3 ${me ? 'border-2 border-emerald-600 bg-emerald-50' : 'border border-gray-200 bg-white'}`}>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-gray-800 px-1 text-[10px] font-extrabold text-white">{i + 1}</span>
                    <span className="min-w-0 truncate text-[12.5px] font-bold text-gray-900">{x.site}</span>
                    {x.date && <span className="shrink-0 text-[11px] text-gray-500">· {x.date}</span>}
                  </div>
                  <p className="mt-1 text-[13px] font-semibold leading-snug text-[#1a0dab]">{x.title}</p>
                  {x.snippet && <p className="mt-1 line-clamp-3 text-[12px] leading-snug text-gray-600">{x.snippet}</p>}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    );
  }
  if (copy && copy.businesses.length)
    return (
      <div className="space-y-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-extrabold text-violet-800">AI Overview</p>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${copy.verified ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {copy.verified ? 'Copied from Google · verified' : 'Copy not verified'}
          </span>
        </div>
        {(() => {
          // Where the tracked business sits in the AI's own list (1 = named first).
          const at = copy.businesses.findIndex(isMe);
          const byId = at >= 0 && Boolean(targetKgmid && copy.businesses[at].kgmid);
          return (
            <p className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${at >= 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-gray-100 text-gray-700'}`}>
              {at >= 0 ? `${target} is #${at + 1} of ${copy.businesses.length} businesses the AI named` : `${target} is not among the ${copy.businesses.length} businesses the AI named`}
              {byId && <span className="font-semibold"> · found by its Google ID</span>}
            </p>
          );
        })()}
        {ev.aiCollapsed && <AiCollapsedNote />}
        {(copy.blocks?.length ? copy.blocks : [...copy.intro.map((text) => ({ kind: 'text' as const, text })), ...copy.businesses.map((_, business) => ({ kind: 'business' as const, business }))]).map((blk, i) => {
          // The answer in the order Google wrote it: headings, paragraphs and bullets around the businesses.
          if (blk.kind !== 'business') {
            const text = cleanAi(blk.text);
            if (!text) return null;
            if (blk.kind === 'heading') return <p key={i} className="pt-1 text-[14px] font-extrabold text-gray-900">{text}</p>;
            if (blk.kind === 'bullet') return <p key={i} className="pl-3 text-[12.5px] leading-relaxed text-gray-700">• {text}</p>;
            return <p key={i} className="text-[13px] leading-relaxed text-gray-800">{text}</p>;
          }
          const b = copy.businesses[blk.business];
          if (!b) return null;
          const me = isMe(b);
          return (
              <div key={b.kgmid || 'unlinked-' + blk.business} className={`rounded-xl p-3 ${me ? 'border-2 border-emerald-600 bg-emerald-50' : 'border border-gray-200'}`}>
                <div className="flex items-center gap-2">
                  <span className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full text-[11px] font-extrabold ${me ? 'bg-emerald-600 text-white' : 'bg-violet-100 text-violet-800'}`}>{b.pos}</span>
                  {b.url ? (
                    <a href={b.url} target="_blank" rel="noopener noreferrer" className="text-[13.5px] font-bold text-[#1a0dab] underline-offset-2 hover:underline">{b.name}</a>
                  ) : (
                    // Named in the answer without a link to a Google listing.
                    <span className="text-[13.5px] font-bold text-gray-900">{b.name}</span>
                  )}
                </div>
                <div className="mt-1 text-xs text-gray-700">
                  {[b.rating ? b.rating + ' ★' + (b.reviews ? ' (' + b.reviews + ')' : '') : '', b.category ?? ''].filter(Boolean).join(' · ')}
                </div>
                {b.lines.map((l, i) => <div key={i} className="mt-1 text-[11.5px] leading-relaxed text-gray-600">{cleanAi(l)}</div>)}
                <div className="mt-1 font-mono text-[10px] text-gray-400">{b.kgmid ? 'Google ID ' + b.kgmid : 'Named without a linked Google listing'}</div>
              </div>
          );
        })}
        {(() => {
          // The sites the answer cites, each once, in the order they first appear.
          const sites = [...new Map(copy.citations.map((c) => [siteOf(c.url), c.url])).entries()].filter(([site]) => site);
          return sites.length ? (
            <div className="border-t border-gray-200 pt-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Sources cited</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {sites.map(([site, url]) => (
                  <li key={site}>
                    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block rounded-full border border-gray-300 px-2.5 py-1 text-[11px] font-medium text-[#1a0dab] hover:bg-gray-50">
                      {site}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null;
        })()}
      </div>
    );
  return (
    <div className="space-y-3 p-3">
      <p className="text-sm font-extrabold text-violet-800">AI Overview</p>
      {ev.aiCollapsed && <AiCollapsedNote />}
      {ai ? (
        <>
          {ai.paragraphs.map((t, i) => <p key={i} className="text-[13px] leading-relaxed text-gray-800">{t}</p>)}
          {ai.businesses.length > 0 && <ul className="space-y-2">{ai.businesses.map((l, i) => <Card key={'a' + i} l={l} isTarget={isTarget} />)}</ul>}
          {!!ai.related?.length && (
            <>
              <p className="pt-1 text-xs font-bold uppercase tracking-wide text-gray-500">Related results (not ranked in the AI’s list)</p>
              <ul className="space-y-2 opacity-80">{ai.related.map((l, i) => <Card key={'r' + i} l={l} isTarget={isTarget} />)}</ul>
            </>
          )}
        </>
      ) : (
        <p className="whitespace-pre-line text-[13px] leading-relaxed text-gray-800">{ev.resultsPage?.aiPreview}</p>
      )}
    </div>
  );
}

