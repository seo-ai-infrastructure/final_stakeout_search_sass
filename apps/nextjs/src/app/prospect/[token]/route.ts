import { embedLayout, embedPage, embedReport, embedTop } from '@/lib/embedHtml';
import { prospectView } from '@/lib/prospects';

export const dynamic = 'force-dynamic';

/**
 * GET /prospect/<token>: the page a prospect's draft links to. It is about the prospect alone: where
 * that business came up for the search, point by point, with its own numbers. The business the scan
 * was run for is never named here, in the page, its title or anywhere else, and the page carries no
 * preview metadata beyond that title. Not indexed.
 */
export async function GET(req: Request, c: { params: Promise<{ token: string }> }) {
  const dark = new URL(req.url).searchParams.get('theme') === 'dark';
  const v = await prospectView((await c.params).token).catch(() => null);
  if (!v) return embedPage(404, `${embedTop(null)}<p class="note">This page is not available.</p>`, dark, 'Local rankings');
  const r = v.data.row, place = [v.scan.city, v.scan.stateCode].filter(Boolean).join(', ');
  const s = { targetBusiness: v.name, keyword: v.scan.keyword, gridSize: v.scan.gridSize, completedAt: v.scan.completedAt, arp: r.averagePosition, solv: null, city: v.scan.city, stateCode: v.scan.stateCode, centerLat: v.scan.centerLat, centerLng: v.scan.centerLng, spacingKm: v.scan.spacingKm };
  const done = v.pins.filter((p) => p.status === 'COMPLETED').length;
  const layout = embedLayout(s, v.pins, dark);
  const stats: [string, string][] = [
    [r.points + ' of ' + done, 'Points it came up at'],
    [r.averagePosition === null ? '—' : r.averagePosition.toFixed(1), 'Average position there'],
    [r.inTop3 + ' of ' + done, 'Points in the top 3'],
    [r.lsaPoints || r.adPoints ? `${r.lsaPoints} / ${r.adPoints}` : 'None seen', 'Points with its Local Services Ads / Google Ads'],
  ];
  const title = `${v.name}: “${v.scan.keyword}”${place ? ' around ' + place : ''}`;
  return embedPage(200, embedReport(s, v.pins, null, null, layout, { stats, rankOnly: true, foot: 'Each pin is one real-phone search at that spot, showing where this business came up.' }), dark, title, layout?.map);
}
