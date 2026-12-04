/**
 * Apple Maps (maps.apple.com in Firefox Focus): reading its results list from the phone's
 * snapshots. Apple only: nothing here is used by a Google search, and nothing of Google's results
 * (local pack, Local Finder, AI Overview, location lines) is read here.
 */
import { dumpLabels, normalizeName } from './xmlParser';

/** Apple Maps has no AI Overview: the fields a saved point carries for one, empty. */
const NO_AI = { hasAiOverview: false, targetCitedInAi: false, aiOverviewText: '', aiCitations: [] as string[] };

const appleHours = /^(open|closed|closes|opens)\b/i;
const appleRating = /^(?:[0-5](?:\.\d)?\s*\([\d,.]+\s*[kK]?\)(?:\s+on\s+\S.*)?|\d{1,3}%(?:\s*\([\d,.]+\s*[kK]?\))?)$/;
const appleAddress = /^\d[\w-]*\s+\S.*,\s*\S/;
/** The page's own words, never a business. */
const appleChrome = /^(search|search nearby|apple maps|apple maps: .*|map|maps|guides|guides we love|explore guides|directions|open now|sort by .*|recently searched|find nearby|beta|close|share|privacy|terms|legal|imagery|menu|try again|cannot complete request|site information|erase browsing history|toggle sidebar|have a business on maps\??|manage your business|where do you want to explore\??)$/i;
/** Apple's own error page ("Cannot Complete Request ... Try Again"): the search never ran. */
const appleError = /^cannot complete request$/i;
export type AppleCard = { name: string; category: string | null; rating: string | null; hours: string | null; address: string | null; ad: boolean };

/**
 * One snapshot's Apple Maps result cards, in the order shown. On maps.apple.com each result is a
 * link named after the business, followed by its lines: the name again, the category, then any of
 * opening hours, rating ("4.5 (13) on Yelp", "92% (120)") and address. A card is read only where
 * that shape is found (the name twice, then at least one line of its own), so the page's own
 * buttons and headings are never taken for businesses.
 */
export function appleCards(xml: string): AppleCard[] {
  const cards: AppleCard[] = [];
  for (const labels of dumpLabels(xml)) {
    const starts: number[] = [];
    for (let i = 0; i + 1 < labels.length; i++) if (labels[i] === labels[i + 1] && labels[i].length <= 180 && !appleChrome.test(labels[i])) starts.push(i);
    starts.forEach((at, k) => {
      const lines = labels.slice(at + 2, Math.min(starts[k + 1] ?? labels.length, at + 9));
      const pick = (re: RegExp) => lines.find((l) => re.test(l)) ?? null;
      const hours = pick(appleHours), rating = pick(appleRating), address = pick(appleAddress);
      const first = lines[0] ?? null;
      const category = first && !appleHours.test(first) && !appleRating.test(first) && !appleAddress.test(first) && !appleChrome.test(first) ? first : null;
      // A real card has a line of its own; a heading printed twice has none.
      if (!category && !hours && !rating && !address) return;
      cards.push({ name: labels[at], category, rating, hours, address, ad: lines.some((l) => /^(ad|sponsored)$/i.test(l)) });
    });
  }
  return cards;
}

/**
 * The Apple Maps result of one point: the businesses in Apple's order ("Best Match"), read from
 * every snapshot the template took while scrolling the list (a business counts once, where it was
 * first seen), and where the tracked business ranks. Its name on Apple Maps can differ a little
 * from Google's ("LLC", "&" and "and"), so those differences are ignored.
 */
export function parseAppleMaps(dumps: string[], target: string, sameBusiness: (a: string, b: string) => boolean = (a, b) => normalizeName(a) === normalizeName(b), keyword = '') {
  if (!dumps.length) throw new Error('NO_RESULT_DUMPS');
  const typed = normalizeName(keyword);
  let pageError = false;
  const names: string[] = [], seen = new Set<string>(), cards: AppleCard[] = [];
  const ads: { name: string; kind: 'sponsored' | 'local_services'; position: number }[] = [];
  let matchedDumpIndex: number | null = null, noResults = false, onAppleMaps = false;
  dumps.forEach((xml, index) => {
    for (const t of dumpLabels(xml).flat()) {
      if (/^no results\b/i.test(t)) noResults = true;
      if (appleError.test(t)) pageError = true;
      if (/^apple maps$/i.test(t) || /maps\.apple\.com/i.test(t)) onAppleMaps = true;
    }
    for (const c of appleCards(xml)) {
      const key = normalizeName(c.name);
      // The search words themselves (the search box, and Apple's "Search Nearby" suggestion) are never a business.
      if (typed && key === typed) continue;
      if (c.ad) {
        if (!ads.some((a) => normalizeName(a.name) === key)) ads.push({ name: c.name, kind: 'sponsored', position: names.length + ads.length + 1 });
        continue;
      }
      if (seen.has(key) || names.length >= 25) continue;
      seen.add(key);
      names.push(c.name);
      cards.push(c);
      if (matchedDumpIndex === null && sameBusiness(c.name, target)) matchedDumpIndex = index;
    }
  });
  // Apple answered with its error page and no list: the search never ran, so the point is tried again.
  if (!names.length && pageError) throw new Error('RPA_SURFACE_ERROR apple_page_error: Apple Maps answered "Cannot Complete Request"');
  // No card read: only a page that says so itself counts as "no results"; anything else is retried.
  if (!names.length && !(noResults && onAppleMaps)) throw new Error('UNRECOGNIZED_RESULT_LAYOUT');
  const rank = names.findIndex((n) => sameBusiness(n, target));
  return { orderedBusinesses: names, targetRank: rank < 0 ? null : rank + 1, matchedDumpIndex, ads, appleCards: cards, ...NO_AI };
}
