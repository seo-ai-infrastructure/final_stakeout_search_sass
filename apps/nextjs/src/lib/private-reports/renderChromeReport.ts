import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from '@stakeout/db';
import { scanPageReport } from '@/lib/reports';
import type { PrivateReportConfig } from '@/lib/privateReportAccess';
import { mapPrivateChromeReport, type ChromeReportInput, type MapProjection } from './mapChromeReport';
import { assembleChromeHtml } from './assembleChromeHtml';

// This is the extent of the unannotated basemap asset, not a saved scan or any pin coordinates.
const BASEMAP_PROJECTION: MapProjection = {
  zoom: 13, pixelWidth: 1440, pixelHeight: 1000,
  worldPixelOrigin: { x: 570480, y: 877797 },
};

async function asset(name: string) {
  for (const directory of ['src/lib/private-reports/assets', 'apps/nextjs/src/lib/private-reports/assets']) {
    try { return await readFile(path.join(process.cwd(), directory, name)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  throw new Error('Private report design unavailable');
}

async function readDesign() {
  const [html, css, js, logo, map, regular, bold] = await Promise.all([
    'report.html', 'report.css', 'report.js', 'brand.svg', 'basemap.webp', 'regular.woff', 'bold.woff',
  ].map(asset));
  const uri = (data: Buffer, mime: string) => `data:${mime};base64,${data.toString('base64')}`;
  const styles = css.toString('utf8')
    .replace('__FONT_REGULAR__', () => uri(regular, 'font/woff'))
    .replace('__FONT_BOLD__', () => uri(bold, 'font/woff'));
  return html.toString('utf8')
    .replace('__CSS__', () => styles)
    .replace('__JS__', () => js.toString('utf8'))
    .replace('__LOGO__', () => uri(logo, 'image/svg+xml'))
    .replace('__MAP__', () => uri(map, 'image/webp'));
}

// Cache only the generic design. Private data and rendered responses are never cached.
let design: Promise<string> | undefined;
function reportDesign() {
  return design ??= readDesign().catch(error => { design = undefined; throw error; });
}

/** Called only by the account-gated route. Repeating owner scope prevents a transfer race. */
export async function renderPrivateChromeReport(scope: PrivateReportConfig, nonce: string): Promise<string> {
  const where = { id: scope.scanId, userId: scope.ownerId };
  const [report, detailRows, template] = await Promise.all([
    scanPageReport(where, { admin: true, hydrateCensus: false }),
    db.gridPin.findMany({
      where: { scanId: scope.scanId, scan: { userId: scope.ownerId } },
      select: { id: true, insights: true, startedAt: true, updatedAt: true },
    }),
    reportDesign(),
  ]);
  if (report.targetType !== 'mobile_chrome') throw new Error('Private report requires a Chrome scan');
  const sourceUrl = `https://www.stakeoutsearch.com/scans/${encodeURIComponent(scope.scanId)}`;
  const result = mapPrivateChromeReport(report as ChromeReportInput, detailRows, {
    projection: BASEMAP_PROJECTION,
    sourceUrl,
    evidenceUrl: pinId => `${sourceUrl}?tab=evidence&pin=${encodeURIComponent(pinId)}`,
    timeZone: 'America/New_York',
  });
  // This preview's static basemap must never be used to misplace another scan's pins.
  if (result.data.pins.some(pin => pin.xNormalized < 0 || pin.xNormalized > 1 || pin.yNormalized < 0 || pin.yNormalized > 1)) {
    throw new Error('Scan lies outside this report basemap');
  }
  return assembleChromeHtml(template, result.data, result.evidence, nonce);
}
