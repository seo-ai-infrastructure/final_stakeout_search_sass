import { analyzeOfficeSnapshot, type OfficeAnalysisReport, type OfficeEvidence } from './officeAnalysis';
import type { OfficeAdvancedSnapshot } from './officeAdvancedSpecialists';
import type { OfficeSpecialistMetric, OfficeSpecialistReport, OfficeSpecialistSource } from './officeSpecialistTypes';

export const numeric = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const nonnegative = (value: unknown): number | null => numeric(value) && value >= 0 ? value : null;
export const rounded = (value: number, places = 2): number => Math.round(value * 10 ** places) / 10 ** places;
export const proportion = (yes: number, total: number): number | null => total > 0 ? rounded(100 * yes / total) : null;
export const show = (value: number | null): string => value === null ? 'unavailable' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
export const unique = <T>(values: T[]): T[] => [...new Set(values)];
export const cellText = (value: unknown, limit = 2000): string => typeof value === 'string' ? value.slice(0, limit) : '';

export function advancedScanAnalysis(snapshot: OfficeAdvancedSnapshot): OfficeAnalysisReport | null {
  return snapshot.current ? analyzeOfficeSnapshot(snapshot.current, snapshot.baseline) : null;
}

export function advancedReportBase(snapshot: OfficeAdvancedSnapshot, title: string): OfficeSpecialistReport {
  const sources: OfficeSpecialistSource[] = [...(snapshot.performance?.sources ?? [])];
  for (const [id, scan] of [['scan-current', snapshot.current], ['scan-baseline', snapshot.baseline]] as const) {
    if (!scan) continue;
    const completed = scan.pins.filter(pin => pin.status === 'COMPLETED').length;
    sources.push({ id, label: id === 'scan-current' ? 'Current frozen scan receipts' : 'Baseline frozen scan receipts', kind: 'scans',
      status: completed < scan.configuration.totalPins ? 'partial' : 'available', capturedAt: scan.frozenAt,
      scope: `${scan.business} · ${scan.keyword} · ${scan.surface} · ${scan.scanId}`,
      note: `${completed}/${scan.configuration.totalPins} completed points. Receipt values are frozen for this assignment. Capture time, when verified, is recorded on each receipt; this ledger time is the freeze time.`,
      href: '/scans/' + encodeURIComponent(scan.scanId) });
  }
  return { schemaVersion: 1, specialist: snapshot.specialist, title, subject: snapshot.subject, generatedAt: snapshot.capturedAt,
    summary: '', ...(snapshot.performance ? { period: snapshot.performance.period } : {}), metrics: [], findings: [], tables: [], drafts: [], sources,
    limitations: [...(snapshot.performance?.limitations ?? [])], hasGaps: sources.some(source => source.status !== 'available'),
    ...(snapshot.current ? { evidence: [...snapshot.current.pins, ...(snapshot.baseline?.pins ?? [])] } : {}) };
}

export function finishAdvancedReport(report: OfficeSpecialistReport): OfficeSpecialistReport {
  report.limitations = unique(report.limitations);
  // All four specialists are analysis workflows. A recommendation does not create an external action.
  report.drafts = [];
  return report;
}

export function advancedMetric(id: string, label: string, value: number | null, previous: number | null,
  unit: OfficeSpecialistMetric['unit'], note: string, sourceIds: string[]): OfficeSpecialistMetric {
  return { id, label, value, previous, unit, note, sourceIds: unique(sourceIds) };
}

export function receiptIds(pins: OfficeEvidence[]): string[] {
  return unique(pins.map(pin => pin.id));
}

export function knownBoolean(pins: OfficeEvidence[], field: 'aiOverview' | 'named' | 'featured' | 'listingCited' | 'websiteCited') {
  const known = pins.filter(pin => pin.status === 'COMPLETED' && (field === 'aiOverview' || pin.aiState === 'parsed') && typeof pin[field] === 'boolean');
  const yes = known.filter(pin => pin[field] === true);
  return { known, yes, rate: proportion(yes.length, known.length), excluded: pins.length - known.length };
}
