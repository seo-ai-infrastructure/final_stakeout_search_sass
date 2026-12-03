import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import { RefundPolicy } from '@/components/marketing/Legal';

export const metadata: Metadata = {
  title: 'Return & Refund Policy | Stakeout Search',
  description: 'Refund policy for Stakeout Search (Marketing Divine LLC, Lakeland, FL): all sales final, failed scan points returned automatically, cancel any time with no fee.',
  alternates: { canonical: 'https://www.stakeoutsearch.com/refund-policy' },
};

export default function Page() {
  return <RefundPolicy />;
}
