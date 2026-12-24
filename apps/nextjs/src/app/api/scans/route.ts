import { db } from '@stakeout/db';
import { customerStudioEnabled, privateReportConfiguration, studioScanEligible } from '@/lib/privateReportAccess';
import { isAgent } from '@/lib/acting';
import { getAuthenticatedUser, getSignedInUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { accountListings, clientMerges } from '@stakeout/core/clients';
import { branchReader, clientName } from '@stakeout/core/clientNames';
import { scanPlace } from '@stakeout/core/grid';
import { platformScanBindings } from '@stakeout/core/platformClients';
export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    const config = privateReportConfiguration();
    // A team session can resolve to the owner for billing, but cannot see private shortcuts.
    const privateWorkspace = config?.ownerId === user.id && !isAgent()
      && (await getSignedInUser()).id === config?.ownerId && user.role !== 'BLOCKED';
    const studioEnabled = privateWorkspace || customerStudioEnabled(user, isAgent());
    const scans = await db.gridScan.findMany({
      where: { userId: user.id, targetType: { not: 'mobile_conversation' } },
      select: {
        id: true,
        targetType: true,
        keyword: true,
        targetBusiness: true,
        targetKgmid: true,
        city: true,
        stateCode: true,
        centerLat: true,
        centerLng: true,
        campaignId: true,
        status: true,
        totalPins: true,
        completedPins: true,
        failedPins: true,
        createdAt: true,
        solv: true,
        scheduleType: true,
        scheduleCron: true,
        gridSize: true,
        creditsCharged: true,
        creditsRefunded: true,
        speed: true,
        runAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    // The client each scan belongs to: its business name, after this account's merges.
    const [merges, known] = await Promise.all([clientMerges(user.id), accountListings(user.id)]);
    const branchOf = branchReader(known, merges);
    // Only branches that share a name are told apart by place: looked up once each, where last scanned.
    const places = new Map<string, string>();
    const placed = (scan: Parameters<typeof scanPlace>[0], listing: Parameters<typeof branchOf>[0]) => {
      const { shared, ...branch } = branchOf(listing);
      if (shared && !places.has(branch.key)) places.set(branch.key, scanPlace(scan));
      return { ...branch, place: places.get(branch.key) ?? '' };
    };
    const bindings = await platformScanBindings(user.id, scans.map((scan) => scan.id));
    return Response.json({
      merges,
      ...(privateWorkspace ? { privateWorkspace: true } : {}),
      scans: scans.map(({targetType, targetKgmid, city, stateCode, centerLat, centerLng, ...s}, i) => ({
        ...(studioEnabled && studioScanEligible({targetType, ...s})
          ? { studio: true } : {}),
        ...s,
        client: clientName(s.targetBusiness, merges),
        branch: placed({ city, stateCode, centerLat, centerLng }, { targetBusiness: s.targetBusiness, targetKgmid }),
        clientId: bindings[s.id]?.clientId ?? null,
        locationId: bindings[s.id]?.locationId ?? null,
        prevScanId:
          scans
            .slice(i + 1)
            .find(
              (p) =>
                p.campaignId === s.campaignId &&
                ['PARTIAL', 'COMPLETED'].includes(p.status),
            )?.id ?? null,
      })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
