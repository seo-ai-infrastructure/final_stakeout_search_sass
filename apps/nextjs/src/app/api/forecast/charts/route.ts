import { NextResponse } from 'next/server';

export function GET() {
  return NextResponse.json(
    { error: 'Forecast charts are temporarily unavailable.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
