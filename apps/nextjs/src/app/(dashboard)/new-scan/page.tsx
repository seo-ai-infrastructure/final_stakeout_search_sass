import Builder from '@/app/admin/new-map-scan/Builder';
import { workspace, builderProps } from '@/app/admin/new-map-scan/workspace';
import { usesClassic } from '@/app/admin/new-map-scan/routing';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { InputError } from '@stakeout/core/grid';
import { NewScanWizard } from '@/components/NewScanWizard';
import { CONVERSATION_SCAN_PATH, requestsConversationScan } from '@/lib/conversationScanPath';
import { intelligenceLabAccess } from '@/lib/intelligenceLab';

export default async function NewScanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { surface } = params;
  const initialLoop = requestsConversationScan(surface);
  let loopAvailable = false;
  let membershipUnavailable = false;

  try {
    loopAvailable = (await intelligenceLabAccess()).member;
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHORIZED') {
      redirect('/login?next=' + encodeURIComponent(initialLoop ? CONVERSATION_SCAN_PATH : '/new-scan'));
    }
    membershipUnavailable = !(error instanceof InputError && error.status === 403);
  }

  if (initialLoop && !loopAvailable) {
    return (
      <section className="mx-auto max-w-3xl p-8">
        <h1 className="text-2xl font-semibold">AI Conversation Loop</h1>
        <p className="mt-3 text-slate-300">
          {membershipUnavailable
            ? 'We couldn’t check your Intelligence Lab membership. Please try again.'
            : 'An active Intelligence Lab membership is required to run these scans.'}
        </p>
        {membershipUnavailable ? (
          <a className="mt-4 inline-block underline" href={CONVERSATION_SCAN_PATH}>
            Try again
          </a>
        ) : (
          <Link className="mt-4 inline-block underline" href="/intelligence-lab">
            Open Intelligence Lab
          </Link>
        )}
      </section>
    );
  }

  if (!initialLoop && !usesClassic(params)) {
    const account = await workspace();
    if (!account) redirect('/login?next=%2Fnew-scan');
    const props = await builderProps(account);
    return <Builder key={account.key} {...props} loopPath={loopAvailable ? CONVERSATION_SCAN_PATH : undefined} />;
  }
  return (
    <NewScanWizard
      key={initialLoop ? 'loop' : 'standard'}
      loopAvailable={loopAvailable}
      initialLoop={initialLoop}
    />
  );
}
