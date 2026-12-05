/**
 * Apple Maps reports use the saved Apple result list, not Google's Local Pack or AI metrics.
 * The Apple reader keeps up to 25 unpaid businesses in first-seen order across its snapshots.
 * An unreadable page fails the point; a completed empty list is Apple's explicit “No Results”.
 */
export type AppleReportPin = {
  status: string;
  rankFound?: number | null;
  topCompetitors?: unknown;
};

export type AppleRankObservation = {
  state: 'ranked' | 'not_found' | 'unavailable';
  rank: number | null;
  label: string;
  depth: number | null;
  noResults: boolean;
  detail: string;
};

function queryInSavedList(pin: AppleReportPin, keyword: string) {
  const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
  return Boolean(keyword.trim() && Array.isArray(pin.topCompetitors) && pin.topCompetitors.some((name) => typeof name === 'string' && normalized(name) === normalized(keyword)));
}

function savedNames(pin: AppleReportPin, keyword = ''): string[] | null {
  const names = pin.topCompetitors;
  // Do not drop malformed rows and renumber the remaining businesses into better positions.
  if (!Array.isArray(names) || names.length > 25 || names.some((name) => typeof name !== 'string' || !name.trim())) return null;
  // Early Apple captures could retain the search box as a business. Never turn that
  // known malformed list into a measured absence or renumber the remaining rows.
  if (queryInSavedList(pin, keyword)) return null;
  return names as string[];
}

export function appleRankObservation(pin: AppleReportPin, keyword = ''): AppleRankObservation {
  const unknown = (detail: string): AppleRankObservation => ({ state: 'unavailable', rank: null, label: '—', depth: null, noResults: false, detail });
  if (pin.status !== 'COMPLETED') return unknown(pin.status === 'FAILED' ? 'Search failed; no confirmed ranking' : 'Search not completed');
  const names = savedNames(pin, keyword);
  if (queryInSavedList(pin, keyword)) return unknown('Saved list contains the search query; inspect the original recording');
  const depth = names?.length ?? null;
  if (typeof pin.rankFound === 'number' && Number.isInteger(pin.rankFound) && pin.rankFound >= 1 && pin.rankFound <= 25) {
    return { state: 'ranked', rank: pin.rankFound, label: '#' + pin.rankFound, depth, noResults: false, detail: `Position ${pin.rankFound} in the captured Apple Maps results` };
  }
  // Missing/malformed rank or missing list is not evidence that the business was absent.
  if (pin.rankFound !== null || names === null) return unknown('Captured ranking unavailable');
  return {
    state: 'not_found', rank: null, label: 'NF', depth, noResults: names.length === 0,
    detail: names.length ? 'Business not found in the captured Apple Maps results' : 'Apple Maps returned no results',
  };
}

export function appleReportSummary(pins: readonly AppleReportPin[], keyword = '') {
  const observations = pins.map((pin) => appleRankObservation(pin, keyword));
  const ranks = observations.filter((p) => p.state === 'ranked').map((p) => p.rank!);
  const observed = observations.filter((p) => p.state !== 'unavailable').length;
  const top3 = ranks.filter((rank) => rank <= 3).length;
  const completed = pins.filter((p) => p.status === 'COMPLETED').length;
  const failed = pins.filter((p) => p.status === 'FAILED').length;
  return {
    total: pins.length, completed, observed, top3, found: ranks.length,
    average: ranks.length ? ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length : null,
    best: ranks.length ? Math.min(...ranks) : null,
    pending: pins.length - completed - failed, failed,
    unavailable: pins.length - observed,
    notFound: observations.filter((p) => p.state === 'not_found').length,
    noResults: observations.filter((p) => p.noResults).length,
    top3Rate: observed ? 100 * top3 / observed : null,
    foundRate: observed ? 100 * ranks.length / observed : null,
  };
}

/** Preserve the saved list's positions, and highlight only the authoritative saved rank. */
export function appleCapturedResults(pin: AppleReportPin, keyword = ''): { position: number; name: string; isTarget: boolean }[] {
  if (pin.status !== 'COMPLETED') return [];
  const names = savedNames(pin, keyword);
  const rank = appleRankObservation(pin, keyword).rank;
  return (names ?? []).map((name, index) => ({ position: index + 1, name, isTarget: rank === index + 1 }));
}

type ExportPin = AppleReportPin & {
  id: string; rowIdx: number; colIdx: number; lat: number; lng: number;
  city?: string | null; zip?: string | null; videoUrl?: string | null;
};

/** Spreadsheet-safe text; protected recording URLs are deliberately not exported. */
function csvCell(value: string | number | null) {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = value ?? '';
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function appleReportCsv(scan: { id: string; keyword: string; targetBusiness: string; pins: readonly ExportPin[] }) {
  const header = ['Scan ID', 'Keyword', 'Business', 'Point ID', 'Grid row', 'Grid column', 'Latitude', 'Longitude', 'Area', 'Status', 'Apple Maps rank', 'Capture result', 'Saved result count', 'Recording available'];
  const rows: (string | number | null)[][] = scan.pins.map((pin) => {
    const observation = appleRankObservation(pin, scan.keyword);
    const city = pin.city?.trim();
    const area = city && city.toLowerCase() !== 'abmps' ? city : pin.zip?.trim() ? 'ZIP ' + pin.zip.trim() : '';
    return [scan.id, scan.keyword, scan.targetBusiness, pin.id, pin.rowIdx + 1, pin.colIdx + 1, pin.lat, pin.lng, area, pin.status, observation.rank, observation.detail, observation.depth, pin.videoUrl ? 'Yes' : 'No'];
  });
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
