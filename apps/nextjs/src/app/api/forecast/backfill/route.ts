// Backfill with AIO-weighted LVS, feature overlap, and per-pin SERP volatility.

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

function delta(a: number | null | undefined, b: number | null | undefined) {
  if (a == null || b == null) return 0;
  return Math.abs(a - b);
}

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

  // Index prior pin state by user+keyword+row+col
  const prior = new Map<string, any>();

  let created = 0;
  let updated = 0;

  for (const scan of scans) {
    const pins = scan.pins.filter(p => p.status === 'COMPLETED');
    if (!pins.length) continue;

    const n = pins.length;
    let volSum = 0;
    let volN = 0;

    const pinVols: number[] = [];

    for (const p of pins) {
      const key = `${scan.userId}|${scan.keyword}|${p.rowIdx}|${p.colIdx}`;
      const prev = prior.get(key);
      let vol = 0;

      if (prev) {
        // Local pack rank delta
        vol += delta(p.rankFound, prev.rankFound) * 2;
        // AIO presence flip
        if (p.hasAiOverview !== prev.hasAiOverview) vol += 15;
        if (p.targetCitedInAi !== prev.targetCitedInAi) vol += 20;
        // AI place delta
        const curPos = (p.proxyMeta as any)?.aiPosition;
        const prevPos = prev.aiPosition;
        vol += delta(curPos, prevPos) * 3;
      }

      pinVols.push(Math.min(100, vol));
      if (prev) { volSum += vol; volN++; }
      prior.set(key, {
        rankFound: p.rankFound,
        hasAiOverview: p.hasAiOverview,
        targetCitedInAi: p.targetCitedInAi,
        aiPosition: (p.proxyMeta as any)?.aiPosition ?? null,
      });
    }

    const avgVolatility = volN ? Math.min(100, volSum / volN) : 0;

    const top3 = pins.filter(p => p.rankFound != null && p.rankFound <= 3).length;
    const soLv = (top3 / n) * 100;
    const aioCited = pins.filter(p => p.targetCitedInAi).length;
    const aioCiteRate = (aioCited / n) * 100;
    const lvs = soLv * 0.5 + aioCiteRate * 0.5;

    const data = {
      userId: scan.userId,
      scanId: scan.id,
      campaignId: scan.campaignId,
      keyword: scan.keyword,
      targetBusiness: scan.targetBusiness,
      rowIdx: 0,
      colIdx: 0,
      lat: scan.centerLat,
      lng: scan.centerLng,
      asOfTimestamp: scan.completedAt ?? scan.createdAt,
      features: {
        pins: n,
        soLv,
        aioCiteRate,
        lvs,
        avgVolatility,
        highVolPins: pinVols.filter(v => v > 30).length,
      },
      receiptLineage: { scanIds: [scan.id], pinCount: n },
      soLvQ50: lvs,
      baselineSoLv: soLv,
      uncertaintyReason: avgVolatility > 40 ? 'high_serp_volatility' : avgVolatility > 15 ? 'moderate_volatility' : null,
      modelVersion: 'v4-volatility',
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
