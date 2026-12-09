// packages/db/scripts/backfillForecasts.ts
// One-off script: replay completed scans oldest-to-newest through computeAndPersistScanForecasts.
// Run with: npx tsx packages/db/scripts/backfillForecasts.ts

import { db } from '@stakeout/db';
import { computeAndPersistScanForecasts } from '../../../apps/worker/src/jobs/computeScanForecasts';

async function main() {
  const scans = await db.gridScan.findMany({
    where: { status: 'COMPLETED' },
    orderBy: { completedAt: 'asc' },
    include: { pins: true },
  });

  console.log(`Found ${scans.length} completed scans to backfill`);

  for (const scan of scans) {
    const completedPins = scan.pins.filter((p) => p.status === 'COMPLETED');
    if (!completedPins.length) continue;

    try {
      const result = await computeAndPersistScanForecasts({
        userId: scan.userId,
        campaignId: scan.campaignId,
        scanId: scan.id,
        keyword: scan.keyword,
        targetBusiness: scan.targetBusiness,
        surface: 'local_pack',
        intent: 'local_service',
        asOfTimestamp: scan.completedAt ?? scan.createdAt,
        horizonDays: 7,
        pins: completedPins.map((p) => ({
          rowIdx: p.rowIdx,
          colIdx: p.colIdx,
          lat: p.lat,
          lng: p.lng,
          gridPinId: p.id,
          rank: p.rankFound,
          isTop3: (p.rankFound ?? 99) <= 3,
          aioTriggered: p.hasAiOverview,
          aiPosition: (p.proxyMeta as any)?.aiPosition ?? null,
          oneBoxTriggered: false,
          jsonFile: `${p.id}.json`,
        })),
      });
      console.log(`Backfilled ${scan.id} → ${result.upsertedCount} rows (SoLV ${result.soLvQ50}%)`);
    } catch (err) {
      console.error(`Failed ${scan.id}:`, err);
    }
  }

  console.log('Backfill complete');
}

main().catch(console.error).finally(() => db.$disconnect());
