import { db, Prisma } from '@stakeout/db';
import { AI_FORECAST_MODEL, AI_FORECAST_SURFACES, AI_FORECAST_HORIZONS, aiForecastObservation, estimateAiForecast, type AiObservationScan } from '@stakeout/core/aiForecast';

export async function computeAiForecasts(scanId: string, completedAt: string) {
  const scan = await db.gridScan.findUnique({ where: { id: scanId }, include: { pins: { where: { status: 'COMPLETED' } } } });
  if (!scan || scan.status !== 'COMPLETED' || !scan.completedAt || scan.completedAt.toISOString() !== completedAt ||
    scan.failedPins !== 0 || scan.completedPins !== scan.totalPins || scan.pins.length !== scan.totalPins ||
    !AI_FORECAST_SURFACES.includes(scan.targetType)) return 0;
  const history = await db.gridScan.findMany({
    where: { userId: scan.userId, campaignId: scan.campaignId, keyword: scan.keyword, targetType: scan.targetType,
      status: 'COMPLETED', failedPins: 0, completedAt: { lt: scan.completedAt } },
    orderBy: { completedAt: 'desc' }, take: 29,
    include: { pins: { where: { status: 'COMPLETED' }, select: { rowIdx: true, colIdx: true, lat: true, lng: true, hasAiOverview: true, targetCitedInAi: true, insights: true } } },
  });
  const sources = [scan, ...history.filter(s => s.completedPins === s.totalPins && s.pins.length === s.totalPins)];
  const observations = sources.map(s => ({ timestamp: s.completedAt!, pins: s.pins.map(p => ({ ...p, observation: aiForecastObservation(p) })) }));
  const gridHistory: AiObservationScan[] = observations.map(s => ({ timestamp: s.timestamp, observations: s.pins.map(p => p.observation) }));
  const current = gridHistory[0].observations;
  const points = [{ rowIdx: -1, colIdx: -1, samples: gridHistory, current }, ...scan.pins.map(p => {
    // Exact coordinates: never combine unlike grids or re-centered point indices.
    const samples = observations.flatMap(s => {
      const match = s.pins.find(q => q.rowIdx === p.rowIdx && q.colIdx === p.colIdx && q.lat === p.lat && q.lng === p.lng);
      return match ? [{ timestamp: s.timestamp, observations: [match.observation] }] : [];
    });
    return { rowIdx: p.rowIdx, colIdx: p.colIdx, samples, current: [aiForecastObservation(p)] };
  })];
  const writes = AI_FORECAST_HORIZONS.flatMap(horizonDays => points.map(point => {
    const metrics = estimateAiForecast(point.samples, point.current, scan.completedAt!, horizonDays);
    const observed = { pins: point.current.length, triggered: point.current.filter(p => p.values.trigger).length,
      parsed: point.current.filter(p => p.reading === 'parsed').length, legacy: point.current.filter(p => p.reading === 'legacy').length,
      unread: point.current.filter(p => p.reading === 'unparsed').length };
    const data = { scanId, userId: scan.userId, campaignId: scan.campaignId, keyword: scan.keyword,
      rowIdx: point.rowIdx, colIdx: point.colIdx, horizonDays, asOfTimestamp: scan.completedAt!, sampleScans: point.samples.length,
      modelVersion: AI_FORECAST_MODEL, observed: observed as Prisma.InputJsonValue, metrics: metrics as unknown as Prisma.InputJsonValue };
    return db.aiForecast.upsert({ where: { scanId_rowIdx_colIdx_horizonDays: { scanId, rowIdx: point.rowIdx, colIdx: point.colIdx, horizonDays } }, update: data, create: data });
  }));
  await db.$transaction(writes);
  return writes.length;
}
