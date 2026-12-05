import WhiteLabelServices from '@/components/WhiteLabelServices';

export const metadata = {
  title: 'Agency Partner Fulfillment | Stakeout Search',
  description: 'Backend Local Pack & AI Search Execution Built for Agencies. Deploy real-device local demand signals, Google AI Overview visibility, and multi-turn answer engine visibility for your clients—backed by verifiable telemetry receipts your agency can present as its own.',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** Its parent services layout authenticates the catalog and all detail routes. */
export default function Page() {
  return <WhiteLabelServices />;
}
