import 'server-only';
import type { PrivateReportConfig } from '@/lib/privateReportAccess';
import { loadPrivateChromeReport } from './loadChromeReport';
import { reportDesign } from './chromeReportAssets';
import { assembleChromeHtml } from './assembleChromeHtml';
import { buildExecutiveReportParts } from './renderExecutiveReport';
import { appendExecutivePrintLayout } from './executiveHtml';

/** Called only by the account-gated route; owner scope is repeated in each data query. */
export async function renderPrivateChromeReport(scope: PrivateReportConfig, nonce: string): Promise<string> {
  const [report, template] = await Promise.all([loadPrivateChromeReport(scope), reportDesign()]);
  const executive = await buildExecutiveReportParts(scope, report);
  // These images have already passed the owner, scan, pin, source-video and digest checks.
  // Keep the same exact-coordinate proof in the interactive inspector and printed brief.
  const spotlights = executive.spotlights.map(({ qrDataUrl: _qr, ...receipt }) => receipt);
  const evidence = {
    ...report.evidence,
    pins: report.evidence.pins.map(pin => {
      const receipt = spotlights.find(item => item.locationId === pin.id && item.imageDataUrl);
      return receipt ? {
        ...pin,
        receiptStates: {
          ...pin.receiptStates,
          snapshot: { state: 'available', label: 'Reviewed video frame', source: 'validated_image_receipt' },
        },
      } : pin;
    }),
  };
  const dashboard = assembleChromeHtml(template.replace('__MAP__', () => report.basemap.dataUrl), { ...report.data, spotlights }, evidence, nonce);
  return appendExecutivePrintLayout(dashboard, executive.markup, executive.styles);
}
