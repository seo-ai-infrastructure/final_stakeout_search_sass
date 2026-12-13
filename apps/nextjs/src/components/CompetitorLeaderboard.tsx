// apps/nextjs/src/components/CompetitorLeaderboard.tsx
'use client';
import { leaderboardTarget } from '@stakeout/core/listingLabel';
import { pinAi, readByFlags } from '@stakeout/core/aiFlags';
import React, { useMemo, useState } from 'react';
import { Search, ArrowUpDown, Download, Sparkles } from 'lucide-react';
import type { GridPinData } from './GeoGridDashboard';
import { aiBusinesses } from '@/lib/marketInsights';
import { isGoogleSource } from '@stakeout/core/googleSource';
export interface CompetitorMarketStat {
  businessName: string;
  normalizedKey: string;
  isTarget: boolean;
  solv: number; // % of completed pins where rank is 1, 2, or 3
  arp: number; // Average rank across pins where business was found (1..20)
  atrp: number; // Average rank across ALL completed pins (unfound = 21)
  foundPinsCount: number; // Number of pins where business appeared in Top 20
  coveragePct: number; // % of completed pins where business appeared in Top 20
  top3Count: number; // Count of pins ranking 1–3
  rank4to10Count: number; // Count of pins ranking 4–10
  rank11to20Count: number; // Count of pins ranking 11–20
  unrankedCount: number; // Count of pins ranking 20+
  bestRank: number;
  // AI Overview / Ask Maps Citation Metrics
  aiCitedCount: number; // Number of pins where business/domain was cited in AI Overview / Ask Maps
  /** AI answers that name the business in their list of businesses: the AI panel's measure. */
  aiNamedCount: number;
  aiCitationSharePct: number; // % of all completed pins where business was cited in AI
  aiShareWhenTriggeredPct: number; // % of AI-triggered pins where business was cited
  pinRanks: Record<string, number>; // Map of pinId -> rank (1..20) for map re-projection
  aiCitedPinIds: Record<string, boolean>; // Map of pinId -> true if cited in AI on that pin
}
interface CompetitorLeaderboardProps {
  pins: GridPinData[];
  targetBusiness: string;
  /** normalizedKey of the competitor currently projected on the map. */
  activeProjectedBusiness?: string | null;
  onSelectCompetitorForMap?: (competitor: CompetitorMarketStat | null) => void;
  /** Each business's share of the grid's buying power (percent), keyed by its lower-cased name. */
  buyingPower?: Record<string, number | null>;
}
type SortField =
  | 'solv'
  | 'aiCitationSharePct'
  | 'atrp'
  | 'arp'
  | 'foundPinsCount'
  | 'top3Count';
