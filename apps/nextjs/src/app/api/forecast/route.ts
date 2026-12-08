// apps/nextjs/src/app/api/forecast/route.ts
// Simple GET for the ForecastPanel. Returns the latest forecast for a pin.

import { NextRequest, NextResponse } from "next/server";
import { db } from "@stakeout/db";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const scanId = searchParams.get("scanId");
  const row = Number(searchParams.get("row"));
  const col = Number(searchParams.get("col"));

  if (!scanId || Number.isNaN(row) || Number.isNaN(col)) {
    return NextResponse.json({ error: "scanId, row, col required" }, { status: 400 });
  }

  const forecast = await db.forecast.findFirst({
    where: { scanId, rowIdx: row, colIdx: col },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ forecast });
}
