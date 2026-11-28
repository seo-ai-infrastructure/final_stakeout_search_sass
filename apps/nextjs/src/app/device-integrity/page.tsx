import type { Metadata } from 'next';
import '@/components/marketing/siteFonts';
import DeviceIntegrityPage from '@/components/integrity/DeviceIntegrityPage';

const title = 'Device Integrity Report | Unrooted Android Verification | Stakeout Search';
const description = 'How Stakeout Search captures real mobile Google local pack and AI Overview rankings: unrooted, signed-in Android phones that pass all three tiers of Google Play Integrity, with the screenshots to show it.';

export const metadata: Metadata = { title, description, openGraph: { title, description, type: 'article' } };

/** The Device Integrity Report: the checks run on the phones themselves, and what each one shows. */
export default function DeviceIntegrity() {
  // POCKET_TEST=off takes the $1 test down, and its buttons here with it.
  return <DeviceIntegrityPage pocket={process.env.POCKET_TEST !== 'off'} />;
}
