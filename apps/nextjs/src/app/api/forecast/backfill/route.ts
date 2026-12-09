import { NextResponse } from 'next/server';

export function POST() {
  return NextResponse.json(
    { error: 'This endpoint is unavailable.' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  );
}
