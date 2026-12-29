import { createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { isLocalPackSurface, packMetricRank, packRankReading } from '@stakeout/core/localRank';
import { pinAi } from '@stakeout/core/aiFlags';

/** The calling route must authorize the admin first. No share token or phone evidence leaves the server. */
export async function readSprintScan(id: string) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id))
    throw new InputError('Enter the scan ID from the private Stakeout report.');
  const s = await db.gridScan.findUnique({
    where: { id },
    select: {
      id: true, targetBusiness: true, targetPlaceId: true, targetKgmid: true,
      keyword: true, targetType: true, trackAiOverviews: true, completedAt: true,
      status: true, totalPins: true, completedPins: true, failedPins: true,
      pins: { take: 28, select: {
        lat: true, lng: true, status: true, rankFound: true, proxyMeta: true,
        topCompetitors: true, insights: true, hasAiOverview: true, targetCitedInAi: true,
      } },
    },
  });
  if (!s) throw new InputError('Scan not found.', 404);
  if (!isLocalPackSurface(s.targetType) || !s.trackAiOverviews)
    throw new InputError('Choose a mobile Chrome or Google app scan with AI Overviews enabled.');
  if (s.status !== 'COMPLETED' || !s.completedAt || s.totalPins !== 27 || s.completedPins !== 27 ||
      s.failedPins !== 0 || s.pins.length !== 27 || s.pins.some(p => p.status !== 'COMPLETED'))
    throw new InputError('Choose a finished scan with all 27 locations completed.');

  const coords = s.pins.map(p => JSON.stringify([p.lat, p.lng])).sort();
  if (new Set(coords).size !== 27) throw new InputError('The scan must cover 27 distinct locations.');
  const grid = createHash('sha256').update(JSON.stringify(coords)).digest('hex');
  let top = 0, ai = 0, unknownLocal = 0, unknownAi = 0, legacy = 0, sources = 0;
  for (const pin of s.pins) {
    const pack = packRankReading(pin, s.targetBusiness);
    const rank = packMetricRank(pack);
    if (pack.kind === 'unknown') unknownLocal++;
    else if (rank != null && rank >= 1 && rank <= 3) top++;

    // An Overview appearing is distinct from this business being named or featured.
    const a = pinAi(pin);
    if (a.state === 'legacy') legacy++;
    else if (a.state === 'unparsed' || pin.hasAiOverview !== (a.state === 'parsed')) unknownAi++;
    else if (a.named || a.featured) ai++;
    else if (a.visible) sources++;
  }
  const warnings: string[] = [];
  if (unknownLocal) warnings.push('Unconfirmed local results at ' + unknownLocal + ' of 27 locations. Verify the top-three count.');
  if (unknownAi) warnings.push('Unreadable or conflicting AI results at ' + unknownAi + ' of 27 locations. Verify the AI count.');
  if (legacy) warnings.push('Legacy AI results at ' + legacy + ' of 27 locations. Verify the business was named.');
  if (sources) warnings.push('Source-only AI citations at ' + sources + ' of 27 locations. Check the report for a named appearance.');
  return {
    id: s.id, business: s.targetBusiness, keyword: s.keyword, surface: s.targetType,
    at: s.completedAt.toISOString(), grid, identity: s.targetPlaceId?.trim() || s.targetKgmid?.trim() || '',
    top: unknownLocal ? null : top, ai: unknownAi || legacy || sources ? null : ai, warnings,
  };
}
