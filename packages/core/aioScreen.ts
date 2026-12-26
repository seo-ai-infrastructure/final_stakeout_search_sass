/**
 * An AI Overview read from the phone's own saved page, for a run without a copied answer. Since
 * mid December 2026 Google's "Copy text" button leaves nothing on the phones a script can read, so
 * no customer's AI Overview could be read. The snapshot of the results page holds the whole answer
 * anyway once "Show more" was tapped (Chrome keeps all of the page in it, on screen or not): its
 * words, its business cards in order, its tables, and the source cards under it.
 *
 * What a snapshot does not hold: the sources' full addresses and Google's business IDs. A source's
 * website is known only when its card shows an address ("www.example.com"), names a site known by
 * name ("Yelp"), or names one the same page's web results give an address for; a source from Google itself is a business's Google listing, under that business's name.
 * And a source chip names one site and counts the rest ("samsung.com (+2)"). So what is not seen
 * here among the sources is unknown, never "not cited".
 * Pure: no I/O.
 */
import { KNOWN_SITES } from './citeSites';
import { registrableDomain } from './aioSources';
import { plainLetters as plain } from './locations';
import { aiOverviewStart, parseCard, readResultsPage, uiTree, unratedCard, type UiNode } from './serpEvidence';

export type ScreenSource = {
  title: string;
  site: string;
  /** A Google listing: `title` is the business's name. */
  listing: boolean;
  /** The source's website, when its card shows one or names a site everyone knows. */
  domain: string | null;
};
/** A paragraph, a list entry or a table row of the answer. */
export type ScreenSentence = {
  text: string;
  /** The business card (1-based) these words stand under, as its description. */
  card: number | null;
  /** The names Google made buttons of in these words (its own links to a business). */
  linked: string[];
  /** The source chip after them: the site it names, and how many more it hides. */
  chip: { site: string; more: number } | null;
};
export type ScreenAnswer = {
  /** The answer was open to its end. False: folded at "Show more", so only its first part is here. */
  whole: boolean;
  cards: { pos: number; name: string }[];
  sentences: ScreenSentence[];
  sources: ScreenSource[];
  /** The lines of the Sponsored block inside the overview: ads, never the answer. */
  sponsored: string[];
};

/** The answer's own buttons, under it: it was open to its end. */
const FOOTER = /^(Copy text|Good response|Bad response|Show less|More options for response\b.*)$/;
const NEXT = /^(Web results|People also search for|People also ask|Page Navigation|Footer Links|Show more AI Overview)$/;
const ADS = /^(Ads|Sponsored.*)$/;
/** Buttons and map furniture between the words. */
const FURNITURE = /^(\[Highlight (start|end)\]|Call|Directions|Website|Menu|Order( online| pickup| delivery)?|Book( online| an appointment)?|Reserve( a table)?|Appointments?|Get (a )?quote|Message|Text message|Share|Save|Expand map|Terms|Map|Map data\b.*|About this result|•)$/i;
const CHIP = /^(?:(.+?)(?: \(\+(\d+)\))? - )?Related results$/;

const join = (a: string, b: string) => (!a ? b : /^[,.;:!?)%’'”]/.test(b) || /[(“$]$/.test(a) ? a + b : a + ' ' + b);

const byName = new Map(KNOWN_SITES.map((s) => [s.name.toLowerCase(), s.domain]));
function siteDomain(site: string): string | null {
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(site)) return registrableDomain(site);
  // "Reddit · r/hoboken", "YouTube · Fix It Channel": the site, then where on it.
  return byName.get(site.split(/\s+[·•]\s+/)[0].trim().toLowerCase()) ?? null;
}

const letters = (name: string) => plain(name).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

/**
 * The website of a source card that shows only a name ("Example Clinics"), from the same page's web
 * results: Google prints a site's name beside its address there ("Example Clinics
 * https://www.exampleclinics.co.uk › treatments"). The same name, else an address that is the name
 * ("The Example Depot", exampledepot.com). Two websites that fit settle nothing: null.
 */
function namedOnPage(site: string, web: { site: string; domain: string | null }[]): string | null {
  const name = letters(site.split(/\s+[·•]\s+/)[0]);
  if (name.length < 4) return null;
  const only = (rows: typeof web) => {
    const found = [...new Set(rows.flatMap((w) => (w.domain ? [w.domain] : [])))];
    return found.length === 1 ? found[0] : null;
  };
  const same = web.filter((w) => letters(w.site) === name);
  if (same.length) return only(same);
  const bare = name.replace(/^the/, '');
  return only(web.filter((w) => {
    const own = letters((w.domain ?? '').split('.')[0]);
    return own.length >= 4 && (own === name || own === bare);
  }));
}

