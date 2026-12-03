import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import { ContactPage } from '@/components/marketing/Legal';

export const metadata: Metadata = {
  title: 'Contact | Stakeout Search',
  description: 'Contact Stakeout Search (Marketing Divine LLC d/b/a Stakeout Search, Lakeland, FL): support@stakeoutsearch.com.',
  alternates: { canonical: 'https://www.stakeoutsearch.com/contact' },
};

export default function Page() {
  return <ContactPage />;
}
