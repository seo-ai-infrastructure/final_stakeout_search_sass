/**
 * Clients on the Scans page are simply the business names on an account's scans. Names that
 * differ only by capitals or spacing are the same client; an account can also merge two
 * differently written names ("Payne Air" into "Payne Air Conditioning & Heating").
 * No imports: used by the website and by tests.
 */
export const clientKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** `merges` maps a name's key to the name it was merged into. Follows a chain, never a loop. */
export function clientName(name: string, merges: Record<string, string>): string {
  let out = name.trim().replace(/\s+/g, ' ');
  const seen = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const key = clientKey(out);
    const next = merges[key];
    if (!next || seen.has(key)) break;
    seen.add(key);
    out = next;
  }
  return out;
}

/** Adds "from is the same client as into". Returns null when that would be pointless or a loop. */
export function addMerge(merges: Record<string, string>, from: string, into: string): Record<string, string> | null {
  const a = clientKey(from), target = clientName(into, merges);
  if (!a || !target.trim() || a === clientKey(target)) return null;
  return { ...merges, [a]: target };
}

/** A business on Google as a scan names it: its name and, when the scan has one, its Google ID. */
export type NamedListing = { targetBusiness: string; targetKgmid?: string | null };

/** The words of a name in any order, without company endings: "Example Guard Springfield" is "Springfield Example Guard". */
const nameWords = (name: string) => {
  const all = name.normalize('NFKD').replace(/[\u0300-\u036f'\u2019`]/g, '').toLowerCase().replace(/&/g, ' and ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const own = all.filter((w) => !/^(llc|inc|incorporated|pllc|pc|co|corp|corporation|ltd|the|and)$/.test(w));
  return [...new Set(own.length ? own : all)].sort().join(' ');
};

/**
 * Tells one Google listing from another among an account's scans: the same key, the same listing. Two
 * branches of a company stay two listings, whether or not their names are merged into one client: a
 * merge files them together, and never mixes their ranks. The Google ID decides. A scan without one
 * takes the ID its name was scanned with, when there is only one; otherwise its words decide.
 */
export function listingKeys(scans: NamedListing[]): (scan: NamedListing) => string {
  const ids = new Map<string, Set<string>>();
  for (const s of scans) if (s.targetKgmid) {
    const words = nameWords(s.targetBusiness);
    ids.set(words, (ids.get(words) ?? new Set()).add(s.targetKgmid));
  }
  return (s) => {
    const words = nameWords(s.targetBusiness), known = ids.get(words);
    return s.targetKgmid || (known?.size === 1 ? [...known][0] : 'name:' + words);
  };
}

/**
 * The branch a scan counts for: its listing's key, and the name it goes by (the client's own name for
 * the client's own listing, else the name it was scanned as). `known`: every name and Google ID on the
 * account's scans, so that each page tells the same branches apart. `shared`: another branch goes by
 * the same name, so a label needs its place too.
 */
export function branchReader(known: NamedListing[], merges: Record<string, string>): (scan: NamedListing) => { key: string; name: string; shared: boolean } {
  const listing = listingKeys(known), tidy = (name: string) => name.trim().replace(/\s+/g, ' ');
  const own = new Set(known.filter((s) => clientKey(clientName(s.targetBusiness, merges)) === clientKey(s.targetBusiness)).map((s) => clientKey(s.targetBusiness) + '\u0000' + listing(s)));
  const read = (s: NamedListing) => {
    const client = clientName(s.targetBusiness, merges), key = listing(s);
    return { key, name: own.has(clientKey(client) + '\u0000' + key) ? client : tidy(s.targetBusiness) };
  };
  const named = new Map<string, Set<string>>();
  for (const s of known) { const b = read(s), name = clientKey(b.name); named.set(name, (named.get(name) ?? new Set()).add(b.key)); }
  return (s) => { const b = read(s); return { ...b, shared: (named.get(clientKey(b.name))?.size ?? 0) > 1 }; };
}

export type ReportNames = {
  /** The name every report shows for this scan. */
  name(scan: NamedListing): string;
  /** The Google ID the account knows this listing by, for a merged scan saved without one. */
  id(scan: NamedListing): string | null;
  /** Whether two scans are the same listing under one client. */
  same(a: NamedListing, b: NamedListing): boolean;
  /** Every name this scan's listing was scanned as, its own first. */
  aliases(scan: NamedListing): string[];
};

/** The names as scanned: an account with no merges, or one whose merges can't be read. */
export const asScanned: ReportNames = {
  name: (s) => s.targetBusiness,
  id: (s) => s.targetKgmid ?? null,
  same: (a, b) => clientKey(a.targetBusiness) === clientKey(b.targetBusiness),
  aliases: (s) => [s.targetBusiness],
};

/**
 * One name in every report once the owner has merged two names of a client. Only the same Google
 * listing takes the new name (see listingKeys): another branch filed under that client keeps its own
 * name, and its ranks are never joined.
 */
export function reportNames(known: NamedListing[], merges: Record<string, string>): ReportNames {
  if (!Object.keys(merges).length) return asScanned;
  const branch = branchReader(known, merges);
  const client = (s: NamedListing) => clientKey(clientName(s.targetBusiness, merges));
  const name = (s: NamedListing) => {
    if (client(s) === clientKey(s.targetBusiness)) return s.targetBusiness;
    const now = branch(s).name;
    return clientKey(now) === clientKey(s.targetBusiness) ? s.targetBusiness : now;
  };
  const same = (a: NamedListing, b: NamedListing) => client(a) === client(b) && branch(a).key === branch(b).key;
  return {
    name,
    same,
    id: (s) => {
      if (s.targetKgmid || name(s) === s.targetBusiness) return s.targetKgmid ?? null;
      const key = branch(s).key;
      return key.startsWith('name:') ? null : key;
    },
    aliases: (s) => [...new Set([s.targetBusiness, ...known.filter((k) => same(k, s)).map((k) => k.targetBusiness)])],
  };
}

/** Replaces a business's former name wherever it stands on its own (a list entry, a card's name). Sentences Google wrote stay as they were. */
export function swapName<T>(value: T, from: string, to: string): T {
  const old = clientKey(from);
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.length <= from.length + 20 && clientKey(v) === old ? to : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

type NamedScan = NamedListing & { pins?: unknown[] };
/** A scan as reports show it. `recordedBusiness`: the name it was scanned as, only when that differs. */
export function underReportName<T extends NamedScan>(scan: T, names: ReportNames): T & { recordedBusiness?: string } {
  const now = names.name(scan);
  if (now === scan.targetBusiness) return scan;
  const swap = (p: unknown) => {
    const pin = p as Record<string, unknown>, out = { ...pin };
    for (const k of ['topCompetitors', 'aiCitations', 'insights', 'proxyMeta']) if (pin[k]) out[k] = swapName(pin[k], scan.targetBusiness, now);
    return out;
  };
  return {
    ...scan, targetBusiness: now, recordedBusiness: scan.targetBusiness,
    ...('targetKgmid' in scan ? { targetKgmid: names.id(scan) } : {}),
    ...(scan.pins ? { pins: scan.pins.map(swap) } : {}),
  };
}
