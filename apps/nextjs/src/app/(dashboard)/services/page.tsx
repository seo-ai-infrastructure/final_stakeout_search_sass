import WhiteLabelServices from '@/components/WhiteLabelServices';

export const metadata = {
  title: 'Agency Partner Fulfillment | Stakeout Search',
  description: 'Backend local pack visibility execution built for agencies. We run real-device search and engagement workflows tied to local demand signals backed by verifiable telemetry and receipts your agency can stand behind.',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** Its parent services layout authenticates the catalog and all detail routes. */
export default function Page() {
  return <WhiteLabelServices />;
}
