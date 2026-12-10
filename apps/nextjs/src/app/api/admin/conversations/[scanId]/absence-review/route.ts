import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE, TURN_IDS } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { parseAbsenceReview } from '@/lib/conversationAbsenceReview';
import { readConversationObservations } from '@/lib/conversationEvidence';
import { loadOwnedConversationScan } from '@/lib/conversationScanAccess';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req:Request, c:{params:Promise<{scanId:string}>}) {
  try {
    const scan = await loadOwnedConversationScan((await c.params).scanId,{reviewAsIndividual:true});
    const origin = req.headers.get('origin');
    if ((origin && origin !== new URL(req.url).origin) || req.headers.get('sec-fetch-site') === 'cross-site') throw new InputError('Review requires the signed-in report.',403);
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new InputError('Send a JSON turn review.',415);
    const review = parseAbsenceReview(await req.json());
    const pin = scan.pins.find(p=>p.id===review.pinId);
    if (!pin) throw new InputError('Point unavailable.',404);

    const progress = pin.insights?.conversation?.progress;
    const {observations} = await readConversationObservations({...scan,pins:[pin]},[],req.signal);
    const row = observations.find(value=>value.turn===review.turn);
    if (!progress || !row?.absenceReviewKey || row.absenceReviewKey !== review.evidenceKey)
      throw new InputError('The turn or its evidence changed. Refresh the report before reviewing.',409);

    const turnId = TURN_IDS[review.turn-1];
    const entry = JSON.stringify({evidenceKey:review.evidenceKey, reviewedBy:scan.userId, reviewedAt:new Date().toISOString()});
    // Compare the authoritative capture snapshot at write time. Concurrent reviews change only
    // their own turn in the live JSON object; confirmation retries preserve the original review.
    const changed = await db.$executeRaw`
      UPDATE "GridPin" p
      SET insights = CASE
        WHEN ${review.action}::text = 'clear' THEN p.insights #- ARRAY['conversationAbsenceReviews', ${turnId}]::text[]
        WHEN p.insights->'conversationAbsenceReviews'->${turnId}::text->>'evidenceKey' = ${review.evidenceKey}
          AND p.insights->'conversationAbsenceReviews'->${turnId}::text->>'reviewedBy' = ${scan.userId}
          THEN p.insights
        ELSE jsonb_set(p.insights, '{conversationAbsenceReviews}',
          (CASE WHEN jsonb_typeof(p.insights->'conversationAbsenceReviews') = 'object'
            THEN p.insights->'conversationAbsenceReviews' ELSE '{}'::jsonb END) ||
            jsonb_build_object(${turnId}::text, ${entry}::jsonb))
      END
      FROM "GridScan" s JOIN "User" u ON u.id = s."userId"
      WHERE p.id = ${pin.id} AND p."scanId" = s.id AND s.id = ${scan.id}
        AND s."targetType" = ${CONVERSATION_SURFACE} AND s."targetBusiness" = ${scan.targetBusiness}
        AND u.id = ${scan.userId} AND u.role = 'ADMIN'
        AND s.status = ${scan.status} AND p.status = ${pin.status}
        AND (p.insights->'conversation'->'progress') = ${JSON.stringify(progress)}::jsonb`;
    if (changed !== 1) throw new InputError('The turn or its evidence changed. Refresh the report before reviewing.',409);
    return Response.json({ok:true},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
  } catch (error) { return errorResponse(error); }
}
