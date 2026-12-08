import { createHash } from 'node:crypto';
import { noLocalResults } from './localRank';

/** Office's first analyst is deterministic. It never calls a model or starts a scan. */
export const OFFICE_ANALYSIS_VERSION = 'visibility_analyst.v1';
export const OFFICE_SNAPSHOT_VERSION = 1;
const MAX_PINS = 225;
type UnknownRecord = Record<string, unknown>;
const object = (value: unknown): UnknownRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as UnknownRecord : {};
const text = (value: unknown, max = 300): string => typeof value === 'string' ? value.trim().slice(0, max) : '';
const optionalText = (value: unknown, max = 300): string | null => text(value, max) || null;
const bool = (value: unknown): boolean | null => typeof value === 'boolean' ? value : null;
const normalized = (value: string): string => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const iso = (value: unknown): string | null => {
  if (!(typeof value === 'string' || value instanceof Date)) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const percentage = (yes: number, total: number): number | null => total ? Math.round(yes / total * 1000) / 10 : null;
// JSONB does not preserve object insertion order. Array order remains semantically significant.
const canonical = (value: unknown): string => JSON.stringify(value === undefined ? null : value, function (_key, item) {
  return item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item;
});
const hash = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');

export type OfficePinInput = {
  id: string; scanId?: string; rowIdx: number; colIdx: number; lat: number; lng: number;
  city?: string; stateCode?: string; zip?: string; status: string; rankFound: number | null;
  hasAiOverview?: boolean; targetCitedInAi?: boolean; aiOverviewText?: string | null;
  aiCitations?: unknown; topCompetitors?: unknown; insights?: unknown; proxyMeta?: unknown;
  evidenceSha256?: string | null; videoUrl?: string | null; dumpsTarUrl?: string | null; metaJsonUrl?: string | null;
  /** Only the metadata reader may provide these. updatedAt/startedAt are never capture dates. */
  verifiedCapturedAt?: string | Date | null;
  verifiedRecordingSha256?: string | null;
};

export type OfficeScanInput = {
  id: string; userId: string; keyword: string; targetBusiness: string; targetType: string;
  targetKgmid?: string | null; targetPlaceId?: string | null; targetDomain?: string | null;
  status: string; totalPins: number; gridSize: number; spacingKm: number;
  centerLat: number; centerLng: number; trackAiOverviews?: boolean; network?: string;
  phoneModel?: string; ispMode?: string; isps?: unknown; city?: string; stateCode?: string;
  createdAt?: string | Date; completedAt?: string | Date | null; pins: OfficePinInput[];
};

export type OfficeLocalResultFormat = 'local_finder' | 'map_pack' | 'single_business' | 'no_local_results' | 'ai_overview_list' | 'unknown';
export type OfficeEvidence = {
  id: string; pinId: string; scanId: string; label: string; city: string;
  row: number; column: number; lat: number; lng: number; status: string;
  capturedAt: string | null; captureTimeSource: 'verified_metadata' | null;
  rank: number | null; localRankState: 'observed' | 'not_found' | 'no_local_results' | 'unavailable';
  /** Optional for legacy manifests. Only explicit capture metadata identifies a result format. */
  resultFormat?: OfficeLocalResultFormat;
  oneBox?: 'won' | 'other' | null;
  aiState: 'parsed' | 'legacy' | 'unparsed' | 'none' | 'unavailable';
  aiOverview: boolean | null; named: boolean | null; featured: boolean | null;
  listingCited: boolean | null; websiteCited: boolean | null; possibleWebsiteCitation: boolean;
  aiExcerpt: string | null; citedSites: string[]; topResults: string[];
  fingerprint: string | null; recordingFingerprint: string | null; hasRecording: boolean; hasRawEvidence: boolean; reportUrl: string;
};

/** Server-only locators. Never return this collection in a public work-order DTO. */
export type OfficeArtifactLocator = {
  videoKey: string | null; metadataKey: string | null; rawEvidenceKey: string | null;
  recordingSha256: string | null; rawEvidenceSha256: string | null;
};

export type OfficeScanSnapshot = {
  version: 1; id: string; hash: string; frozenAt: string; scanId: string; userId: string;
  business: string; keyword: string; surface: string; status: string;
  createdAt: string | null; completedAt: string | null;
  configuration: {
    targetKgmid: string | null; targetPlaceId: string | null; targetDomain: string | null;
    gridSize: number; spacingKm: number; centerLat: number; centerLng: number;
    totalPins: number; trackAiOverviews: boolean; network: string; phoneModel: string;
    ispMode: string; isps: string[];
  };
  /** Evidence values are frozen; reportUrl is merely a link to the current protected source. */
  pins: OfficeEvidence[];
  artifacts: Record<string, OfficeArtifactLocator>;
};

export type OfficeMetric = {
  key: string; label: string; numerator: number; denominator: number;
  percent: number | null; excluded: number; note: string;
};
export type OfficeFinding = {
  id: string; kind: 'observation' | 'recommendation' | 'comparison';
  severity: 'info' | 'opportunity' | 'attention'; title: string; statement: string;
  evidencePinIds: string[]; evidenceIds: string[]; metricKey?: string; recommendedAction?: string;
};
export type OfficeComparison = {
  baselineSnapshotId: string; currentSnapshotId: string; compatible: boolean; reasons: string[];
  pairedPoints: number; excludedPoints: number;
  metrics: { key: string; label: string; before: number; after: number; denominator: number; beforePercent: number; afterPercent: number; changePercentagePoints: number }[];
};
export type OfficeAnalysisReport = {
  version: string; snapshotId: string; scanId: string; business: string; keyword: string;
  surface: string; generatedAt: string; summary: string; status: 'complete' | 'completed_with_gaps';
  coverage: { total: number; completed: number; failed: number; other: number; withCaptureTime: number };
  metrics: OfficeMetric[]; findings: OfficeFinding[]; evidence: OfficeEvidence[];
  limitations: string[]; comparison: OfficeComparison | null;
};

function stringList(value: unknown, limit = 10): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === 'string').map((v) => text(v, 240)).filter(Boolean))].slice(0, limit);
}

