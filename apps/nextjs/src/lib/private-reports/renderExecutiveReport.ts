import 'server-only';
import QRCode from 'qrcode';
import type { PrivateReportConfig } from '@/lib/privateReportAccess';
import { chromeReportAsset, assetDataUrl } from './chromeReportAssets';
import { loadPrivateChromeReport } from './loadChromeReport';
import { executiveSpotlightCandidates, executiveCaptureBadge } from './executiveReportModel';
import { executiveDocument, executiveMarkup } from './executiveHtml';
import { loadExecutiveReceipt } from './loadExecutiveReceipt';

async function readExecutiveDesign() {
  const [css, logo, map, regular, bold] = await Promise.all([
    chromeReportAsset('executive-report.css'), chromeReportAsset('brand.svg'), chromeReportAsset('basemap.webp'),
    chromeReportAsset('regular.woff'), chromeReportAsset('bold.woff'),
  ]);
  return {
    styles: css.toString('utf8')
      .replace('__FONT_REGULAR__', () => assetDataUrl(regular, 'font/woff'))
      .replace('__FONT_BOLD__', () => assetDataUrl(bold, 'font/woff')),
    logoDataUrl: assetDataUrl(Buffer.from(logo.toString('utf8').replaceAll('#F4F2ED', '#172638')), 'image/svg+xml'),
    mapDataUrl: assetDataUrl(map, 'image/webp'),
  };
}

// Generic branding and basemap only: private data and device captures are never cached.
let design: Promise<Awaited<ReturnType<typeof readExecutiveDesign>>> | undefined;
function executiveDesign() { return design ??= readExecutiveDesign().catch(error => { design = undefined; throw error; }); }

export async function buildExecutiveReportParts(scope: PrivateReportConfig, loaded?: Awaited<ReturnType<typeof loadPrivateChromeReport>>) {
  const report = loaded ?? await loadPrivateChromeReport(scope);
  const [assets, spotlights] = await Promise.all([
    executiveDesign(),
    Promise.all(executiveSpotlightCandidates(report).map(async candidate => {
      const row = report.detailRows.find(pin => `R${pin.rowIdx + 1}C${pin.colIdx + 1}` === candidate.locationId);
      const [receipt, qr] = await Promise.all([
        row ? loadExecutiveReceipt(scope, row) : Promise.resolve(null),
        QRCode.toString(candidate.receiptUrl, { type: 'svg', errorCorrectionLevel: 'M', margin: 4, color: { dark: '#172638', light: '#ffffff' } }),
      ]);
      return {
        ...candidate,
        imageDataUrl: receipt?.imageDataUrl,
        captureLabel: receipt?.captureLabel ?? 'Original recording available through the capture link',
        imageAlt: `Original mobile search receipt at ${candidate.locationId}; ${candidate.localLabel}; ${candidate.aiLabel}`,
        qrDataUrl: assetDataUrl(Buffer.from(qr), 'image/svg+xml'),
      };
    })),
  ]);
  const markup = executiveMarkup({
    data: report.data, evidence: report.evidence, ...assets, spotlights,
    captureBadge: executiveCaptureBadge(report.data.scan.captureNetwork),
    dashboardUrl: report.data.scan.sourceUrl + '/report-v2',
  });
  return { markup, styles: assets.styles, business: report.data.scan.business, spotlights };
}

/** This renderer is called lazily by the shared owner gate. */
export async function renderPrivateExecutiveReport(scope: PrivateReportConfig, nonce: string): Promise<string> {
  const { markup, styles, business } = await buildExecutiveReportParts(scope);
  return executiveDocument(markup, styles, business, nonce);
}
