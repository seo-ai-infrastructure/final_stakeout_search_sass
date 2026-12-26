import type { Metadata } from 'next';

/**
 * The title and link-preview tags of a shared report. "5G" is said only of a scan that ran on mobile
 * data; an older scan on home internet is a real-device report without it.
 */
export function sharePreview(scan: { targetBusiness: string; keyword: string; city: string; stateCode: string; totalPins: number; network: string; targetType?: string }, brandName: string | null): Metadata {
  const fiveG = scan.network === 'mobile' ? '5G ' : '';
  const market = [scan.city, scan.stateCode].filter(Boolean).join(', ');
  const apple = scan.targetType === 'mobile_apple';
  const title = `${scan.targetBusiness}${market ? ' · ' + market : ''} — ${apple ? 'Apple Maps Visibility Report' : `Real-Device ${fiveG}Visibility Report`}`;
  const ogTitle = `${scan.targetBusiness} (${scan.keyword}) — ${apple ? 'Apple Maps Report' : `Verified ${fiveG}Search Report`}`;
  const description = apple
    ? `Apple Maps search observations across ${scan.totalPins} neighborhood points, with captured business rankings, result lists, and original recordings where available.`
    : `Real Android phone captures across ${scan.totalPins} neighborhood pins—including Map Pack ranks, 1-Box panels, AI Overviews, and video receipts.`;
  return {
    title: { absolute: title },
    description,
    openGraph: { title: ogTitle, description, type: 'article', siteName: brandName ?? 'Stakeout Search' },
    twitter: { card: 'summary', title: ogTitle, description },
  };
}

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The same tags as HTML, for a shared report that is not a page of the app (Reporting 2.0). */
export function previewHead(scan: Parameters<typeof sharePreview>[0], brandName: string | null): string {
  const p = sharePreview(scan, brandName);
  const title = escapeHtml((p.title as { absolute: string }).absolute);
  const og = p.openGraph as { title: string; siteName: string };
  const description = escapeHtml(String(p.description));
  const social = escapeHtml(og.title);
  return `<title>${title}</title><meta name="description" content="${description}"><meta property="og:type" content="article"><meta property="og:site_name" content="${escapeHtml(og.siteName)}"><meta property="og:title" content="${social}"><meta property="og:description" content="${description}"><meta name="twitter:card" content="summary">`;
}
