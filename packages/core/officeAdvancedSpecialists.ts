import { createHash } from 'node:crypto';
import { officeLocalResultObservation, validateOfficeSnapshot, type OfficeEvidence, type OfficeLocalResultFormat, type OfficePinInput, type OfficeScanSnapshot } from './officeAnalysis';
import { noLocalResults } from './localRank';
import { validateOfficeReportingSnapshot, type OfficeReportingSnapshot } from './officeReporting';
import { OFFICE_ADVANCED_SPECIALISTS, type OfficeAdvancedSpecialist, type OfficeSpecialistReport } from './officeSpecialistTypes';
import { buildOfficeDataScienceReport, buildOfficeConversionReport } from './officeAdvancedPerformance';
import { buildOfficeAiVisibilityReport, buildOfficeMapOneboxReport } from './officeAdvancedVisibility';

/** A bounded projection of explicit capture metadata, never a guess from a rank of one. */
export type OfficeMapObservation = {
  pinId: string;
  evidenceId: string;
  format: OfficeLocalResultFormat;
  oneBox: 'won' | 'other' | null;
};

/** Only authorized, frozen source projections reach a specialist worker. */
export type OfficeAdvancedSnapshot = {
  schemaVersion: 1;
  specialist: OfficeAdvancedSpecialist;
  userId: string;
  subject: string;
  capturedAt: string;
  scanId: string | null;
  profileId: string | null;
  locationId: string | null;
  placeId: string | null;
  performance?: OfficeReportingSnapshot;
  current?: OfficeScanSnapshot;
  baseline?: OfficeScanSnapshot;
  mapObservations?: OfficeMapObservation[];
  /** Covers the entire credential-free manifest, including explicit result-format observations. */
  hash: string;
};

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const short = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const time = (value: unknown): value is string => short(value, 80) && Number.isFinite(Date.parse(value));
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const digest = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');
const snapshotKeys = new Set(['schemaVersion', 'specialist', 'userId', 'subject', 'capturedAt', 'scanId', 'profileId', 'locationId', 'placeId', 'performance', 'current', 'baseline', 'mapObservations', 'hash']);
const reportingKeys = new Set(['schemaVersion', 'specialist', 'userId', 'capturedAt', 'subject', 'scanId', 'profileId', 'locationId', 'placeId', 'website', 'period', 'sources', 'metrics', 'tables', 'limitations']);
const scanKeys = new Set(['version', 'id', 'hash', 'frozenAt', 'scanId', 'userId', 'business', 'keyword', 'surface', 'status', 'createdAt', 'completedAt', 'configuration', 'pins', 'artifacts']);

export function isOfficeAdvancedSpecialist(value: unknown): value is OfficeAdvancedSpecialist {
  return typeof value === 'string' && (OFFICE_ADVANCED_SPECIALISTS as readonly string[]).includes(value);
}

function validScan(value: unknown, userId: string): value is OfficeScanSnapshot {
  return record(value) && Object.keys(value).every(key => scanKeys.has(key)) && value.userId === userId
    && time(value.frozenAt) && record(value.configuration) && record(value.artifacts)
    && Array.isArray(value.pins) && value.pins.length > 0
    && validateOfficeSnapshot(value as OfficeScanSnapshot);
}

/** Public receipt lookup is shared with the protected evidence endpoint; locators are not returned. */
export function officeAdvancedEvidence(snapshot: OfficeAdvancedSnapshot): OfficeEvidence[] {
  return [...(snapshot.current?.pins ?? []), ...(snapshot.baseline?.pins ?? [])];
}

/** Projects only the server collector's saved result-format flags and checks the frozen pin binding. */
export function collectOfficeMapObservations(
  current: OfficeScanSnapshot,
  pins: Pick<OfficePinInput, 'id' | 'status' | 'rankFound' | 'proxyMeta'>[],
): OfficeMapObservation[] {
  if (!validateOfficeSnapshot(current)) throw new Error('The frozen map evidence is invalid.');
  const expected = new Map(current.pins.map(pin => [pin.pinId, pin]));
  const supplied = new Map<string, typeof pins[number]>();
  for (const pin of pins) {
    if (!expected.has(pin.id) || supplied.has(pin.id)) throw new Error('Map observations must belong to the selected frozen scan.');
    const evidence = expected.get(pin.id)!;
    const rank = pin.status === 'COMPLETED' && !noLocalResults(pin.proxyMeta) && finite(pin.rankFound) && Number.isInteger(pin.rankFound) && pin.rankFound > 0 ? pin.rankFound : null;
    if (pin.status !== evidence.status || rank !== evidence.rank) throw new Error('The map capture changed after its receipt was frozen.');
    const projected = officeLocalResultObservation(pin.proxyMeta, pin.rankFound, pin.status);
    if ((evidence.resultFormat !== undefined && evidence.resultFormat !== projected.resultFormat)
      || (evidence.oneBox !== undefined && evidence.oneBox !== projected.oneBox)) throw new Error('The map result format changed after its receipt was frozen.');
    supplied.set(pin.id, pin);
  }
  return current.pins.map(evidence => {
    const pin = supplied.get(evidence.pinId);
    const projected = pin ? officeLocalResultObservation(pin.proxyMeta, pin.rankFound, pin.status) : { resultFormat: evidence.resultFormat ?? 'unknown', oneBox: evidence.oneBox ?? null };
    return { pinId: evidence.pinId, evidenceId: evidence.id, format: projected.resultFormat, oneBox: projected.oneBox };
  });
}