const sha256 = (value: unknown): string | null => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : null;
function scopedKey(value: unknown, scanId: string): string | null {
  if (typeof value !== 'string' || !value || value.length > 2048) return null;
  let key = value;
  try { if (key.startsWith('https://')) key = decodeURIComponent(new URL(key).pathname.slice(1)); } catch { return null; }
  if (!key.startsWith(`scans/${scanId}/`) || key.includes('..') || key.includes('\\') || /[\u0000-\u001f]/.test(key) || key.includes('?') || key.includes('#')) return null;
  return key;
}

function artifactProjection(pin: OfficePinInput, scanId: string): OfficeArtifactLocator {
  return { videoKey: scopedKey(pin.videoUrl, scanId), metadataKey: scopedKey(pin.metaJsonUrl, scanId), rawEvidenceKey: scopedKey(pin.dumpsTarUrl, scanId), recordingSha256: sha256(pin.verifiedRecordingSha256), rawEvidenceSha256: sha256(pin.evidenceSha256) };
}

/** Rank one alone cannot establish a single-business panel. Preserve unknown legacy captures. */
export function officeLocalResultObservation(meta: unknown, storedRank: number | null, status: string): { resultFormat: OfficeLocalResultFormat; oneBox: 'won' | 'other' | null } {
  const result: { resultFormat: OfficeLocalResultFormat; oneBox: 'won' | 'other' | null } = { resultFormat: 'unknown', oneBox: null };
  if (status !== 'COMPLETED') return result;
  const value = object(meta);
  if (value.finderShown === true) result.resultFormat = 'local_finder';
  else if (value.finderShown === false) {
    if (value.rankFrom === 'map_pack') result.resultFormat = 'map_pack';
    else if (value.rankFrom === 'single_business') {
      result.resultFormat = 'single_business';
      result.oneBox = storedRank === 1 ? 'won' : storedRank === null ? 'other' : null;
    } else if (value.rankFrom === 'ai_overview_list') result.resultFormat = 'ai_overview_list';
    else if (value.rankFrom === 'none') result.resultFormat = 'no_local_results';
  }
  return result;
}

