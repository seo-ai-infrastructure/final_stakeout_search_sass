/**
 * One saved point read again from its own stored files with the reader as it is now, and what that
 * corrects (repairSaved.ts writes it). Only gaps are filled: a business the reader used to skip, a map
 * pack it did not know, an AI Overview it could not read. A list that comes out in another order, or
 * without a name that was saved, is left as saved. Pure: no I/O.
 */
import { presenceVisible, type AiPresenceData } from '@stakeout/core/aiFlags';
import { aiPresence, buildAioCapture, captureDigest, noPageRead, NOT_WATCHED, type AioCaptureResult } from '@stakeout/core/aioCapture';
import { readScreenAnswer } from '@stakeout/core/aioScreen';
import { isGoogleSource } from '@stakeout/core/googleSource';
import { listingLabel } from '@stakeout/core/listingLabel';
import { businessKey } from '@stakeout/core/locations';
import { buildPinInsights, type PinInsights } from '@stakeout/core/pinInsights';
import { cardsBeforeExpansion, isLocalFinder, rankWithoutFinder, readResultsPage, uiLabels } from '@stakeout/core/serpEvidence';
import { parseWebResults } from './xmlParser';

export type SavedScan = { keyword: string; target: string; kgmid: string | null; placeId: string | null; domain: string | null; tracksAi: boolean };
export type SavedPoint = {
  id: string; scanId: string; rankFound: number | null; topCompetitors: unknown; insights: unknown; proxyMeta: unknown;
  hasAiOverview: boolean; targetCitedInAi: boolean; aiCitations: unknown; aiOverviewText: string | null; dumpsTarUrl: string | null;
};
type Meta = Record<string, unknown> & {
  finderShown?: boolean; rankFrom?: string; aiPosition?: number | null; localPack?: Record<string, unknown>;
  aioSources?: Record<string, unknown> & { capture?: Record<string, unknown> & { key?: unknown } };
};
export type Reread = {
  what: ('lists' | 'ranks' | 'packs' | 'answers' | 'differs')[];
  data: { rankFound?: number | null; topCompetitors?: string[]; insights?: PinInsights; targetCitedInAi?: boolean; aiCitations?: string[]; proxyMeta: Meta };
  capture: { key: string; result: AioCaptureResult } | null;
};

const namesOf = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Whether the saved names stand in this list in the order they were saved, with nothing lost: others can only have come between them. */
export function onlyAdds(saved: string[], list: string[]): boolean {
  let at = 0;
  for (const n of list) if (at < saved.length && businessKey(n) === businessKey(saved[at])) at++;
  return at === saved.length;
}

/** The names a point was saved with, in plain letters. */
export function plainNames(top: unknown, insights: unknown): { list: string[]; insights: PinInsights | null } {
  const ins = insights as PinInsights | null;
  const plain = <T extends { name: string }>(l: T[]) => l.map((x) => ({ ...x, name: listingLabel(x.name) }));
  return {
    list: namesOf(top).map(listingLabel),
    insights: ins && Array.isArray(ins.finder) ? { ...ins, finder: plain(ins.finder), ...(Array.isArray(ins.ads) ? { ads: plain(ins.ads) } : {}) } : ins,
  };
}

