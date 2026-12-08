// apps/nextjs/src/app/api/forecast/route.ts
// Simple GET for the ForecastPanel. Returns the latest forecast for a pin.

import { NextRequest, NextResponse } from "next/server";
import { db } from "@stakeout/db";
import { getAuthenticatedUser, readScope } from "@/lib/auth";
import { errorResponse } from "@/lib/api";

type ForecastReader = { findFirst(input: { where: { scanId: string; rowIdx: number; colIdx: number }; orderBy: { createdAt: "desc" } }): Promise<unknown> };

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
  const { searchParams } = new URL(req.url);
  const scanId = searchParams.get("scanId");
  const row = Number(searchParams.get("row"));
  const col = Number(searchParams.get("col"));

  if (!scanId || !Number.isInteger(row) || !Number.isInteger(col) || !searchParams.has("row") || !searchParams.has("col")) {
    return NextResponse.json({ error: "scanId, row, col required" }, { status: 400 });
  }

  const owned = await db.gridScan.findFirst({ where: { id: scanId, ...readScope(user) }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Scan unavailable." }, { status: 404 });
  const forecasts = (db as unknown as { forecast?: ForecastReader }).forecast;
  if (!forecasts || process.env.FORECAST_ENABLED !== "true") return NextResponse.json({ forecast: null, reason: "FORECAST_NOT_READY" }, { headers: { "Cache-Control": "no-store" } });
  const forecast = await forecasts.findFirst({
    where: { scanId, rowIdx: row, colIdx: col },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ forecast }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}