/** The AI Overview in a results page snapshot; null when it holds none. */
export function readScreenAnswer(xml: string | null | undefined): ScreenAnswer | null {
  if (!xml) return null;
  const { roots, flat } = uiTree(xml);
  const start = aiOverviewStart(flat);
  if (start < 0) return null;
  let foot = flat.findIndex((n, i) => i > start && (FOOTER.test(n.label) || NEXT.test(n.label)));
  if (foot < 0) foot = flat.length;
  const whole = foot < flat.length && FOOTER.test(flat[foot].label);
  // Ads end the answer's words; what stands between them and the answer's own buttons is ads.
  const ads = flat.findIndex((n, i) => i > start && i < foot && ADS.test(n.label));
  const end = ads < 0 ? foot : ads;
  const sponsored = ads < 0 ? [] : flat.slice(ads + 1, foot).map((n) => plain(n.label)).filter((l) => l.length > 2 && !FURNITURE.test(l));

  // The source cards close the answer: a title, the site, "About this result", then a snippet.
  const sources: ScreenSource[] = [];
  let words = end;
  for (let i = start + 3; i < end; i++) {
    if (flat[i].label !== 'About this result' || flat[i - 1].label === 'About this result') continue;
    const title = plain(flat[i - 2].label), site = plain(flat[i - 1].label);
    words = Math.min(words, i - 2);
    if (!sources.some((s) => s.title === title && s.site === site)) sources.push({ title, site, listing: site === 'Google', domain: site === 'Google' ? null : siteDomain(site) });
  }

  if (sources.some((x) => !x.listing && !x.domain)) {
    const web = readResultsPage(xml).web.filter((w) => !w.ad && w.url).map((w) => ({ site: w.site, domain: siteDomain(w.url.split(/[/?#\s]/)[0]) }));
    for (const x of sources) if (!x.listing && !x.domain) x.domain = namedOnPage(x.site, web);
  }

  const cards: ScreenAnswer['cards'] = [];
  const sentences: ScreenSentence[] = [];
  let text = '', linked: string[] = [], card: number | null = null;
  const flush = (chip: ScreenSentence['chip'] = null) => {
    const t = text.replace(/\s+([,.;:!?])/g, '$1').trim();
    if (t.length > 1) sentences.push({ text: t, card, linked, chip });
    // A chip on its own line belongs to the words just before it.
    else if (chip && sentences.length && !sentences[sentences.length - 1].chip) sentences[sentences.length - 1].chip = chip;
    text = '';
    linked = [];
  };
  const inAnswer = (n: UiNode): boolean => (n.i !== null && n.i > start && n.i < words) || n.kids.some(inAnswer);
  const visit = (n: UiNode, inline: boolean) => {
    // (An element with no place of its own repeats the words of the one around it.)
    if (!inAnswer(n)) return;
    if (n.i !== null && n.i <= start) {
      for (const k of n.kids) visit(k, false);
      return;
    }
    if (n.cls === 'GridView') {
      flush();
      const rows = (x: UiNode): UiNode[] => (x.kids.length && x.kids.every((k) => !k.label) ? x.kids.flatMap((k) => (k.kids.some((c) => c.label) ? [k] : rows(k))) : [x]);
      for (const row of rows(n)) {
        text = plain(row.kids.map((k) => k.label).filter(Boolean).join(' · '));
        flush();
      }
      return;
    }
    if (n.cls === 'ListView') {
      flush();
      for (const k of n.kids) {
        visit(k, false);
        flush();
      }
      return;
    }
    if (n.label) {
      const c = n.cls === 'View' || n.cls === 'Button' ? (parseCard(n.label) ?? unratedCard(n.label)) : null;
      const chip = CHIP.exec(n.label);
      if (c) {
        flush();
        cards.push({ pos: cards.length + 1, name: plain(c.name) });
        card = cards.length;
      } else if (chip) flush(chip[1] ? { site: plain(chip[1]), more: Number(chip[2] ?? 0) } : null);
      else if (n.cls !== 'Image' && !FURNITURE.test(n.label)) {
        text = join(text, plain(n.label));
        if (n.cls === 'Button') linked.push(plain(n.label));
      }
      return;
    }
    // An element holding words of its own is a paragraph, unless it is a piece of one.
    const starts = !inline && n.kids.some((k) => k.cls === 'TextView' && k.label.length > 1);
    if (starts) flush();
    const before = card;
    for (const k of n.kids) visit(k, inline || starts);
    if (starts) flush();
    // A card's description stands beside it: what follows the element holding both is not the card's.
    card = before;
  };
  for (const r of roots) visit(r, false);
  flush();
  return { whole, cards, sentences, sources, sponsored };
}

/** The answer's opening paragraph, when words and not a card open it: a business named here is named ahead of any list. */
export function openingWords(a: ScreenAnswer | null | undefined): string | null {
  const first = a?.sentences[0];
  return first && first.card === null ? first.text : null;
}

/** The answer's words for reading, in order: its paragraphs and table rows, each business's description under its name. */
export function answerParagraphs(a: ScreenAnswer): string[] {
  const out: string[] = [];
  let last: number | null = null;
  for (const x of a.sentences) {
    if (x.card !== null && x.card === last) out[out.length - 1] += ' ' + x.text;
    else out.push(x.card !== null ? a.cards[x.card - 1].name + ': ' + x.text : x.text);
    last = x.card;
  }
  return out;
}