export function reread(p: SavedPoint, scan: SavedScan, files: Map<string, Buffer>, opts: { flagsLive: boolean }): Reread {
  const file = (name: string) => {
    for (const [path, data] of files) if (path === name || path.endsWith('/' + name)) return data.toString('utf8');
    return null;
  };
  const serp = file('serp.xml'), final = file('final.xml');
  let meta: Meta = { ...((p.proxyMeta as Meta | null) ?? {}) };
  const saved = plainNames(p.topCompetitors, p.insights);
  let list = saved.list, rank = p.rankFound, insights = saved.insights;
  const what: Reread['what'] = [], was: Record<string, unknown> = {};

  if (meta.finderShown !== false) {
    // The full list: whoever was skipped goes back in. The listing that was ranked keeps being the one
    // ranked, at its real place; one that was "not found" is looked for by the rules as they are now.
    const now = final && isLocalFinder(final) ? parseWebResults(final, [], [], scan.target, scan.kgmid) : null;
    if (now?.orderedBusinesses.length) {
      if (!onlyAdds(list, now.orderedBusinesses)) what.push('differs');
      else {
        if (now.orderedBusinesses.length > list.length) {
          what.push('lists');
          const ranked = rank === null ? null : list[rank - 1];
          list = now.orderedBusinesses;
          rank = ranked === null ? now.targetRank : list.findIndex((n) => businessKey(n) === businessKey(ranked)) + 1 || now.targetRank;
          if (now.finderPage) meta.localPack = { ...meta.localPack, page: now.finderPage };
        } else if (rank === null) rank = now.targetRank;
        const read = buildPinInsights({ serp, finder: final, target: scan.target, targetKgmid: scan.kgmid });
        const at = read.finder.findIndex((l) => !l.ad && l.pos !== null && l.pos === rank);
        if (insights)
          insights = {
            ...insights, finder: read.finder, ads: read.ads,
            you: at < 0 ? { pos: null, miles: null } : { pos: rank, miles: read.finder[at].miles },
            adsAboveYou: at < 0 ? null : read.finder.slice(0, at).filter((l) => l.ad).length,
          };
      }
    }
  } else if (meta.rankFrom !== 'map_pack') {
    // No full list was opened. A map pack on the page is the local answer, whatever was saved in its place.
    const now = rankWithoutFinder([serp, final], [], scan.target, null, scan.kgmid);
    if (now.from === 'map_pack') {
      what.push('packs');
      const more = [serp, final].some((x) => Boolean(x && readResultsPage(x).packMore));
      meta.localPack = { ...meta.localPack, onPage: true, moreButton: more, opened: false };
      if (now.rank === null && more) {
        // Not among its three, and Google offered the rest: the rank is not known (never "not found").
        // The page is marked as read in part; the names it was saved with stay.
        meta.localPack.page = { organicCount: now.list.length, hasNextPage: true };
        meta.packNames = now.list;
        rank = null;
      } else {
        was.rankFrom = meta.rankFrom ?? null;
        if (meta.aiPosition !== undefined) was.aiPosition = meta.aiPosition;
        const { aiPosition: _place, ...rest } = meta;
        void _place;
        meta = { ...rest, rankFrom: 'map_pack', rankSource: 'local_pack_top3' };
        rank = now.rank;
        list = now.list;
      }
    }
  }

  // An AI Overview nothing could read: from the page as the phone saved it, when it was open to its end.
  let capture: Reread['capture'] = null, presence: AiPresenceData | null = null;
  if (scan.tracksAi && p.hasAiOverview && insights?.ai?.presence?.status === 'unparsed') {
    const shots = [...files].filter(([path]) => /(^|\/)aio_[^/]*\.xml$/.test(path)).map(([, data]) => data.toString('utf8'));
    const pages = [...(serp ? [serp] : []), ...shots.reverse()];
    const screen = pages.map((x) => readScreenAnswer(x)).find((x) => x?.whole) ?? null;
    if (screen) {
      const result = buildAioCapture(noPageRead(scan.keyword), {
        keyword: scan.keyword,
        targetDomain: scan.domain,
        targetBusinessId: scan.kgmid,
        targetPlaceId: scan.placeId,
        overviewText: p.aiOverviewText,
        targetName: scan.target,
        mapPackRank: rank,
        copy: file('aio_copy.txt'),
        copyCheck: pages.flatMap((x) => uiLabels(x).map((l) => l.label)),
        overviewOnScreen: true,
        shownBeforeExpansion: cardsBeforeExpansion(file('aio_initial.xml') ?? serp),
        screenCards: meta.finderShown === false && meta.rankFrom === 'ai_overview_list' && list.length ? list : null,
        screen,
        telemetry: NOT_WATCHED,
        scanPointId: p.id,
      });
      const read = aiPresence(result);
      const folder = /^(?:https:\/\/[^/]+\/)?(scans\/[^/]+\/.+)\/[^/]+$/.exec(p.dumpsTarUrl ?? '')?.[1];
      const known = meta.aioSources?.capture?.key;
      const key = typeof known === 'string' && known.startsWith('scans/' + p.scanId + '/') ? known : folder ? folder + '/aio-capture.json.gz' : null;
      if (read.status === 'parsed' && key) {
        presence = read;
        capture = { key, result };
        what.push('answers');
        was.presence = 'unparsed';
        meta.aioSources = { status: 'not_watched', ...meta.aioSources, capture: { key, ...captureDigest(result) } };
        insights = { ...insights, ai: { ...insights.ai, presence: read } };
      }
    }
  }

  const data: Reread['data'] = { proxyMeta: meta };
  if (rank !== p.rankFound) {
    was.rank = p.rankFound;
    data.rankFound = rank;
    what.push('ranks');
  }
  if (what.includes('lists') || (what.includes('packs') && meta.rankFrom === 'map_pack')) was.list = saved.list;
  if (JSON.stringify(list) !== JSON.stringify(p.topCompetitors ?? [])) data.topCompetitors = list;
  if (insights && JSON.stringify(insights) !== JSON.stringify(p.insights)) data.insights = insights;
  // As a point is saved: once the four flags are on for customers, "in the AI Overview" and the
  // websites it cited come from them.
  if (presence && opts.flagsLive) {
    const visible = presenceVisible(presence);
    const sites = presence.citedSites.filter((c) => !isGoogleSource(c));
    if (visible !== p.targetCitedInAi) was.cited = p.targetCitedInAi;
    if (JSON.stringify(sites) !== JSON.stringify(p.aiCitations ?? [])) was.citations = p.aiCitations ?? null;
    data.targetCitedInAi = visible;
    data.aiCitations = sites;
  }
  meta.repaired = { v: 1, at: new Date().toISOString(), ...(what.includes('differs') ? { differs: true } : {}), ...(Object.keys(was).length ? { was } : {}) };
  return { what, data, capture };
}
