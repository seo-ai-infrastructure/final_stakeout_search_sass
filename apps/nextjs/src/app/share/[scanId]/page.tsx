import type { Metadata } from 'next';
import { accountNames } from '@stakeout/core/clients';
import { redirect } from 'next/navigation';
import { chromeShare } from '@/lib/chromeShare';
import { headers } from 'next/headers';
import { GeoGridDashboard } from '@/components/GeoGridDashboard';
import { hostOf } from '@stakeout/core/brandHost';
import { brandForShare } from '@/lib/brandShare';
import { db } from '@stakeout/db';
import { sharePreview } from '@/lib/sharePreview';
import { reportEvidenceQuery, type ReportEvidenceQuery } from '@/lib/reportEvidenceQuery';

/**
 * What a pasted share link shows in Facebook, Slack or iMessage: the scan's own business, market and
 * keyword, read here on the server (the report itself loads in the browser). A white-labelled report
 * carries the customer's name and logo, and never ours.
 */
export async function generateMetadata({ params }: { params: Promise<{ scanId: string }> }): Promise<Metadata> {
  try {
    const token = (await params).scanId;
    const { allowed, brand } = await brandForShare(token, hostOf(await headers()));
    if (!allowed) return {};
    const scan = await db.gridScan.findFirst({ where: { shareToken: token }, select: { userId: true, targetBusiness: true, targetKgmid: true, keyword: true, city: true, stateCode: true, totalPins: true, network: true, targetType: true } });
    const branded: Metadata = brand ? { ...(brand.logo ? { icons: { icon: brand.logo } } : {}), robots: { index: false, follow: false } } : {};
    if (!scan) return brand ? { title: `${brand.name} · Local visibility report`, description: `Local search visibility report from ${brand.name}.`, ...branded } : {};
    const names = await accountNames(scan.userId);
    return { ...sharePreview({ ...scan, targetBusiness: names.name(scan) }, brand?.name ?? null), ...branded };
  } catch {
    return {};
  }
}

export default async function Page({ params, searchParams }: { params: Promise<{ scanId: string }>; searchParams: Promise<ReportEvidenceQuery> }) {
  const [route, query] = await Promise.all([params, searchParams]);
  const token = route.scanId;
  const host = hostOf(await headers());
  const scope = query.classic === '1' ? null : await chromeShare(token, host).catch(() => null);
  if (scope) {
    const { initialPin, initialTab } = reportEvidenceQuery(query);
    let fragment = initialTab === 'evidence' ? '#evidence' : '';
    if (initialPin) {
      const pin = await db.gridPin.findFirst({
        where: { id: initialPin, scanId: scope.scanId, status: 'COMPLETED' },
        select: { rowIdx: true, colIdx: true },
      });
      if (pin) fragment = '#recording/R' + (pin.rowIdx + 1) + 'C' + (pin.colIdx + 1);
    }
    redirect('/share/' + token + '/report-v2' + fragment);
  }
  return <GeoGridDashboard identifier={route.scanId} shared {...reportEvidenceQuery(query)} />;
}
