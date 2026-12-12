import { privateReportJson } from './mapChromeReport';

/** The template contains presentation only. Every data value enters through escaped JSON. */
export function assembleChromeHtml(template: string, data: unknown, evidence: unknown, nonce: string): string {
  if (!/^[A-Za-z0-9+/=]+$/.test(nonce)) throw new Error('Invalid report nonce');
  if (/__(?:CSS|JS|LOGO|MAP|FONT_REGULAR|FONT_BOLD)__/.test(template)
    || (template.match(/__DATA__/g) ?? []).length !== 1
    || (template.match(/__EVIDENCE__/g) ?? []).length !== 1) throw new Error('Incomplete report template');
  const json = { __DATA__: privateReportJson(data), __EVIDENCE__: privateReportJson(evidence) };
  return template
    .replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`)
    .replace(/__DATA__|__EVIDENCE__/g, token => json[token as keyof typeof json]);
}
