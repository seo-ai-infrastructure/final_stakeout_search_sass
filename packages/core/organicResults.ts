import { siteDomain } from './businessSite';
import { otherSearch, readResultsPage, uiLabels } from './serpEvidence';

/** Website results only: never Local Finder listings, ads, or AI citations. */
export type OrganicResult = { position: number; domain: string; url: string; title: string };
export type OrganicObservation = {
  v: 1;
  state: 'captured' | 'not_captured' | 'unreadable' | 'unsupported';
  source: 'serp.xml' | null;
  positionBasis: 'captured_web_results';
  depth: number;
  results: OrganicResult[];
};
export type OrganicTarget = {
  domain: string | null;
  status: 'found' | 'not_found_in_capture' | 'domain_missing' | 'unavailable';
  position: number | null;
  depth: number;
};

/** Normalize an observed hostname or HTTP(S) URL; credentials and other protocols never qualify. */
export function organicDomain(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim() || /\s/.test(value.trim())) return null;
  try {
    const text = value.trim();
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : 'https://' + text);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return siteDomain(url.hostname);
  } catch { return null; }
}

export const emptyOrganic = (state: Exclude<OrganicObservation['state'], 'captured'>, source: OrganicObservation['source'] = null): OrganicObservation =>
  ({ v: 1, state, source, positionBasis: 'captured_web_results', depth: 0, results: [] });

/**
 * A position is among the unpaid website rows in this capture, not a claim of complete SERP depth.
 * A missing/unknown section cannot prove that the tracked website was absent.
 */
export function readOrganicResults(serp: string | null | undefined, options: { targetType?: string; keyword?: string } = {}): OrganicObservation {
  if (options.targetType === 'mobile_maps' || options.targetType === 'maps') return emptyOrganic('unsupported');
  if (!serp?.trim()) return emptyOrganic('not_captured');
  if (serp.length > 8_000_000 || !/<hierarchy\b/.test(serp) || !/<\/hierarchy>\s*$/.test(serp)) return emptyOrganic('unreadable', 'serp.xml');
  try {
    if (options.keyword && otherSearch(serp, options.keyword)) return emptyOrganic('unreadable', 'serp.xml');
    const labels = uiLabels(serp);
    if (!labels.some((row) => row.label === 'Web results')) return emptyOrganic('not_captured', 'serp.xml');
    const web = readResultsPage(serp).web.filter((row) => !row.ad);
    if (!web.length) return emptyOrganic('unreadable', 'serp.xml');
    const results: OrganicResult[] = [], seen = new Set<string>();
    for (const row of web) {
      const domain = organicDomain(row.url);
      // Dropping an unreadable website row could silently shift every position below it.
      if (!domain || !row.title.trim()) return emptyOrganic('unreadable', 'serp.xml');
      const key = JSON.stringify([row.url.trim(), row.title.trim()]);
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ position: results.length + 1, domain, url: row.url.trim(), title: row.title.trim() });
    }
    return { v: 1, state: 'captured', source: 'serp.xml', positionBasis: 'captured_web_results', depth: results.length, results };
  } catch { return emptyOrganic('unreadable', 'serp.xml'); }
}

/** Accept only a complete observation in the current format from JSON storage/cache. */
export function storedOrganic(value: unknown): OrganicObservation | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.v !== 1 || row.positionBasis !== 'captured_web_results' || !['captured', 'not_captured', 'unreadable', 'unsupported'].includes(String(row.state)) || !['serp.xml', null].includes(row.source as 'serp.xml' | null) || !Array.isArray(row.results)) return null;
  if (row.state !== 'captured') return row.depth === 0 && row.results.length === 0 ? emptyOrganic(row.state as Exclude<OrganicObservation['state'], 'captured'>, row.source as OrganicObservation['source']) : null;
  if (row.source !== 'serp.xml' || row.depth !== row.results.length || !row.results.length) return null;
  const results: OrganicResult[] = [];
  for (const [index, result] of row.results.entries()) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
    const r = result as Record<string, unknown>;
    if (r.position !== index + 1 || typeof r.domain !== 'string' || organicDomain(r.url) !== r.domain || typeof r.url !== 'string' || typeof r.title !== 'string' || !r.title.trim()) return null;
    results.push({ position: index + 1, domain: r.domain, url: r.url, title: r.title });
  }
  return { v: 1, state: 'captured', source: 'serp.xml', positionBasis: 'captured_web_results', depth: results.length, results };
}

export function organicTarget(observation: OrganicObservation, value: unknown): OrganicTarget {
  const domain = organicDomain(value);
  if (!domain) return { domain: null, status: 'domain_missing', position: null, depth: observation.depth };
  if (observation.state !== 'captured' || !observation.depth) return { domain, status: 'unavailable', position: null, depth: observation.depth };
  const hit = observation.results.find((row) => row.domain === domain || row.domain.endsWith('.' + domain));
  return { domain, status: hit ? 'found' : 'not_found_in_capture', position: hit?.position ?? null, depth: observation.depth };
}