function pinProjection(pin: OfficePinInput, scan: OfficeScanInput): OfficeEvidence {
  const completed = pin.status === 'COMPLETED';
  const presence = object(object(object(pin.insights).ai).presence);
  const presenceStatus = presence.status;
  const parsed = completed && presenceStatus === 'parsed';
  const none = completed && presenceStatus === 'no_overview';
  const unparsed = completed && presenceStatus === 'unparsed';
  const legacy = completed && !parsed && !none && !unparsed && pin.hasAiOverview === true;
  const validRank = finite(pin.rankFound) && Number.isInteger(pin.rankFound) && pin.rankFound > 0;
  const noLocal = noLocalResults(pin.proxyMeta);
  const listingSource = presence.listingCitedAsSource;
  const listingInSources = presence.listingInSources;
  const listingCited = parsed
    ? (finite(listingInSources) && listingInSources > 0) || (listingSource !== null && typeof listingSource === 'object')
      ? true : listingSource === false ? false : null
    : null;
  // Null in a parsed presence is still unknown. Do not coerce absent fields to false.
  const featured = parsed ? presence.featured && typeof presence.featured === 'object' ? true : presence.featured === null ? false : null : null;
  const website = parsed ? presence.websiteCited === 'verified' ? true : presence.websiteCited === false ? false : null : null;
  const capturedAt = completed ? iso(pin.verifiedCapturedAt) : null;
  return {
    id: '', pinId: pin.id, scanId: scan.id,
    label: `Pin ${pin.rowIdx + 1},${pin.colIdx + 1}`, city: text(pin.city || scan.city || '', 160),
    row: pin.rowIdx + 1, column: pin.colIdx + 1, lat: pin.lat, lng: pin.lng, status: pin.status,
    capturedAt, captureTimeSource: capturedAt ? 'verified_metadata' : null,
    rank: completed && !noLocal && validRank ? pin.rankFound : null,
    localRankState: !completed ? 'unavailable' : noLocal ? 'no_local_results' : validRank ? 'observed' : pin.rankFound === null ? 'not_found' : 'unavailable',
    ...officeLocalResultObservation(pin.proxyMeta, pin.rankFound, pin.status),
    aiState: !completed ? 'unavailable' : parsed ? 'parsed' : none ? 'none' : unparsed ? 'unparsed' : legacy ? 'legacy' : 'unavailable',
    aiOverview: parsed || legacy || (unparsed && pin.hasAiOverview === true) ? true : none ? false : null,
    named: parsed ? bool(presence.named) : null,
    featured, listingCited, websiteCited: website,
    possibleWebsiteCitation: parsed && presence.websiteCited === 'unverified',
    aiExcerpt: completed ? optionalText(pin.aiOverviewText, 1800) : null,
    citedSites: completed ? stringList(parsed ? presence.citedSites : pin.aiCitations) : [],
    topResults: completed ? stringList(pin.topCompetitors) : [],
    fingerprint: sha256(pin.evidenceSha256), recordingFingerprint: sha256(pin.verifiedRecordingSha256),
    hasRecording: completed && Boolean(scopedKey(pin.videoUrl, scan.id)), hasRawEvidence: completed && Boolean(scopedKey(pin.dumpsTarUrl, scan.id)),
    reportUrl: '/scans/' + encodeURIComponent(scan.id),
  };
}

