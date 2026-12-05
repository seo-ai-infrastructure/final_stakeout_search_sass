export type OrganicObservationState = 'captured' | 'not_captured' | 'unreadable' | 'unsupported';
export type OrganicTargetStatus = 'found' | 'not_found_in_capture' | 'domain_missing' | 'unavailable';

export type OrganicWebsiteResult = { position: number; domain: string; url: string; title: string };
export type OrganicPoint = {
  id: string;
  r: number;
  c: number;
  area: string | null;
  at: string | null;
  organic: {
    v: 1;
    state: OrganicObservationState;
    source: 'serp.xml' | null;
    positionBasis: 'captured_web_results';
    depth: number;
    results: OrganicWebsiteResult[];
  };
  target: { domain: string | null; status: OrganicTargetStatus; position: number | null; depth: number };
};

export type OrganicReportPage = {
  scanId: string;
  keyword: string;
  domain: string | null;
  domainSource: 'scan' | 'account' | 'missing';
  targetType: string;
  totalPoints: number;
  page: number;
  nextPage: number | null;
  revision: string;
  pins: OrganicPoint[];
};
export type OrganicReport = Omit<OrganicReportPage, 'page' | 'nextPage'>;
type OrganicRequest = (url: string, options: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

const states = new Set(['captured', 'not_captured', 'unreadable', 'unsupported']);
const statuses = new Set(['found', 'not_found_in_capture', 'domain_missing', 'unavailable']);
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const nonnegativeInteger = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const optionalString = (value: unknown): value is string | null => value === null || typeof value === 'string';

function validPoint(value: unknown): value is OrganicPoint {
  if (!record(value) || typeof value.id !== 'string' || !value.id || !nonnegativeInteger(value.r) || !nonnegativeInteger(value.c) || !optionalString(value.area) || !optionalString(value.at)) return false;
  const organic = value.organic, target = value.target;
  if (!record(organic) || organic.v !== 1 || !states.has(String(organic.state)) || organic.positionBasis !== 'captured_web_results' || !nonnegativeInteger(organic.depth) || !Array.isArray(organic.results) || ![null, 'serp.xml'].includes(organic.source as null | string)) return false;
  if (!record(target) || !optionalString(target.domain) || !statuses.has(String(target.status)) || !nonnegativeInteger(target.depth) || !(target.position === null || (nonnegativeInteger(target.position) && target.position > 0))) return false;
  if (organic.results.some((result) => !record(result) || !nonnegativeInteger(result.position) || result.position < 1 || typeof result.domain !== 'string' || typeof result.url !== 'string' || typeof result.title !== 'string')) return false;
  if (target.status === 'found' && (organic.state !== 'captured' || !target.domain || target.position === null)) return false;
  if (target.status === 'not_found_in_capture' && (organic.state !== 'captured' || !target.domain || target.position !== null)) return false;
  return true;
}

function readPage(value: unknown): OrganicReportPage {
  if (!record(value)
    || typeof value.scanId !== 'string' || !value.scanId
    || typeof value.keyword !== 'string' || !optionalString(value.domain)
    || !['scan', 'account', 'missing'].includes(String(value.domainSource))
    || typeof value.targetType !== 'string'
    || !nonnegativeInteger(value.totalPoints) || !nonnegativeInteger(value.page)
    || !(value.nextPage === null || nonnegativeInteger(value.nextPage))
    || typeof value.revision !== 'string' || !value.revision
    || !Array.isArray(value.pins) || value.pins.length > 8 || !value.pins.every(validPoint)) {
    throw new Error('The saved website results could not be read. Reload this section to try again.');
  }
  return value as OrganicReportPage;
}

/** Load the complete authorized scan serially; partial, repeated or changed pages never become headline totals. */
export async function loadOrganicReport(identifier: string, shared: boolean, options: {
  expectedScanId: string;
  signal?: AbortSignal;
  request?: OrganicRequest;
  onProgress?: (loaded: number, total: number) => void;
}): Promise<OrganicReport> {
  const request = options.request ?? fetch;
  const endpoint = shared ? '/api/share/' : '/api/scans/';
  const url = endpoint + encodeURIComponent(identifier) + '/organic';
  const points = new Map<string, OrganicPoint>();
  let first: OrganicReportPage | null = null;
  let page = 0;
  const checkAbort = () => { if (options.signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError'); };

  while (true) {
    checkAbort();
    const query = '?page=' + page + (first ? '&revision=' + encodeURIComponent(first.revision) : '');
    const response = await request(url + query, { credentials: 'same-origin', cache: 'no-store', signal: options.signal });
    checkAbort();
    if (!response.ok) {
      if (response.status === 409) throw new Error('This scan changed while its website results were loading. Reload this section for a consistent view.');
      if (response.status === 401 || response.status === 403) throw new Error('Access to this report could not be confirmed. Reopen the report and try again.');
      throw new Error('Website results are unavailable right now. Reload this section to try again.');
    }
    const data = readPage(await response.json());
    checkAbort();
    if (data.scanId !== options.expectedScanId || data.page !== page) throw new Error('The website evidence does not match this report. Reopen the report to try again.');
    if (!first) first = data;
    else if (data.revision !== first.revision || data.totalPoints !== first.totalPoints || data.keyword !== first.keyword || data.domain !== first.domain || data.domainSource !== first.domainSource || data.targetType !== first.targetType) {
      throw new Error('This scan changed while its website results were loading. Reload this section for a consistent view.');
    }
    const pageCount = Math.max(1, Math.ceil(first.totalPoints / 8));
    const expectedNext = page + 1 < pageCount ? page + 1 : null;
    if (page >= pageCount || data.nextPage !== expectedNext) throw new Error('The website results are incomplete. Reload this section to try again.');
    for (const point of data.pins) {
      if (points.has(point.id)) throw new Error('The website results contain a repeated point. Reload this section to try again.');
      points.set(point.id, point);
    }
    if (points.size > first.totalPoints) throw new Error('The website results do not match the recorded point count. Reload this section to try again.');
    options.onProgress?.(points.size, first.totalPoints);
    if (data.nextPage === null) break;
    page = data.nextPage;
  }
  checkAbort();
  if (!first || points.size !== first.totalPoints) throw new Error('The website results are incomplete. Reload this section to try again.');
  const { page: _page, nextPage: _nextPage, ...report } = first;
  return { ...report, pins: [...points.values()].sort((a, b) => a.r - b.r || a.c - b.c) };
}

export function organicReportSummary(report: Pick<OrganicReport, 'pins' | 'totalPoints'>) {
  const captured = report.pins.filter((point) => point.organic.state === 'captured');
  const assessed = captured.filter((point) => point.target.domain && (point.target.status === 'found' || point.target.status === 'not_found_in_capture'));
  const found = assessed.filter((point) => point.target.status === 'found' && typeof point.target.position === 'number' && point.target.position > 0);
  const positions = found.map((point) => point.target.position as number);
  return {
    total: report.totalPoints,
    captured: captured.length,
    assessed: assessed.length,
    found: found.length,
    notCaptured: report.pins.filter((point) => point.organic.state === 'not_captured').length,
    unreadable: report.pins.filter((point) => point.organic.state === 'unreadable').length,
    unsupported: report.pins.filter((point) => point.organic.state === 'unsupported').length,
    best: positions.length ? Math.min(...positions) : null,
    average: positions.length ? positions.reduce((sum, position) => sum + position, 0) / positions.length : null,
  };
}

export function organicPositionLabel(point: OrganicPoint) {
  if (point.organic.state !== 'captured') return 'Unknown';
  if (point.target.status === 'domain_missing') return 'Domain not set';
  if (point.target.status === 'found' && point.target.position !== null) return `#${point.target.position}`;
  if (point.target.status === 'not_found_in_capture') return `Not in ${point.organic.depth} captured results`;
  return 'Unknown';
}

export function organicDomainMatches(resultDomain: string, domain: string | null) {
  if (!domain) return false;
  const normalize = (value: string) => value.trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  const result = normalize(resultDomain), target = normalize(domain);
  return Boolean(target) && (result === target || result.endsWith('.' + target));
}
