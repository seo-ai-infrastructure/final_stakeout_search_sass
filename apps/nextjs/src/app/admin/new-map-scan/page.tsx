import { notFound } from 'next/navigation';
import { pilot } from './pilot';
import Builder from './Builder';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'New map scan · Stakeout Search', robots: { index: false, follow: false } };
export default async function PrivateMapScan() {
  const data = await pilot();
  if (!data) notFound();
  if (!data.sites.length)
    return (
      <p>
        Save a business in <a href="/new-scan">New scan</a> first.
      </p>
    );
  return (
    <Builder
      sites={data.sites}
      siteId={data.siteId}
      balance={data.balance}
      price={data.price}
      origin={{ lat: data.snapshot.lat, lng: data.snapshot.lng, label: data.snapshot.label }}
    />
  );
}