/** Freeze only a safe, bounded projection. The hash changes for a changed result, including a rerun. */
export function buildOfficeScanSnapshot(scan: OfficeScanInput, frozenAt: string): OfficeScanSnapshot {
  if (!['COMPLETED', 'PARTIAL'].includes(scan.status)) throw new Error('Office needs a completed or partially completed scan.');
  if (!scan.id || !scan.userId || !scan.keyword || !scan.targetBusiness) throw new Error('The scan is missing its account or target identity.');
  if (!iso(frozenAt)) throw new Error('Office snapshot time is invalid.');
  if (!Number.isInteger(scan.gridSize) || scan.gridSize < 1 || !finite(scan.spacingKm) || scan.spacingKm <= 0 || !finite(scan.centerLat) || Math.abs(scan.centerLat) > 90 || !finite(scan.centerLng) || Math.abs(scan.centerLng) > 180) throw new Error('The scan contains an invalid sampling configuration.');
  if (!Number.isInteger(scan.totalPins) || scan.totalPins < 1 || scan.totalPins > MAX_PINS || scan.pins.length > MAX_PINS) throw new Error('Office supports at most 225 points per assignment.');
  if (!scan.pins.some((p) => p.status === 'COMPLETED')) throw new Error('This scan has no completed points to analyze.');
  const ids = new Set<string>(), anchors = new Set<string>();
  for (const pin of scan.pins) {
    if (!pin.id || ids.has(pin.id)) throw new Error('The scan contains duplicate or missing point identities.');
    if (pin.scanId && pin.scanId !== scan.id) throw new Error('The scan contains evidence from a different scan.');
    if (!Number.isInteger(pin.rowIdx) || !Number.isInteger(pin.colIdx) || pin.rowIdx < 0 || pin.colIdx < 0 || !finite(pin.lat) || Math.abs(pin.lat) > 90 || !finite(pin.lng) || Math.abs(pin.lng) > 180) throw new Error('The scan contains an invalid point anchor.');
    const anchor = `${pin.rowIdx}:${pin.colIdx}`;
    if (anchors.has(anchor)) throw new Error('The scan contains duplicate point anchors.');
    ids.add(pin.id); anchors.add(anchor);
  }
  if (scan.pins.length > scan.totalPins) throw new Error('The scan contains more points than its declared scope.');
  const content = {
    version: OFFICE_SNAPSHOT_VERSION as 1, scanId: scan.id, userId: scan.userId,
    business: text(scan.targetBusiness), keyword: text(scan.keyword, 2000), surface: text(scan.targetType, 100), status: scan.status,
    createdAt: iso(scan.createdAt), completedAt: iso(scan.completedAt),
    configuration: {
      targetKgmid: optionalText(scan.targetKgmid), targetPlaceId: optionalText(scan.targetPlaceId), targetDomain: optionalText(scan.targetDomain),
      gridSize: scan.gridSize, spacingKm: scan.spacingKm, centerLat: scan.centerLat, centerLng: scan.centerLng, totalPins: scan.totalPins,
      trackAiOverviews: scan.trackAiOverviews === true, network: text(scan.network), phoneModel: text(scan.phoneModel),
      ispMode: text(scan.ispMode), isps: stringList(scan.isps, 25).sort(),
    },
    pins: [...scan.pins].sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx).map((p) => pinProjection(p, scan)),
    artifacts: Object.fromEntries(scan.pins.map((p) => [p.id, artifactProjection(p, scan.id)])),
  };
  const digest = hash(content), id = 'snapshot_' + digest;
  return { ...content, id, hash: digest, frozenAt: iso(frozenAt)!, pins: content.pins.map((p) => ({ ...p, id: `${id}:${p.pinId}` })) };
}

/** Reject a mutated or malformed manifest before a worker treats it as an authoritative input. */
export function validateOfficeSnapshot(snapshot: OfficeScanSnapshot): boolean {
  if (snapshot.version !== OFFICE_SNAPSHOT_VERSION || !Array.isArray(snapshot.pins) || snapshot.pins.length > MAX_PINS || snapshot.id !== 'snapshot_' + snapshot.hash) return false;
  const { id: _id, hash: digest, frozenAt: _frozenAt, ...content } = snapshot;
  void _id; void _frozenAt;
  return hash({ ...content, pins: content.pins.map((p) => ({ ...p, id: '' })) }) === digest
    && snapshot.pins.every((p) => p.id === `${snapshot.id}:${p.pinId}`);
}

const localKnown = (p: OfficeEvidence) => p.localRankState === 'observed' || p.localRankState === 'not_found';
const top3 = (p: OfficeEvidence) => p.rank !== null && p.rank <= 3;
function metric(key: string, label: string, all: OfficeEvidence[], eligible: (p: OfficeEvidence) => boolean, matches: (p: OfficeEvidence) => boolean, note: string): OfficeMetric {
  const included = all.filter(eligible), numerator = included.filter(matches).length;
  return { key, label, numerator, denominator: included.length, percent: percentage(numerator, included.length), excluded: all.length - included.length, note };
}

