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
  const dashboard = assembleChromeHtml(template, report.data, report.evidence, nonce);
  const executive = await buildExecutiveReportParts(scope, report);
  return appendExecutivePrintLayout(dashboard, executive.markup, executive.styles);
}