function validAdvancedContent(value: unknown): value is Omit<OfficeAdvancedSnapshot, 'hash'> {
  if (!record(value) || Object.keys(value).some(key => !snapshotKeys.has(key)) || value.schemaVersion !== 1
    || !isOfficeAdvancedSpecialist(value.specialist) || !short(value.userId, 100) || !value.userId
    || !short(value.subject, 500) || !value.subject.trim() || !time(value.capturedAt)) return false;
  for (const key of ['scanId', 'profileId', 'locationId', 'placeId']) {
    if (value[key] !== null && (!short(value[key], key === 'scanId' ? 100 : 200) || !value[key])) return false;
  }
  const performance = value.performance;
  if (performance !== undefined) {
    if (!record(performance) || Object.keys(performance).some(key => !reportingKeys.has(key))
      || !validateOfficeReportingSnapshot(performance) || performance.userId !== value.userId
      || performance.capturedAt !== value.capturedAt || performance.subject !== value.subject) return false;
    for (const key of ['scanId', 'profileId', 'locationId', 'placeId'] as const) if (performance[key] !== value[key]) return false;
    if (performance.sources.some(source => source.id === 'scan-current' || source.id === 'scan-baseline')) return false;
    // Daily series have one declared calendar anchor per row. Repeated days must not inflate evidence.
    for (const table of performance.tables.filter(table => ['gsc-daily', 'ga4-daily', 'gbp-daily'].includes(table.id))) {
      const dates = new Set<string>();
      for (const row of table.rows) {
        if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date < performance.period.from || row.date > performance.period.to || dates.has(row.date)) return false;
        dates.add(row.date);
        if (row.previousDate !== undefined && row.previousDate !== null) {
          const expected = new Date(Date.parse(row.date + 'T00:00:00Z') - performance.period.days * 86400000).toISOString().slice(0, 10);
          if (row.previousDate !== expected) return false;
        }
      }
    }
  }
  if (value.current !== undefined) {
    if (!validScan(value.current, value.userId) || value.current.scanId !== value.scanId) return false;
    if (!performance && value.subject !== value.current.business) return false;
    if (value.placeId && value.current.configuration.targetPlaceId && value.placeId !== value.current.configuration.targetPlaceId) return false;
  }
  if (value.baseline !== undefined && (!value.current || !validScan(value.baseline, value.userId) || value.baseline.id === value.current.id)) return false;
  if (value.specialist === 'data-science' || value.specialist === 'conversion') {
    if (!performance) return false;
  } else if (!value.current) return false;
  if (value.mapObservations !== undefined) {
    if (!value.current || !Array.isArray(value.mapObservations) || value.mapObservations.length > 225) return false;
    const pins = new Map((value.current as OfficeScanSnapshot).pins.map(pin => [pin.pinId, pin]));
    const ids = new Set<string>();
    for (const observation of value.mapObservations) {
      if (!record(observation) || Object.keys(observation).some(key => !['pinId', 'evidenceId', 'format', 'oneBox'].includes(key))
        || typeof observation.pinId !== 'string' || ids.has(observation.pinId)) return false;
      const pin = pins.get(observation.pinId);
      if (!pin || observation.evidenceId !== pin.id
        || !['local_finder', 'map_pack', 'single_business', 'no_local_results', 'ai_overview_list', 'unknown'].includes(String(observation.format))
        || ![null, 'won', 'other'].includes(observation.oneBox as null | string)) return false;
      if (observation.format !== 'unknown' && pin.status !== 'COMPLETED') return false;
      if ((pin.resultFormat !== undefined && observation.format !== pin.resultFormat) || (pin.oneBox !== undefined && observation.oneBox !== pin.oneBox)) return false;
      if (observation.oneBox !== null && (observation.format !== 'single_business'
        || (observation.oneBox === 'won' ? pin.rank !== 1 : pin.rank !== null))) return false;
      if (['no_local_results', 'ai_overview_list'].includes(String(observation.format)) && pin.localRankState !== 'no_local_results') return false;
      ids.add(observation.pinId);
    }
  }
  return JSON.stringify(value).length <= 3_000_000;
}

export function validateOfficeAdvancedSnapshot(value: unknown): value is OfficeAdvancedSnapshot {
  try {
    if (!record(value) || typeof value.hash !== 'string' || !/^[a-f0-9]{64}$/.test(value.hash) || !validAdvancedContent(value)) return false;
    const { hash, ...content } = value as OfficeAdvancedSnapshot;
    return digest(content) === hash;
  } catch { return false; }
}

/** Detaches the snapshot and binds every saved source to one specialist assignment. */
export function buildOfficeAdvancedSnapshot(input: Omit<OfficeAdvancedSnapshot, 'hash'>): OfficeAdvancedSnapshot {
  try {
    if (!validAdvancedContent(input)) throw new Error('invalid');
    const content = JSON.parse(JSON.stringify(input)) as Omit<OfficeAdvancedSnapshot, 'hash'>;
    const result = { ...content, hash: digest(content) };
    if (!validateOfficeAdvancedSnapshot(result)) throw new Error('invalid');
    return result;
  } catch { throw new Error('The advanced specialist snapshot is invalid, unbound, or incomplete.'); }
}

export function buildOfficeAdvancedReport(snapshot: OfficeAdvancedSnapshot): OfficeSpecialistReport {
  if (!validateOfficeAdvancedSnapshot(snapshot)) throw new Error('The advanced specialist evidence has changed or is invalid.');
  const frozen = JSON.parse(JSON.stringify(snapshot)) as OfficeAdvancedSnapshot;
  switch (frozen.specialist) {
    case 'data-science': return buildOfficeDataScienceReport(frozen);
    case 'conversion': return buildOfficeConversionReport(frozen);
    case 'ai-visibility': return buildOfficeAiVisibilityReport(frozen);
    case 'maps-onebox': return buildOfficeMapOneboxReport(frozen);
  }
}