function snapshotMetrics(pins: OfficeEvidence[]): OfficeMetric[] {
  return [
    metric('local_top3', 'Local top 3', pins, localKnown, top3, 'Completed points with a local ranking result. No-local-result and unavailable points are excluded.'),
    metric('ai_overview', 'AI Overview appeared', pins, (p) => p.aiOverview !== null, (p) => p.aiOverview === true, 'Only points with confirmed AI Overview presence or confirmed absence are included.'),
    metric('ai_named', 'Named in AI answer', pins, (p) => p.aiState === 'parsed' && p.named !== null, (p) => p.named === true, 'Only readable AI answers with a known named-in-prose flag are included.'),
    metric('ai_featured', 'Featured in AI answer', pins, (p) => p.aiState === 'parsed' && p.featured !== null, (p) => p.featured === true, 'Only readable AI answers with a known featured placement are included.'),
    metric('ai_listing', 'Google listing cited', pins, (p) => p.aiState === 'parsed' && p.listingCited !== null, (p) => p.listingCited === true, 'A Google listing source is different from a business name appearing in prose.'),
    metric('ai_website', 'Website cited', pins, (p) => p.aiState === 'parsed' && p.websiteCited !== null, (p) => p.websiteCited === true, 'Only verified website ownership is counted; possible website matches are excluded.'),
  ];
}

function compatibility(current: OfficeScanSnapshot, baseline: OfficeScanSnapshot): string[] {
  const reasons: string[] = [], a = current.configuration, b = baseline.configuration;
  if (current.userId !== baseline.userId) reasons.push('The snapshots belong to different accounts.');
  if (current.id === baseline.id) reasons.push('The baseline is the same frozen result.');
  if (normalized(current.keyword) !== normalized(baseline.keyword)) reasons.push('The searches differ.');
  if (current.surface !== baseline.surface) reasons.push('The capture surfaces differ.');
  if (normalized(current.business) !== normalized(baseline.business) || a.targetKgmid !== b.targetKgmid || a.targetPlaceId !== b.targetPlaceId || a.targetDomain !== b.targetDomain) reasons.push('The business identity or identity-matching configuration differs.');
  if (a.network !== b.network || a.phoneModel !== b.phoneModel || a.ispMode !== b.ispMode || JSON.stringify(a.isps) !== JSON.stringify(b.isps)) reasons.push('The network or device configuration differs.');
  if (a.trackAiOverviews !== b.trackAiOverviews) reasons.push('The AI capture setting differs.');
  if (a.gridSize !== b.gridSize || a.spacingKm !== b.spacingKm || a.centerLat !== b.centerLat || a.centerLng !== b.centerLng || a.totalPins !== b.totalPins) reasons.push('The sampling layout differs.');
  const anchors = (s: OfficeScanSnapshot) => s.pins.map((p) => [p.row, p.column, p.lat, p.lng]);
  if (JSON.stringify(anchors(current)) !== JSON.stringify(anchors(baseline))) reasons.push('The point anchors differ or are missing.');
  if (!current.completedAt || !baseline.completedAt || new Date(baseline.completedAt).getTime() >= new Date(current.completedAt).getTime()) reasons.push('The baseline is not verified as an earlier completed result.');
  return [...new Set(reasons)];
}

