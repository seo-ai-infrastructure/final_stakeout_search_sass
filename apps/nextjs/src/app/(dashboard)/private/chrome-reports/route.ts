import { db } from '@stakeout/db';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { privateReportConfiguration, privateReportIndexResponse } from '@/lib/privateReportAccess';
import { assetDataUrl, chromeReportAsset } from '@/lib/private-reports/chromeReportAssets';
import {
  PRIVATE_CHROME_PAGE_SIZE, privateChromeIndexQuery, privateChromeIndexWhere,
  privateChromeSummarySelect, renderPrivateChromeIndex,
} from '@/lib/private-reports/privateChromeIndex';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

/** Standalone preview workspace. The existing scan list, report UI and creator stay unchanged. */
export async function GET(request: Request) {
  return privateReportIndexResponse({
    config: privateReportConfiguration(), agent: isAgent(), getViewer: getSignedInUser,
    render: async ({ ownerId }) => {
      const query = privateChromeIndexQuery(new URL(request.url));
      const where = privateChromeIndexWhere(ownerId, query);
      const total = await db.gridScan.count({ where });
      query.page = Math.min(query.page, Math.max(1, Math.ceil(total / PRIVATE_CHROME_PAGE_SIZE)));
      const [scans, logo] = await Promise.all([
        db.gridScan.findMany({
          where, select: privateChromeSummarySelect,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: PRIVATE_CHROME_PAGE_SIZE, skip: (query.page - 1) * PRIVATE_CHROME_PAGE_SIZE,
        }),
        chromeReportAsset('brand.svg'),
      ]);
      return renderPrivateChromeIndex({ scans, total, query, logoDataUrl: assetDataUrl(logo, 'image/svg+xml') });
    },
  });
}
