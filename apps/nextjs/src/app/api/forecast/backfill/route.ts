// Backfill with LVS, overlap, volatility, and competition pressure.

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function POST(req: NextRequest) {
  const expected = process.env.BACKFILL_SECRET;
  if (!expected) return NextResponse.json({ error: 'backfill disabled' }, { status: 410 });
  if (req.headers.get('x-backfill-secret') !== expected) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const force = new URL(req.url).searchParams.get('force') === '1';

  const scans = await db.gridScan.findMany({
    where: { status: 'COMPLETED' },
    include: { pins: { where: { status: 'COMPLETED' } } },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });

  const prior = new Map<string, any>();
  let created = 0, updated = 0;

  for (const scan of scans) {
    const pins = scan.pins.filter(p => p.status === 'COMPLETED');
    if (!pins.length) continue;
    const n = pins.length;

    let volSum = 0, volN = 0;
    const competitorCounts = new Map<string, number>();
    let pinsWithStrongComp = 0;

    for (const p of pins) {
      const key = `${scan.userId}|${scan.keyword}|${p.rowIdx}|${p.colIdx}`;
      const prev = prior.get(key);
      let vol = 0;
      if (prev) {
        if (p.rankFound != null && prev.rankFound != null) vol += Math.abs(p.rankFound - prev.rankFound) * 2;
        if (p.hasAiOverview !== prev.hasAiOverview) vol += 15;
        if (p.targetCitedInAi !== prev.targetCitedInAi) vol += 20;
      }
      if (prev) { volSum += vol; volN++; }
      prior.set(key, { rankFound: p.rankFound, hasAiOverview: p.hasAiOverview, targetCitedInAi: p.targetCitedInAi });

      // Competition from topCompetitors
      const comps = (p.topCompetitors as string[] | null) ?? [];
      if (comps.length >= 2 && (p.rankFound == null || p.rankFound > 3)) pinsWithStrongComp++;
      for (const c of comps.slice(0, 3)) {
        const name = c.trim();
        if (name) competitorCounts.set(name, (competitorCounts.get(name) ?? 0) + 1);
      }
    }

    const topCompetitors = [...competitorCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, pins: count, share: Math.round((count / n) * 100) }));

    const competitionPressure = (pinsWithStrongComp / n) * 100;
    const avgVolatility = volN ? Math.min(100, volSum / volN) : 0;

    const top3 = pins.filter(p => p.rankFound != null && p.rankFound <= 3).length;
    const soLv = (top3 / n) * 100;
    const aioCited = pins.filter(p => p.targetCitedInAi).length;
    const aioCiteRate = (aioCited / n) * 100;
    const lvs = soLv * 0.45 + aioCiteRate * 0.35 + (100 - competitionPressure) * 0.2;

    const data = {
      userId: scan.userId,
      scanId: scan.id,
      campaignId: scan.campaignId,
      keyword: scan.keyword,
      targetBusiness: scan.targetBusiness,
      rowIdx: 0, colIdx: 0,
      lat: scan.centerLat, lng: scan.centerLng,
      asOfTimestamp: scan.completedAt ?? scan.createdAt,
      features: {
        pins: n, soLv, aioCiteRate, lvs,
        avgVolatility,
        competitionPressure,
        topCompetitors,
      },
      receiptLineage: { scanIds: [scan.id], pinCount: n },
      soLvQ50: lvs,
      baselineSoLv: soLv,
      competitorBreakoutProb: competitionPressure / 100,
      uncertaintyReason: avgVolatility > 40 ? 'high_serp_volatility' : competitionPressure > 60 ? 'high_competition' : null,
      modelVersion: 'v5-competition',
    };

    const existing = await db.forecast.findFirst({ where: { scanId: scan.id } });
    if (existing && !force) continue;
    if (existing && force) {
      await db.forecast.update({ where: { id: existing.id }, data });
      updated++;
    } else {
      await db.forecast.create({ data });
      created++;
    }
  }

  return NextResponse.json({ created, updated, scanned: scans.length });
}