export function analyzeOfficeSnapshot(snapshot: OfficeScanSnapshot, baseline?: OfficeScanSnapshot | null): OfficeAnalysisReport {
  if (!validateOfficeSnapshot(snapshot)) throw new Error('The frozen Office evidence has changed or is invalid.');
  if (baseline && !validateOfficeSnapshot(baseline)) throw new Error('The baseline evidence has changed or is invalid.');
  if (baseline && baseline.userId !== snapshot.userId) throw new Error('Office cannot compare evidence across accounts.');
  const pins = snapshot.pins, done = pins.filter((p) => p.status === 'COMPLETED');
  const coverage = { total: snapshot.configuration.totalPins, completed: done.length, failed: pins.filter((p) => p.status === 'FAILED').length, other: snapshot.configuration.totalPins - done.length - pins.filter((p) => p.status === 'FAILED').length, withCaptureTime: done.filter((p) => p.capturedAt).length };
  const metrics = snapshotMetrics(pins);
  const findings: OfficeFinding[] = [];
  const add = (finding: Omit<OfficeFinding, 'id' | 'evidencePinIds' | 'evidenceIds'>, evidence: OfficeEvidence[]) => {
    // Every finding has inspectable source evidence; recommendation does not authorize an action.
    if (!evidence.length) return;
    findings.push({ ...finding, id: 'finding_' + hash({ snapshotId: snapshot.id, title: finding.title }).slice(0, 24), evidencePinIds: evidence.map((p) => p.pinId), evidenceIds: evidence.map((p) => p.id) });
  };
  const local = metrics[0];
  if (local.denominator) add({ kind: 'observation', severity: 'info', title: 'Local visibility baseline', statement: `${snapshot.business} appears in the local top 3 at ${local.numerator} of ${local.denominator} eligible points (${local.percent}%).`, metricKey: local.key }, pins.filter(localKnown));
  const weak = pins.filter((p) => localKnown(p) && !top3(p));
  if (weak.length) add({ kind: 'recommendation', severity: 'opportunity', title: 'Points to inspect', statement: `${weak.length} eligible point${weak.length === 1 ? ' is' : 's are'} outside the local top 3. Review the captured competitors and search results before choosing a change.`, recommendedAction: 'Inspect these receipts and compare the visible businesses, services, and result format.' }, weak);
  const named = metrics.find((m) => m.key === 'ai_named')!, listing = metrics.find((m) => m.key === 'ai_listing')!, website = metrics.find((m) => m.key === 'ai_website')!;
  if (named.denominator) add({ kind: 'observation', severity: 'info', title: 'Named in AI answers', statement: `The business is named in answer prose at ${named.numerator} of ${named.denominator} readable AI-answer points with a known naming result.`, metricKey: named.key }, pins.filter((p) => p.aiState === 'parsed' && p.named !== null));
  if (listing.denominator) add({ kind: 'observation', severity: 'info', title: 'Listing citations', statement: `The Google listing is cited as a source at ${listing.numerator} of ${listing.denominator} readable AI-answer points with a known listing-source result.`, metricKey: listing.key }, pins.filter((p) => p.aiState === 'parsed' && p.listingCited !== null));
  if (website.denominator) add({ kind: 'observation', severity: 'info', title: 'Website citations', statement: `The business's verified website is cited at ${website.numerator} of ${website.denominator} readable AI-answer points with a known website-source result.`, metricKey: website.key }, pins.filter((p) => p.aiState === 'parsed' && p.websiteCited !== null));
  const possible = pins.filter((p) => p.possibleWebsiteCitation);
  if (possible.length) add({ kind: 'recommendation', severity: 'attention', title: 'Confirm website ownership', statement: `${possible.length} point${possible.length === 1 ? ' contains' : 's contain'} a possible website citation that is not verified as belonging to this business.`, recommendedAction: 'Confirm the business website before treating these sources as verified citations.' }, possible);
  const limitations: string[] = [];
  if (coverage.completed < coverage.total) limitations.push(`${coverage.completed} of ${coverage.total} points completed. Failed and unavailable points are not confirmed absence.`);
  const noLocalCount = pins.filter((p) => p.localRankState === 'no_local_results').length;
  if (noLocalCount) limitations.push(`${noLocalCount} point(s) had no local result list and are excluded from the local-ranking denominator.`);
  const invalidLocalCount = done.filter((p) => p.localRankState === 'unavailable').length;
  if (invalidLocalCount) limitations.push(`${invalidLocalCount} completed point(s) contain an unavailable or invalid ranking result and are excluded from the local-ranking denominator.`);
  const aiUnknown = done.filter((p) => p.aiState === 'unparsed' || p.aiState === 'unavailable').length;
  if (!snapshot.configuration.trackAiOverviews && done.every((p) => p.aiOverview === null)) limitations.push('AI Overview capture was not requested for this scan. AI metrics are unavailable rather than zero.');
  else if (aiUnknown) limitations.push(`${aiUnknown} completed point(s) lack a readable AI capture. Unknown AI outcomes are not counted as negative results.`);
  const legacy = done.filter((p) => p.aiState === 'legacy').length;
  if (legacy) limitations.push(`${legacy} point(s) contain legacy AI readings; separate naming, listing, and website citation results cannot be verified from those flags.`);
  if (coverage.withCaptureTime < coverage.completed) limitations.push(`Verified capture time is unavailable for ${coverage.completed - coverage.withCaptureTime} completed point(s). Snapshot time is when Office froze the records, not when the phone searched.`);
  limitations.push('This brief describes captured observations. It does not establish why results changed or predict traffic, calls, or revenue.');
  limitations.push('Receipt excerpts and metrics are frozen in this assignment. The original scan link opens the current scan record, which may later be rerun.');
  let comparison: OfficeComparison | null = null;
  if (baseline) {
    const reasons = compatibility(snapshot, baseline);
    comparison = { baselineSnapshotId: baseline.id, currentSnapshotId: snapshot.id, compatible: !reasons.length, reasons, pairedPoints: 0, excludedPoints: coverage.total, metrics: [] };
    if (!reasons.length) {
      const before = new Map(baseline.pins.map((p) => [`${p.row}:${p.column}`, p]));
      const paired = pins.map((p) => ({ current: p, baseline: before.get(`${p.row}:${p.column}`)! })).filter((p) => localKnown(p.current) && localKnown(p.baseline));
      comparison.pairedPoints = paired.length; comparison.excludedPoints = coverage.total - paired.length;
      if (paired.length) {
        const was = paired.filter((p) => top3(p.baseline)).length, now = paired.filter((p) => top3(p.current)).length;
        const delta = Math.round((now - was) / paired.length * 1000) / 10;
        comparison.metrics.push({ key: 'local_top3', label: 'Local top 3 on matched points', before: was, after: now, denominator: paired.length, beforePercent: percentage(was, paired.length)!, afterPercent: percentage(now, paired.length)!, changePercentagePoints: delta });
        add({ kind: 'comparison', severity: delta < 0 ? 'attention' : 'info', title: 'Comparable local visibility', statement: `Across the same ${paired.length} eligible points, local top-3 presence moved from ${was}/${paired.length} to ${now}/${paired.length} (${delta > 0 ? '+' : ''}${delta} percentage points).`, metricKey: 'local_top3' }, paired.flatMap((p) => [p.baseline, p.current]));
      } else limitations.push('No local-ranking points are valid on both sides of this comparison.');
      limitations.push('The paired comparison is an observed difference between these snapshots, not a causal effect or a sustained trend.');
    } else limitations.push('The selected baseline is not comparable: ' + reasons.join(' '));
  } else limitations.push('No comparable baseline was selected. This is a single-scan review; no gain or decline is claimed.');
  const hasGaps = coverage.completed < coverage.total || invalidLocalCount > 0 || (snapshot.configuration.trackAiOverviews && aiUnknown > 0) || legacy > 0 || coverage.withCaptureTime < coverage.completed || Boolean(comparison && !comparison.compatible);
  const summary = `${coverage.completed} of ${coverage.total} points completed for “${snapshot.keyword}”. ` + (local.denominator ? `${snapshot.business} is in the local top 3 at ${local.numerator}/${local.denominator} eligible points. ` : 'No eligible local-ranking points are available. ') + (website.denominator ? `Verified website citations appear at ${website.numerator}/${website.denominator} readable AI-answer points. ` : '') + (baseline && comparison?.compatible ? 'The saved comparison uses only matching, valid points.' : 'This establishes a captured visibility baseline.');
  const evidence = baseline && comparison?.compatible ? [...pins, ...baseline.pins] : pins;
  const report: OfficeAnalysisReport = { version: OFFICE_ANALYSIS_VERSION, snapshotId: snapshot.id, scanId: snapshot.scanId, business: snapshot.business, keyword: snapshot.keyword, surface: snapshot.surface, generatedAt: snapshot.frozenAt, summary, status: hasGaps ? 'completed_with_gaps' : 'complete', coverage, metrics, findings, evidence, limitations, comparison };
  if (!validateOfficeAnalysis(report, snapshot, baseline)) throw new Error('Office report evidence validation failed.');
  return report;
}

/** No claim may point outside the frozen evidence loaded for this assignment. */
export function validateOfficeAnalysis(report: OfficeAnalysisReport, snapshot: OfficeScanSnapshot, baseline?: OfficeScanSnapshot | null): boolean {
  const allowed = new Map([...snapshot.pins, ...(baseline && baseline.userId === snapshot.userId ? baseline.pins : [])].map((p) => [p.id, p]));
  return report.snapshotId === snapshot.id && report.scanId === snapshot.scanId && report.findings.every((f) => f.evidenceIds.length > 0 && f.evidenceIds.length === f.evidencePinIds.length && f.evidenceIds.every((id, i) => allowed.get(id)?.pinId === f.evidencePinIds[i]))
    && report.evidence.every((p) => allowed.has(p.id) && canonical(allowed.get(p.id)) === canonical(p))
    && canonical(report.metrics) === canonical(snapshotMetrics(snapshot.pins));
}

// Stable aliases for callers using the shorter names in the initial runtime sketch.
export const buildOfficeSnapshot = buildOfficeScanSnapshot;
export const buildOfficeAnalysis = analyzeOfficeSnapshot;
