import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import TestLab from '@/components/marketing/TestLab';
import { fulfilPaypal, fulfilStripe, labState, type LabReceipt } from '@/lib/lab';
import { LAB, labOpen } from '@/lib/labOffer';
import { InputError } from '@stakeout/core/grid';

/** /lab: the Stakeout Test Lab. Open to everyone; a buyer comes back here from PayPal or Stripe. */
export const metadata: Metadata = {
  title: 'Office Beta + Test Lab with 3 Months Prepaid | Stakeout Search',
  description: 'Prepay three months of Stakeout Search and get limited Stakeout Office beta access opening December 7–13, plus the Test Lab and mastermind free. Enrollment closes December 7 at 11:45 PM Eastern.',
  alternates: { canonical: '/lab' },
};
export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ paypal?: string; token?: string; paid?: string }> }) {
  const q = await searchParams;
  let receipt: LabReceipt | null = null, problem: string | null = null;
  try {
    if (q.paypal && typeof q.token === 'string') receipt = await fulfilPaypal(q.token);
    else if (typeof q.paid === 'string') receipt = await fulfilStripe(q.paid);
  } catch (e) {
    problem = e instanceof InputError ? e.message : 'We could not confirm that payment just now. If you were charged, email support@stakeoutsearch.com and we will sort it out.';
    if (!(e instanceof InputError)) console.error('[lab] return not confirmed:', (e as Error).message);
  }
  const state = await labState().catch(() => ({ open: labOpen(), paypal: false, stripe: false, foundingLeft: LAB.foundingSeats - LAB.foundingTaken, left: {} }));
  return <TestLab state={state} receipt={receipt} problem={problem} />;
}
