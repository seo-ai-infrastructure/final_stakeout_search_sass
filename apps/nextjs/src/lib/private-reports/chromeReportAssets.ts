import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function chromeReportAsset(name: 'report.html' | 'report.css' | 'report.js' | 'brand.svg' | 'basemap.webp' | 'regular.woff' | 'bold.woff' | 'executive-report.css') {
  for (const directory of ['src/lib/private-reports/assets', 'apps/nextjs/src/lib/private-reports/assets']) {
    try { return await readFile(path.join(process.cwd(), directory, name)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  throw new Error('Private report design unavailable');
}

export const assetDataUrl = (data: Buffer, mime: string) => `data:${mime};base64,${data.toString('base64')}`;

async function readDesign() {
  const [html, css, js, logo, map, regular, bold] = await Promise.all([
    chromeReportAsset('report.html'), chromeReportAsset('report.css'), chromeReportAsset('report.js'),
    chromeReportAsset('brand.svg'), chromeReportAsset('basemap.webp'), chromeReportAsset('regular.woff'), chromeReportAsset('bold.woff'),
  ]);
  const styles = css.toString('utf8')
    .replace('__FONT_REGULAR__', () => assetDataUrl(regular, 'font/woff'))
    .replace('__FONT_BOLD__', () => assetDataUrl(bold, 'font/woff'));
  return html.toString('utf8')
    .replace('__CSS__', () => styles)
    .replace('__JS__', () => js.toString('utf8'))
    .replace('__LOGO__', () => assetDataUrl(logo, 'image/svg+xml'))
    .replace('__MAP__', () => assetDataUrl(map, 'image/webp'));
}

// Generic presentation only. No rendered report or scan data is cached.
let design: Promise<string> | undefined;
export function reportDesign() { return design ??= readDesign().catch(error => { design = undefined; throw error; }); }
