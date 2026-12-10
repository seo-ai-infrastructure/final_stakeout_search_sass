import { SAFE_ID } from '@stakeout/core/conversationCapture';
import { lookupConversationRerun, quoteConversationRerun, requestConversationRerun } from '@stakeout/core/conversationRerun';
import { InputError } from '@stakeout/core/grid';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { wakeWorker } from '@stakeout/core/wake';
import { errorResponse } from '@/lib/api';
import { getSignedInUser } from '@/lib/auth';
import { conversationWorkerReadiness, withConversationLaunchLock } from '@/lib/conversationLaunch';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' };
type Context = { params: Promise<{scanId: string}> };

async function rerunOwner(context: Context) {
  const user = await getSignedInUser();
  if (user.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  const { scanId } = await context.params;
  if (!SAFE_ID.test(scanId)) throw new InputError('Conversation unavailable.', 404);
  return { scanId, userId: user.id };
}

function readConfirmation(value: unknown) {
  const input = value as { pinIds?: unknown; credits?: unknown; quoteKey?: unknown } | null;
  const ids = input?.pinIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 16 ||
      !ids.every((id): id is string => typeof id === 'string' && SAFE_ID.test(id)) || new Set(ids).size !== ids.length ||
      typeof input?.credits !== 'number' || !Number.isSafeInteger(input.credits) || input.credits < 0 ||
      typeof input.quoteKey !== 'string' || !/^[a-f0-9]{64}$/.test(input.quoteKey)) {
    throw new InputError('Confirm a current quote for the requested points.');
  }
  return { pinIds: ids, credits: input.credits, quoteKey: input.quoteKey };
}

function requestedPoint(req: Request) {
  const values = new URL(req.url).searchParams.getAll('pinId');
  if (!values.length) return undefined;
  if (values.length !== 1 || !SAFE_ID.test(values[0])) throw new InputError('Choose one valid point to rerun.');
  return values[0];
}

export async function GET(req: Request, context: Context) {
  try {
    const { scanId, userId } = await rerunOwner(context);
    return Response.json(await quoteConversationRerun(scanId, userId, requestedPoint(req)), { headers });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, context: Context) {
  try {
    const { scanId, userId } = await rerunOwner(context);
    const origin = req.headers.get('origin');
    if ((origin && origin !== new URL(req.url).origin) || req.headers.get('sec-fetch-site') === 'cross-site') {
      throw new InputError('Confirm the rerun from your signed-in report.', 403);
    }
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new InputError('Send a JSON rerun confirmation.', 415);
    }
    const requestKey = req.headers.get('Idempotency-Key');
    if (!requestKey || !requestKeyValid(requestKey)) throw new InputError('A valid rerun request key is required.');
    const confirmation = readConfirmation(await req.json());
    const selectedPinId = requestedPoint(req);
    if (selectedPinId !== undefined && (confirmation.pinIds.length !== 1 || confirmation.pinIds[0] !== selectedPinId)) {
      throw new InputError('Confirm only the point selected for this rerun.',409);
    }
    const replay = () => lookupConversationRerun(scanId, userId, confirmation, requestKey, selectedPinId);
    const previous = await replay();
    if (previous) return Response.json(previous, { status: 202, headers });

    const result = await withConversationLaunchLock(userId, async () => {
      const quote = await quoteConversationRerun(scanId, userId, selectedPinId);
      if (confirmation.quoteKey !== quote.quoteKey || confirmation.credits !== quote.credits ||
          confirmation.pinIds.length !== quote.pinIds.length || !confirmation.pinIds.every(id => quote.pinIds.includes(id))) {
        // Another request may have committed while we were acquiring the launch slot.
        const committed = await replay();
        if (committed) return committed;
        throw new InputError('The points or price changed. Refresh the quote before confirming.', 409);
      }
      const worker = await conversationWorkerReadiness();
      if (!worker.ready) throw new InputError(worker.reason ?? 'The conversation worker is unavailable.', 503);
      if (!worker.rerunPins || worker.version !== quote.templateVersion ||
          !worker.supportedPointCounts.some(count => count === quote.totalPins)) {
        throw new InputError('A compatible worker is required to rerun these conversation pins. Try again when it is ready.', 503);
      }
      return requestConversationRerun(scanId, userId, confirmation, requestKey, selectedPinId);
    });
    // The committed points are also picked up by the normal worker sweep if the wake signal is lost.
    await wakeWorker('conversation pin rerun').catch(() => undefined);
    return Response.json(result, { status: 202, headers });
  } catch (error) { return errorResponse(error); }
}