function normalizeBizName(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}
export function CompetitorLeaderboard({
  pins,
  targetBusiness,
  activeProjectedBusiness,
  onSelectCompetitorForMap,
  buyingPower,
}: CompetitorLeaderboardProps) {
  const [showAll, setShowAll] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('solv');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const completedPins = useMemo(
    () => pins.filter((p) => p.status === 'COMPLETED'),
    [pins],
  );
  const totalAiTriggeredPins = useMemo(
    () => completedPins.filter((p) => p.hasAiOverview).length,
    [completedPins],
  );
  // Aggregate organic Top 20 rankings + AI Overview / Ask Maps citations across all 121 XML dumps
  const leaderboard = useMemo<CompetitorMarketStat[]>(() => {
    const totalCompleted = completedPins.length;
    if (totalCompleted === 0) return [];
    const normalizedTarget = normalizeBizName(targetBusiness);
    const exactPresent = completedPins.some((pin) => Array.isArray(pin.topCompetitors) &&
      pin.topCompetitors.some((name) => typeof name === 'string' && normalizeBizName(name) === normalizedTarget));
    const map = new Map<
      string,
      {
        displayName: string;
        isTarget: boolean;
        ranksSumFound: number;
        foundCount: number;
        top3: number;
        r4to10: number;
        r11to20: number;
        bestRank: number;
        aiCitedCount: number;
        pinRanks: Record<string, number>;
        aiCitedPinIds: Record<string, boolean>;
      }
    >();
    function getOrCreateEntry(rawName: string) {
      const norm = normalizeBizName(rawName);
      let entry = map.get(norm);
      if (!entry) {
        const matchesTarget = leaderboardTarget(norm, normalizedTarget, exactPresent);
        entry = {
          displayName: rawName.trim(),
          isTarget: matchesTarget,
          ranksSumFound: 0,
          foundCount: 0,
          top3: 0,
          r4to10: 0,
          r11to20: 0,
          bestRank: 21,
          aiCitedCount: 0,
          pinRanks: {},
          aiCitedPinIds: {},
        };
        map.set(norm, entry);
      }
      return { norm, entry };
    }
    getOrCreateEntry(targetBusiness);
    // Pass 1: Collect Organic / Local Pack Top 20 Rankings per Pin
    for (const pin of completedPins) {
      const list = Array.isArray(pin.topCompetitors) ? pin.topCompetitors : [];
      const seenInThisPin = new Set<string>();
      list.slice(0, 20).forEach((rawName, idx) => {
        if (!rawName || typeof rawName !== 'string') return;
        const { norm, entry } = getOrCreateEntry(rawName);
        if (!norm || seenInThisPin.has(norm)) return;
        seenInThisPin.add(norm);
        const rank = idx + 1;
        entry.ranksSumFound += rank;
        entry.foundCount += 1;
        entry.pinRanks[pin.id] = rank;
        if (rank < entry.bestRank) entry.bestRank = rank;
        if (rank <= 3) entry.top3 += 1;
        else if (rank <= 10) entry.r4to10 += 1;
        else entry.r11to20 += 1;
      });
    }
    // Pass 2: Attribute AI Overview & Ask Maps Citations across all Pins
    for (const pin of completedPins) {
      if (!pin.hasAiOverview) continue;
      const citedOnThisPin = new Set<string>();
      const rawCitations = Array.isArray(pin.aiCitations)
        ? pin.aiCitations
        : [];
      const aioTextLower = String(pin.aiOverviewText ?? '').toLowerCase();
      // 2A. Match explicit AI citation pills against known businesses or create AI-cited entities
      for (const rawCite of rawCitations) {
        if (!rawCite || typeof rawCite !== 'string' || isGoogleSource(rawCite)) continue;
        const normCite = normalizeBizName(rawCite);
        if (!normCite || normCite.length < 3) continue;
        let matchedKnownKey: string | null = null;
        for (const [knownKey] of map.entries()) {
          if (
            knownKey === normCite ||
            (knownKey.length >= 4 && normCite.includes(knownKey)) ||
            (normCite.length >= 4 && knownKey.includes(normCite))
          ) {
            matchedKnownKey = knownKey;
            break;
          }
        }
        if (matchedKnownKey) {
          citedOnThisPin.add(matchedKnownKey);
        } else {
          // Standalone domain or entity cited in AI Overview
          const { norm } = getOrCreateEntry(rawCite);
          citedOnThisPin.add(norm);
        }
      }
      // 2B. Check if any known competitor business name is mentioned inside the AI Overview body text.
      // The tracked business itself counts by its four flags when the overview was read with them.
      const ai = pinAi(pin);
      if (aioTextLower.length > 0) {
        for (const [knownKey, entry] of map.entries()) {
          if (entry.isTarget && readByFlags(ai)) continue;
          if (knownKey.length >= 4 && aioTextLower.includes(knownKey)) {
            citedOnThisPin.add(knownKey);
          } else if (entry.isTarget && ai.visible === true) {
            citedOnThisPin.add(knownKey);
          }
        }
      }
      if (readByFlags(ai))
        for (const [knownKey, entry] of map.entries()) {
          if (entry.isTarget) {
            if (ai.visible === true) citedOnThisPin.add(knownKey);
            else citedOnThisPin.delete(knownKey);
          }
        }
      // Record AI citation credit for this pin
      for (const normKey of citedOnThisPin) {
        const entry = map.get(normKey);
        if (entry && !entry.aiCitedPinIds[pin.id]) {
          entry.aiCitedCount += 1;
          entry.aiCitedPinIds[pin.id] = true;
        }
      }
    }
    // How many AI answers name each business in their list (what the AI panel counts). Matched
    // loosely, since the AI writes a name slightly differently ("Co." for "Co").
    const loose = (v: string) => v.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
    const namedIn = new Map<string, number>();
    for (const row of aiBusinesses(completedPins, targetBusiness).rows) namedIn.set(loose(row.name), row.points);
    // The target also counts an answer that plainly names it but was captured without its list.
    const targetNamed = completedPins.filter((p) => p.hasAiOverview && pinAi(p).visible === true).length;
    // Pass 3: Compute Final Ratios
    const stats: CompetitorMarketStat[] = [];
    for (const [normKey, item] of map.entries()) {
      const unrankedCount = Math.max(0, totalCompleted - item.foundCount);
      const totalRankSumAllPins = item.ranksSumFound + unrankedCount * 21;
      const arp =
        item.foundCount > 0 ? item.ranksSumFound / item.foundCount : 21;
      const atrp = totalRankSumAllPins / totalCompleted;
      const solv = (item.top3 / totalCompleted) * 100;
      const coveragePct = (item.foundCount / totalCompleted) * 100;
      const aiCitationSharePct = (item.aiCitedCount / totalCompleted) * 100;
      const aiShareWhenTriggeredPct =
        totalAiTriggeredPins > 0
          ? (item.aiCitedCount / totalAiTriggeredPins) * 100
          : 0;
      stats.push({
        businessName: item.displayName,
        normalizedKey: normKey,
        isTarget: item.isTarget,
        solv: Number(solv.toFixed(1)),
        arp: Number(arp.toFixed(2)),
        atrp: Number(atrp.toFixed(2)),
        foundPinsCount: item.foundCount,
        coveragePct: Number(coveragePct.toFixed(1)),
        top3Count: item.top3,
        rank4to10Count: item.r4to10,
        rank11to20Count: item.r11to20,
        unrankedCount,
        bestRank: item.bestRank,
        aiCitedCount: item.aiCitedCount,
        aiNamedCount: Math.min(totalAiTriggeredPins, Math.max(namedIn.get(loose(item.displayName)) ?? 0, item.isTarget ? targetNamed : 0)),
        aiCitationSharePct: Number(aiCitationSharePct.toFixed(1)),
        aiShareWhenTriggeredPct: Number(aiShareWhenTriggeredPct.toFixed(1)),
        pinRanks: item.pinRanks,
        aiCitedPinIds: item.aiCitedPinIds,
      });
    }
    return stats.sort((a, b) => {
      // Top-3 share, then average rank across every point, then name: the same rule the AI panel
      // uses to compare a business's local place with its place in the AI's list.
      if (b.solv !== a.solv) return b.solv - a.solv;
      if (a.atrp !== b.atrp) return a.atrp - b.atrp;
      return a.businessName.localeCompare(b.businessName);
    });
  }, [completedPins, totalAiTriggeredPins, targetBusiness]);
  const filteredAndSorted = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const list = q
      ? leaderboard.filter((c) => c.businessName.toLowerCase().includes(q))
      : [...leaderboard];
    list.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'solv') diff = a.solv - b.solv;
      else if (sortBy === 'aiCitationSharePct')
        // The AI column sorts by what it shows first: answers that name the business, then any mention.
        diff = a.aiNamedCount - b.aiNamedCount || a.aiCitedCount - b.aiCitedCount;
      else if (sortBy === 'atrp')
        diff = b.atrp - a.atrp; // Lower ATRP is better
      else if (sortBy === 'arp')
        diff = b.arp - a.arp; // Lower ARP is better
      else if (sortBy === 'foundPinsCount')
        diff = a.foundPinsCount - b.foundPinsCount;
      else if (sortBy === 'top3Count') diff = a.top3Count - b.top3Count;
      return sortDesc ? -diff : diff;
    });
    return list;
  }, [leaderboard, searchFilter, sortBy, sortDesc]);
  function handleSort(field: SortField) {
    if (sortBy === field) {
      setSortDesc((prev) => !prev);
    } else {
      setSortBy(field);
      setSortDesc(true);
    }
  }
  function handleExportCsv() {
    const headers = [
      'Market Rank',
      'Business / Entity Name',
      'Is Target',
      'SoLV (%)',
      'AI Citation Share (%)',
      'AI Cited Pins',
      'AI Share When Triggered (%)',
      'ATRP',
      'ARP',
      'Top 3 Pins',
      'Rank 4-10 Pins',
      'Rank 11-20 Pins',
      'Unranked (20+) Pins',
      'Grid Presence (%)',
    ];
    const rows = filteredAndSorted.map((c, idx) => [
      idx + 1,
      `"${(/^[=+@\-\t\r]/.test(c.businessName) ? "'" : '') + c.businessName.replace(/"/g, '""')}"`,
      c.isTarget ? 'YES' : 'NO',
      c.solv,
      c.aiCitationSharePct,
      c.aiCitedCount,
      c.aiShareWhenTriggeredPct,
      c.atrp,
      c.arp,
      c.top3Count,
      c.rank4to10Count,
      c.rank11to20Count,
      c.unrankedCount,
      c.coveragePct,
    ]);
    const csvContent = [
      headers.join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\n');
    const link = document.createElement('a');
    const url = URL.createObjectURL(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
    );
    link.href = url;
    link.setAttribute('download', 'competitor_share_of_local_voice.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (completedPins.length === 0) {
    return (
      <div className="flex h-64 w-full items-center justify-center rounded-xl border border-slate-800 bg-slate-900/60">
        Waiting for completed points to calculate market-wide Share of Local
        Voice & AI Citation Share...
      </div>
    );
  }
  // The top 10 (and always the tracked business) until "Show all"; a filter shows every match.
  const visible = showAll || searchFilter ? filteredAndSorted : filteredAndSorted.filter((c, i) => i < 10 || c.isTarget);
  // The AI column only appears when an AI Overview showed at some point: otherwise every row would read zero.
  const showAi = totalAiTriggeredPins > 0;
  return (
    <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 text-slate-100">
      {/* Top Action & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-900/80 px-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="competitor-leaderboard" className="scroll-mt-6 text-sm font-bold text-white">Competitor leaderboard</h2>
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-emerald-400 border">
              {leaderboard.length} businesses
            </span>
            {totalAiTriggeredPins > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/15 px-2.5 py-0.5 text-xs">
                <Sparkles className="h-3 w-3 text-purple-400" />
                AI Triggered on {totalAiTriggeredPins}/{completedPins.length}{' '}
                Pins
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Select a business to see its ranks on the map, across {completedPins.length} completed points.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {activeProjectedBusiness && onSelectCompetitorForMap && (
            <button
              type="button"
              onClick={() => onSelectCompetitorForMap(null)}
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2"
            >
              Reset Map to Target Business
            </button>
          )}
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              placeholder="Filter business or domain..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="w-60 rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            Export CSV
          </button>
        </div>
      </div>
      {/* Leaderboard Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left text-xs">
          <thead className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
            <tr>
              <th className="w-12 py-3 pl-5 pr-2">#</th>
              <th className="px-3 py-3">Business</th>
              <th className="px-3 py-3">
                <button type="button" onClick={() => handleSort('solv')} className="inline-flex items-center gap-1 hover:text-white">
                  Top 3 at <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-3 py-3">Buying power</th>
              <th className="px-3 py-3">
                <button type="button" onClick={() => handleSort('arp')} className="inline-flex items-center gap-1 hover:text-white">
                  Avg rank <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-3 py-3">
                <button type="button" onClick={() => handleSort('foundPinsCount')} className="inline-flex items-center gap-1 hover:text-white">
                  Found at <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="w-44 px-3 py-3">Rank spread</th>
              {showAi && (
                <th className="px-3 py-3">
                  <button type="button" onClick={() => handleSort('aiCitationSharePct')} className="inline-flex items-center gap-1 text-violet-300 hover:text-violet-200">
                    <Sparkles className="h-3 w-3" /> Named by the AI <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {visible.map((comp) => {
              const total = completedPins.length;
              const pTop3 = (comp.top3Count / total) * 100;
              const p4to10 = (comp.rank4to10Count / total) * 100;
              const p11to20 = (comp.rank11to20Count / total) * 100;
              const isProjected = activeProjectedBusiness === comp.normalizedKey;
              const bp = buyingPower?.[comp.normalizedKey];
              // The row is the control: it puts this business's ranks on the map (again, or the tracked business, puts the map back).
              const toggle = () => onSelectCompetitorForMap?.(isProjected || comp.isTarget ? null : comp);
              return (
                <tr
                  key={comp.normalizedKey}
                  onClick={toggle}
                  className={`cursor-pointer transition-colors ${
                    isProjected ? 'bg-amber-400/10 hover:bg-amber-400/15' : comp.isTarget ? 'bg-emerald-500/10 hover:bg-emerald-500/15' : 'hover:bg-slate-800/60'
                  }`}
                >
                  <td className="py-3 pl-5 pr-2 font-mono font-bold text-slate-400">{filteredAndSorted.indexOf(comp) + 1}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={isProjected}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle();
                        }}
                        className={'max-w-[240px] truncate text-left text-[13px] xl:max-w-[440px] ' + (comp.isTarget ? 'font-bold text-emerald-300' : 'font-medium text-white hover:underline')}
                      >
                        {comp.businessName}
                      </button>
                      {comp.isTarget && <span className="rounded bg-emerald-400 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-slate-950">You</span>}
                      {isProjected && !comp.isTarget && <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-slate-950">On the map</span>}
                      {comp.foundPinsCount === 0 && comp.aiCitedCount > 0 && <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200">AI source only</span>}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="text-slate-200">
                      {comp.top3Count} of {total} · <span className="font-bold">{comp.solv.toFixed(0)}%</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded bg-slate-800">
                      <div className={'h-1.5 rounded ' + (comp.isTarget ? 'bg-emerald-400' : 'bg-slate-400')} style={{ width: `${Math.min(100, comp.solv)}%` }} />
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    {bp == null ? (
                      <span className="text-slate-500">—</span>
                    ) : (
                      <>
                        <div className="text-slate-200">{Math.round(bp)}%</div>
                        <div className="mt-1 h-1.5 rounded bg-slate-800">
                          <div className="h-1.5 rounded bg-sky-400" style={{ width: `${Math.min(100, bp)}%` }} />
                        </div>
                      </>
                    )}
                  </td>
                  <td className="px-3 py-3 text-sm font-semibold text-slate-100">{comp.foundPinsCount > 0 ? comp.arp.toFixed(1) : '—'}</td>
                  <td className="px-3 py-3">
                    <div className="text-slate-200">
                      {comp.foundPinsCount} of {total}
                    </div>
                    <div className="text-[11px] text-slate-500">{comp.foundPinsCount > 0 ? `best #${comp.bestRank}` : 'not in the results'}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div
                      className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800"
                      role="img"
                      aria-label={`Top 3 at ${comp.top3Count} points, ranks 4 to 10 at ${comp.rank4to10Count}, lower at ${comp.rank11to20Count}, not found at ${comp.unrankedCount}`}
                    >
                      <div style={{ width: `${pTop3}%` }} className="bg-emerald-500" />
                      <div style={{ width: `${p4to10}%` }} className="bg-amber-400" />
                      <div style={{ width: `${p11to20}%` }} className="bg-orange-500" />
                    </div>
                  </td>
                  {showAi && (
                    <td className="px-3 py-3">
                      {comp.aiCitedCount > 0 || comp.aiNamedCount > 0 ? (
                        <>
                          {/* Of the points where an AI Overview appeared, not of the whole grid: the answers that
                              name the business in their list. A business can also appear only as a source (its
                              website cited), which is a mention, not a recommendation. */}
                          <div className={'font-bold ' + (comp.aiNamedCount > 0 ? 'text-violet-300' : 'text-slate-400')}>
                            {((100 * comp.aiNamedCount) / Math.max(1, totalAiTriggeredPins)).toFixed(0)}%
                          </div>
                          <div className="text-[11px] text-slate-400">
                            named in {comp.aiNamedCount} of {totalAiTriggeredPins} AI answers
                          </div>
                          {comp.aiCitedCount > comp.aiNamedCount && (
                            <div className="text-[10px] text-slate-500">named or cited as a source in {comp.aiCitedCount}</div>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-5 py-3">
        <div className="flex flex-wrap gap-4 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />top 3</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />#4–10</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-orange-500" />#11 and lower</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-slate-500 bg-slate-800" />not found</span>
        </div>
        {filteredAndSorted.length > 10 && !searchFilter && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800">
            {showAll ? 'Show the top 10' : `Show all ${filteredAndSorted.length} businesses`}
          </button>
        )}
      </div>
    </div>
  );
}
