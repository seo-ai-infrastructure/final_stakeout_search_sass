import WhiteLabelServices from '@/components/WhiteLabelServices';

export const metadata = { title: 'White-Label Services | Stakeout Search', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Its parent services layout authenticates the catalog and all detail routes. */
export default function Page() {
  return <WhiteLabelServices />;
}
