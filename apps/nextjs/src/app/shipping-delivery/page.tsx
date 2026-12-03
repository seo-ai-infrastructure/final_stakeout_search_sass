import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import { DeliveryPolicy } from '@/components/marketing/Legal';

export const metadata: Metadata = {
  title: 'Shipping & Delivery | Stakeout Search',
  description: 'Instant digital delivery at $0.00: Stakeout Search is cloud-based software delivered electronically as soon as payment is confirmed.',
  alternates: { canonical: 'https://www.stakeoutsearch.com/shipping-delivery' },
};

export default function Page() {
  return <DeliveryPolicy />;
}
