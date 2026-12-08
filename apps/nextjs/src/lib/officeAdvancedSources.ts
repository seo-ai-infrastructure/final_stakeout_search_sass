import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { analyzeOfficeSnapshot, buildOfficeScanSnapshot } from '@stakeout/core/officeAnalysis';
import { buildOfficeAdvancedSnapshot, collectOfficeMapObservations, type OfficeAdvancedSnapshot } from '@stakeout/core/officeAdvancedSpecialists';
import type { OfficeAdvancedSpecialist, OfficeReportingSelection } from '@stakeout/core/officeSpecialistTypes';
import { collectOfficeReportingSnapshot } from './officeReportingSources';

type User = { id: string; role: string };
export type OfficeAdvancedScanSelection = { scanId: string; baselineScanId?: string };
export type OfficeAdvancedSelection = OfficeReportingSelection | OfficeAdvancedScanSelection;

/** Every source read is authorized before freezing. Workers receive no connection credentials. */
export async function collectOfficeAdvancedSnapshot(user: User, specialist: OfficeAdvancedSpecialist, selection: OfficeAdvancedSelection): Promise<OfficeAdvancedSnapshot> {
  if (specialist === 'data-science' || specialist === 'conversion') {
    const performanceSelection = selection as OfficeReportingSelection;
    if (specialist === 'conversion' && !performanceSelection.gaPropertyId) throw new InputError('Choose an authorized Analytics property for the conversion review.');
    const performance = await collectOfficeReportingSnapshot(user, performanceSelection, { daily: specialist === 'data-science', conversionRates: specialist === 'conversion' });
    const usable = new Set(performance.sources.filter(source => source.status === 'available' || source.status === 'partial').map(source => source.id));
    if (specialist === 'conversion' && (!usable.has('ga4') || !performance.metrics.some(metric => metric.id === 'ga4.sessions' && metric.value !== null))) {
      throw new InputError('The selected Analytics property could not provide sessions for the selected scope. Check access and the selected scope, then refresh its sources.', 409);
    }
    if (!performance.metrics.some(metric => metric.value !== null && metric.sourceIds.some(id => usable.has(id)))) {
      throw new InputError('No selected source returned usable measurements for this period. Check its dates and access before assigning an analysis.', 409);
    }
    return buildOfficeAdvancedSnapshot({ schemaVersion: 1, specialist, userId: user.id, subject: performance.subject, capturedAt: performance.capturedAt,
      scanId: performance.scanId, profileId: performance.profileId, locationId: performance.locationId, placeId: performance.placeId, performance });
  }

  const scanSelection = selection as OfficeAdvancedScanSelection;
  if (!scanSelection.scanId) throw new InputError('Choose a completed Google scan.');
  if (scanSelection.baselineScanId === scanSelection.scanId) throw new InputError('Choose a different, earlier scan as the comparison baseline.');
  const surfaces = specialist === 'ai-visibility' ? ['mobile_chrome', 'mobile_google', 'desktop_aimode'] : ['mobile_maps', 'mobile_chrome', 'mobile_google'];
  const readScan = (id: string) => db.gridScan.findFirst({
    where: { id, userId: user.id, status: { in: ['COMPLETED', 'PARTIAL'] }, completedPins: { gt: 0 }, targetType: { in: surfaces } },
    include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], take: 226 } },
  });
  const [scan, baselineScan] = await Promise.all([readScan(scanSelection.scanId), scanSelection.baselineScanId ? readScan(scanSelection.baselineScanId) : Promise.resolve(null)]);
  if (!scan) throw new InputError(specialist === 'ai-visibility'
    ? 'Choose a completed Google Search or AI Mode scan available in this account.'
    : 'Choose a completed Google Maps or Google Search scan available in this account.', 404);
  if (scanSelection.baselineScanId && !baselineScan) throw new InputError('The earlier Google scan is not available in this account or is not eligible for this specialist.', 404);
  const capturedAt = new Date().toISOString();
  const freeze = (candidate: Parameters<typeof buildOfficeScanSnapshot>[0], label: string) => {
    try { return buildOfficeScanSnapshot(candidate, capturedAt); }
    catch { throw new InputError(`The ${label} scan has incomplete or invalid saved evidence for Office. Inspect its receipts or choose another completed scan.`, 400); }
  };
  const current = freeze(scan, 'current');
  const baseline = baselineScan ? freeze(baselineScan, 'baseline') : undefined;
  if (specialist === 'ai-visibility' && !current.configuration.trackAiOverviews && current.surface !== 'desktop_aimode'
    && !current.pins.some(pin => pin.aiState === 'parsed' || pin.aiState === 'legacy' || pin.aiOverview === true)) {
    throw new InputError('Choose a Google scan with AI capture enabled or saved AI answer evidence. A local-ranking-only scan cannot measure AI visibility.');
  }
  if (baseline) {
    const comparison = analyzeOfficeSnapshot(current, baseline).comparison;
    if (!comparison?.compatible) throw new InputError('The baseline must use the same business identity, search, surface, network, device and grid, and must have completed earlier. ' + (comparison?.reasons.join(' ') ?? ''), 409);
  }
  return buildOfficeAdvancedSnapshot({ schemaVersion: 1, specialist, userId: user.id, subject: current.business, capturedAt,
    scanId: current.scanId, profileId: null, locationId: null, placeId: current.configuration.targetPlaceId, current,
    ...(baseline ? { baseline } : {}), ...(specialist === 'maps-onebox' ? { mapObservations: collectOfficeMapObservations(current, scan.pins) } : {}) });
}
