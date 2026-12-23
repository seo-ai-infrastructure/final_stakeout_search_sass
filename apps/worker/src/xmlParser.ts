import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { businessKey, findBusiness, plainLetters, sameBusinessName as sameName } from '@stakeout/core/locations';
import { US_STATE_NAMES } from '@stakeout/core/proxySeller';
import { answerAloneWords, compactLocalFinder, otherSearch, splitGoogleFooter, uiLabels, unletteredName, unratedCard } from '@stakeout/core/serpEvidence';

type Node = { node?: Node[]; [attribute: string]: unknown };
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  isArray: (tag) => tag === 'node',
  processEntities: true,
});
/**
 * A label's text. The phone writes letters outside the basic set (the decorative
 * ones some shops write their Google name in, and emoji) as number codes, one per letter, which the XML
 * parser leaves alone: read as they stand, a 24-letter name was over 200 characters long, so the
 * shop was dropped from the list and everyone under it ranked one place too high. The decorative
 * letters are kept as plain ones.
 */
const label = (n: Node) =>
  plainLetters(
    String(n.text || n['content-desc'] || '')
      .replace(/&#(\d{3,7});/g, (code, d) => (+d > 127 && +d <= 0x10ffff ? String.fromCodePoint(+d) : code)),
  ).trim();
const rid = (n: Node) =>
  String(n['resource-id'] ?? '')
    .split('/')
    .pop() ?? '';
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/**
 * The same business by name: the exact name, or the name without what a customer rarely types the
 * way Google shows it (core/locations.ts): the company ending, "&" for "and", punctuation, and a
 * descriptor after the name. "D & M Master Electric" is "D & M Master Electric L.L.C.";
 * "local contractors marketing" is "Local Contractors Marketing - Marketing Agency".
 */
export const sameBusinessName = (a: string, b: string) => normalize(a) === normalize(b) || sameName(a, b);
function walk(n: Node): Node[] {
  return [n, ...(n.node ?? []).flatMap(walk)];
}
function trees(xml: string): Node[] {
  if (
    xml.length > 4000000 ||
    /<!DOCTYPE/i.test(xml) ||
    XMLValidator.validate(xml) !== true
  )
    throw new Error('INVALID_UI_XML');
  const roots = parser.parse(xml)?.hierarchy?.node;
  if (!Array.isArray(roots) || !roots.length) throw new Error('EMPTY_UI_XML');
  return roots;
}
const aiTitle =
  /^(AI Overview|Ask Maps|AI-organized results|Generative AI)(?:$|[ :·])/i;
const aiResource =
  /^(ai_overview|aio_panel|ask_maps_answer|generative_answer)(?:_container)?$/i;
const placeTitle =
  /^(?:place_name|place_title|business_name|result_title|place_result_title|poi_name|search_result_title|section_result_title)$/i;
const rating = /\b[0-5][.,]\d\s*(?:stars?|\(\s*[\d,.]+\s*\)|out of 5)/i;
function aiPanels(n: Node): Node[] {
  if (aiResource.test(rid(n))) return [n];
  const children = n.node ?? [];
  const nested = children.flatMap(aiPanels);
  if (nested.length) return nested;
  if (
    children.some((c) => aiTitle.test(label(c))) &&
    children.length > 1 &&
    !walk(n).some((c) => placeTitle.test(rid(c)))
  )
    return [n];
  return [];
}
/**
 * The native Google Maps results list (2026): each result card is a direct child of the list
 * (resource-id search_list_layout), its business name is the element with resource-id "title",
 * and an ad carries a "Sponsored" label in the same card ("Google Verified" ads are Local
 * Services Ads). Off-screen cards are not in a native snapshot, so every screen is read.
 * Returns null when the screen has no results list.
 */
function mapsListCards(root: Node): { name: string; ad: boolean; kind: 'sponsored' | 'local_services' }[] | null {
  const list = walk(root).find((n) => rid(n) === 'search_list_layout');
  if (!list) return null;
  const cards: { name: string; ad: boolean; kind: 'sponsored' | 'local_services' }[] = [];
  for (const card of list.node ?? []) {
    const nodes = walk(card);
    const title = nodes.find((n) => rid(n) === 'title' && label(n));
    if (!title) continue;
    const ad = nodes.some((n) => /^sponsored$/i.test(label(n)));
    cards.push({ name: label(title), ad, kind: nodes.some((n) => /^google verified$/i.test(label(n))) ? 'local_services' : 'sponsored' });
  }
  return cards;
}

/** The recovery runner must prove the keyword and list belong to the same screen. */
export function verifiedMapsSearch(xml: string, keyword: string): boolean {
  const key = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  return !!key(keyword) && trees(xml).some((root) => {
    const list = mapsListCards(root);
    return !!list?.length && walk(root).some((node) =>
      rid(node) === 'search_omnibox_text_box' && node.package === 'com.google.android.apps.maps' &&
      [node.text, node['content-desc']].some((value) => typeof value === 'string' && key(value) === key(keyword)));
  });
}

/** A short list is complete only when successive scrolls reached its bottom. */
export function recoveryListCovered(scroll: string[], names: string[]): boolean {
  if (scroll.length < 16 || !names.length) return false;
  if (names.length >= 12) return true;
  const last = scroll.slice(-3).map((xml) => trees(xml).flatMap((root) => {
    const list = walk(root).find((node) => rid(node) === 'search_list_layout');
    return list ? walk(list).filter((n) => rid(n) === 'title' && label(n) && n.bounds)
      .map((n) => [label(n), n.bounds]) : [];
  }));
  return last[0].length > 0 && last.every((cards) => JSON.stringify(cards) === JSON.stringify(last[0]));
}

export function parsePinXmlBundle(
  scroll: string[],
  ai: string[],
  target: string,
  /** The scan's Google ID for the listing, when it was made for one (see findBusiness). */
  listingId?: string | null,
) {
  if (!scroll.length) throw new Error('NO_RESULT_DUMPS');
  const names: string[] = [],
    /** The screen each name was first on. */
    seenOn: number[] = [],
    seen = new Set<string>(),
    ads: { name: string; kind: 'sponsored' | 'local_services'; position: number }[] = [];
  let hasAiOverview = false,
    noResults = false,
    mapsList = false;
  scroll.forEach((xml, index) => {
    for (const root of trees(xml)) {
      const cards = mapsListCards(root);
      if (cards) {
        mapsList = true;
        for (const c of cards) {
          if (c.ad) {
            if (!ads.some((a) => normalize(a.name) === normalize(c.name)))
              ads.push({ name: c.name, kind: c.kind, position: names.length + ads.length + 1 });
          } else if (!seen.has(normalize(c.name)) && names.length < 20) {
            seen.add(normalize(c.name));
            names.push(c.name);
            seenOn.push(index);
          }
        }
      }
      const panels = new Set(aiPanels(root).flatMap(walk));
      for (const node of walk(root)) {
        const text = label(node);
        if (/unusual traffic|not a robot|verify you are human/i.test(text))
          throw new Error('FLAG_CAPTCHA_DETECTED');
        if (
          /no (places|results|matches) found|couldn.t find any results/i.test(
            text,
          )
        )
          noResults = true;
        if (panels.has(node) || cards) continue;
        let name = placeTitle.test(rid(node)) ? text : '';
        const imageCard = String(node['content-desc'] ?? '');
        if (!name && rating.test(imageCard))
          name = imageCard
            .split(/,?\s*\b[0-5][.,]\d\s*(?:stars?|\(|out of 5)/i)[0]
            .replace(/[,·\s]+$/, '');
        if (
          !name ||
          name.length > 180 ||
          /^(sponsored|ad)\b/i.test(name) ||
          seen.has(normalize(name)) ||
          names.length >= 20
        )
          continue;
        seen.add(normalize(name));
        names.push(name);
        seenOn.push(index);
      }
    }
  });
  const aiResult = parseAiPanels(ai, target);
  hasAiOverview = aiResult.hasAiOverview;
  // A recognised Maps results list is a result even when only ads were on screen.
  if (!names.length && !noResults && !hasAiOverview && !(mapsList && ads.length))
    throw new Error('UNRECOGNIZED_RESULT_LAYOUT');
  const rank = findBusiness(names, target, listingId, sameBusinessName);
  return {
    orderedBusinesses: names,
    targetRank: rank < 0 ? null : rank + 1,
    matchedDumpIndex: rank < 0 ? null : seenOn[rank],
    ads,
    ...aiResult,
  };
}

/** AI answer text and sources from the AI-panel dumps, scoped to the panel itself. */
function parseAiPanels(ai: string[], target: string) {
  const citations = new Set<string>(),
    texts = new Set<string>();
  let hasAiOverview = false;
  for (const xml of ai) {
    let titled = false;
    for (const root of trees(xml)) {
      for (const panel of aiPanels(root)) {
        hasAiOverview = titled = true;
        for (const node of walk(panel)) {
          const text = label(node);
          if (!text || aiTitle.test(text) || /^show more$/i.test(text))
            continue;
          texts.add(text);
          if (
            /citation|source_(?:name|title|link)|attribution/i.test(
              rid(node),
            ) ||
            /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(text)
          )
            citations.add(text);
        }
      }
    }
    // Google opened the answer over the whole screen, on a page without the title a panel is known by.
    if (!titled)
      for (const text of answerAloneWords(xml)) {
        hasAiOverview = true;
        texts.add(text);
        if (/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(text)) citations.add(text);
      }
  }
  const aiOverviewText = [...texts].join('\n').slice(0, 16000);
  const targetKey = normalize(target);
  return {
    hasAiOverview,
    // Named as typed, or without its company ending and punctuation (as in sameBusinessName).
    targetCitedInAi:
      hasAiOverview &&
      ((' ' + normalize(aiOverviewText) + ' ').includes(' ' + targetKey + ' ') || (' ' + businessKey(aiOverviewText) + ' ').includes(' ' + businessKey(target) + ' ')),
    aiOverviewText,
    aiCitations: [...citations].slice(0, 100),
  };
}

// A business card in Google's web results (Chrome and the Google app). Its
// accessibility label reads "<name> [About this result] Rated 4.8 out of 5 …".
const webCard = /^(.*?)\s+(About this result\s+)?Rated ([0-5](?:[.,]\d)?) out of 5(,?)/;

type WebAd = { name: string; kind: 'local_services' | 'sponsored'; position: number };

/**
 * Parses Chrome / Google-app results. Chrome's UI dump holds the entire loaded
 * page (off-screen nodes report bounds [0,0][0,0]), so ranks come from ONE final
 * dump. The paged layout uses the same card ordering as reports. The original
 * layout identifies organic cards by "About this result". The footer states how
 * Google located the searcher; an IP-based location means GPS was not used.
 */
export function parseWebResults(
  finalXml: string,
  positional: string[],
  ai: string[],
  target: string,
  /** The scan's Google ID for the listing, when it was made for one (see findBusiness). */
  listingId?: string | null,
) {
  const organic: string[] = [],
    ads: WebAd[] = [],
    // An advertiser can also rank organically: de-duplicate within each group, never across. Two shops
    // of one name are two listings, so an organic card is a repeat only when all of it is the same.
    seenOrganic = new Set<string>(),
    seenAds = new Set<string>();
  let locationSource: string | null = null,
    deviceLine: string | null = null,
    otherLine: string | null = null,
    noResults = false,
    cards = 0;
  const compact = compactLocalFinder(finalXml);
  for (const root of trees(finalXml))
    for (const node of walk(root)) {
      const text = label(node).replace(/\u00a0/g, ' ');
      if (/unusual traffic|not a robot|verify you are human/i.test(text))
        throw new Error('FLAG_CAPTCHA_DETECTED');
      if (/no (places|results|matches) found|did not match any/i.test(text))
        noResults = true;
      // Google's location line. AI Overview text can contain "Based on your location ..." before
      // the real line, so a "From your device" line always wins over any other candidate.
      if (text.length < 160 && /\b(From your|Based on your)\b/i.test(text)) {
        if (/from your device/i.test(text)) deviceLine ??= text;
        else otherLine ??= text;
      }
      if (compact || !/View$/.test(String(node.class ?? ''))) continue;
      const m = webCard.exec(text), unrated = m ? null : unratedCard(text);
      if (m ? !(/reviews for/i.test(text) || text.includes('·')) : !unrated) continue;
      const name = m ? unletteredName(m[1].trim(), text) : unrated!.name,
        isOrganic = m ? Boolean(m[2]) : unrated!.organicMarker,
        key = normalize(isOrganic ? text : name);
      const seen = isOrganic ? seenOrganic : seenAds;
      if (!name || name.length > 180 || seen.has(key)) continue;
      seen.add(key);
      cards++;
      if (isOrganic) {
        if (organic.length < 20) organic.push(name);
      } else {
        ads.push({ name, kind: m?.[4] === ',' ? 'local_services' : 'sponsored', position: cards });
      }
    }
  if (compact) {
    compact.listings.forEach((entry, i) => {
      if (entry.ad) ads.push({ name: entry.name, kind: 'sponsored', position: i + 1 });
      else if (organic.length < 20) organic.push(entry.name);
    });
  }
  locationSource = deviceLine ?? otherLine;
  // A real Google results page (it carries Google's location line) can legitimately hold no
  // local listings at all, e.g. an informational "... costs near me" search: that is a result
  // ("no local results"), not an error. Only an unrecognisable page is rejected.
  if (!organic.length && !ads.length && !noResults && !locationSource)
    throw new Error('UNRECOGNIZED_RESULT_LAYOUT');
  const rank = findBusiness(organic, target, listingId, sameBusinessName);
  // First positional dump in which the target was actually on screen.
  let matchedDumpIndex: number | null = null;
  if (rank >= 0)
    positional.some((xml, index) => {
      const onScreen = trees(xml).some((root) =>
        walk(root).some(
          (n) =>
            sameBusinessName(label(n), target) &&
            String(n.bounds ?? '') !== '[0,0][0,0]',
        ),
      );
      if (onScreen) matchedDumpIndex = index;
      return onScreen;
    });
  return {
    orderedBusinesses: organic,
    ...(compact ? { finderPage: { organicCount: organic.length, hasNextPage: compact.hasNextPage } } : {}),
    ads,
    targetRank: rank < 0 ? null : rank + 1,
    matchedDumpIndex,
    locationSource,
    locationFromIp: /IP address/i.test(locationSource ?? ''),
    ...parseAiPanels(ai, target),
  };
}

const regionLabels = new Set([...Object.keys(US_STATE_NAMES), ...Object.values(US_STATE_NAMES)].map(s => s.toLowerCase()));

function isFooterPlace(place: string) {
  const fields = place.split(/\s*,\s*/);
  const region = fields.pop()?.replace(/\s+\d{5}(?:-\d{4})?$/, '').toLowerCase();
  return !!region && regionLabels.has(region) && fields.length >= 1 && fields.length <= 3 &&
    fields.every(s => /^(?:\d{5}|[\p{L}\d][\p{L}\p{M}\d.'’ -]{0,79})$/u.test(s) &&
      (/^\d{5}$/.test(s) || /\p{L}/u.test(s)));
}

/** Only for verified mobile Chrome. parseWebResults may have returned just
 * "From your device". Look for a full receipt even when that field is nonempty.
 * Search all snapshots for contradictory IP evidence before returning a match. */
export function mobileChromeLocationLine(
  fromFinal: string | null | undefined,
  snapshots: (string | null | undefined)[],
  keyword: string,
): string | null {
  if (fromFinal && /IP address/i.test(fromFinal)) return fromFinal;
  let device: string | null = null;
  let fallback = fromFinal ?? null;
  for (const xml of new Set(snapshots)) {
    if (!xml || !/(?:from|based on)\s+your/i.test(xml)) continue;
    const labels = uiLabels(xml);
    let candidate: string | null = null;
    for (let i = 0; i < labels.length; i++) {
      const { label } = labels[i];
      if (/(?:^|\s+[-–—]\s+)From your IP address$/i.test(label)) return label;
      if (/ - Based on your/i.test(label)) fallback ??= label;
      const split = splitGoogleFooter(labels, i);
      if (split && isFooterPlace(split.place)) candidate ??= split.line;
      else if (/^.{1,130}\s+[-–—]\s+From your device$/i.test(label)) candidate ??= label;
    }
    if (!device && candidate && !otherSearch(xml, keyword)) device = candidate;
  }
  return device ?? fallback;
}

/** Every label of one snapshot, in screen order, one list per window. For readers kept in their own files. */
export const dumpLabels = (xml: string): string[][] => trees(xml).map((root) => walk(root).map(label).filter(Boolean));
/** A name as compared: case, accents' forms and punctuation set aside. */
export const normalizeName = normalize;

/**
 * What a snapshot's screen says, in a line: the app in front and the first words on it. Logged when
 * a template run fails, so the cause can be read without opening the bundle.
 */
export function screenDigest(xml: string, max = 700, distinct = true): string {
  try {
    const nodes = trees(xml).flatMap(walk);
    const apps = [...new Set(nodes.map((x) => String(x.package ?? '')).filter(Boolean))].slice(0, 3).join(', ');
    const all = nodes.map(label).filter(Boolean).map((t) => t.replace(/\s+/g, ' ').slice(0, 60));
    // Every label in order (repeats kept) when the page's exact shape matters.
    const words = distinct ? [...new Set(all)] : all;
    return `${apps || 'no app'} · ${words.length} label(s): ${words.join(' | ')}`.slice(0, max);
  } catch (e) {
    return 'unreadable snapshot (' + (e as Error).message + ')';
  }
}
