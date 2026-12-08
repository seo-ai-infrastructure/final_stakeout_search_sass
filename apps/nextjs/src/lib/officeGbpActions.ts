import { createHash } from 'node:crypto';
import { InputError } from '@stakeout/core/grid';
import { problemWith } from '@stakeout/core/gbp';
import { emptyDraft, postProblem } from '@stakeout/core/gbpPosts';
import { needsReply, readReview, replyProblem } from '@stakeout/core/gbpReviews';
import type { OfficeSpecialistDraft } from '@stakeout/core/officeSpecialistTypes';
import { getAuthenticatedUser } from '@/lib/auth';
import { postproxy } from '@/lib/postproxy';
import { readOfficeGbpLocation, type OfficeGbpUser } from '@/lib/officeGbp';

export type OfficePreparedGbpAction = {
  draft: OfficeSpecialistDraft;
  text: string;
  fingerprint: string;
  preview: { kind: OfficeSpecialistDraft['kind']; destination: string; originalText: string | null; text: string; note: string };
};

/**
 * Read-only preparation for a saved Office draft. The caller must load the draft from the
 * account-owned saved report, never accept its destination/originalText from the browser.
 */
export async function prepareOfficeGbpAction(user: OfficeGbpUser, draft: OfficeSpecialistDraft, inputText: unknown): Promise<OfficePreparedGbpAction> {
  if (!draft || !['review_reply', 'post', 'description'].includes(draft.kind) || !draft.destination) throw new InputError('This saved draft cannot be published.', 400);
  if (typeof inputText !== 'string' || !inputText.trim()) throw new InputError('Review the text before approving this draft.');
  const text = inputText.trim();
  if (text.length > 5000) throw new InputError('This draft is too long.');
  const target = await readOfficeGbpLocation(user, draft.destination);
  if (String(target.location.title ?? '').trim() !== draft.destination.label.trim()) throw new InputError('The listing name has changed since this brief was captured. Create a new GBP assignment before publishing.', 409);
  let originalText: string | null = null;
  if (draft.kind === 'description') {
    originalText = String(target.location.profile?.description ?? '').trim();
    if (typeof draft.originalText !== 'string' || originalText !== draft.originalText) throw new InputError('The listing description has changed since this draft was created. Create a new GBP assignment to avoid overwriting a newer edit.', 409);
    const problem = problemWith(target.location, { description: text });
    if (problem) throw new InputError(problem);
    if (text === originalText) throw new InputError('The listing already has this description.', 409);
  } else if (draft.kind === 'review_reply') {
    const reviewId = draft.destination.reviewId;
    if (!reviewId || !/^[A-Za-z0-9_-]{3,80}$/.test(reviewId)) throw new InputError('This saved review is invalid.', 400);
    const review = readReview(await postproxy('/api/profiles/' + encodeURIComponent(target.profileId) + '/comments/' + encodeURIComponent(reviewId)));
    if (!review || review.id !== reviewId || review.location !== target.locationId || review.deleted) throw new InputError('This review is no longer available on the selected listing.', 409);
    originalText = review.reply?.text.trim() ?? null;
    if (!needsReply(review) || draft.originalText === undefined || originalText !== draft.originalText) throw new InputError('This review has a newer reply or no longer needs a reply. Refresh the review inbox before publishing.', 409);
    const problem = replyProblem(text);
    if (problem) throw new InputError(problem);
  } else {
    const problem = postProblem({ ...emptyDraft(), body: text });
    if (problem) throw new InputError(problem);
  }
  const fingerprint = createHash('sha256').update(JSON.stringify({ userId: user.id, draftId: draft.id, kind: draft.kind, profileId: target.profileId, locationId: target.locationId, reviewId: draft.destination.reviewId ?? null, originalText, text })).digest('hex');
  return { draft, text, fingerprint, preview: { kind: draft.kind, destination: draft.destination.label, originalText, text, note: draft.kind === 'post' ? 'Publish one standard update to this Google listing now. No other social destination is selected.' : draft.kind === 'review_reply' ? 'Publish this reply publicly on the selected Google review.' : 'Replace this listing’s description with the reviewed text.' } };
}

/**
 * Execute only after the API's durable approval ledger has exclusively claimed this action.
 * There is deliberately no retry here: ambiguous provider failures must be reconciled by a
 * person instead of risking a duplicate post/reply. Existing provider routes retain their
 * own access checks, edit history, validation, and read-after-write behavior.
 */
export async function executeOfficeGbpAction(user: OfficeGbpUser, prepared: OfficePreparedGbpAction, request: Request): Promise<{ status: number; result: unknown }> {
  const current = await getAuthenticatedUser();
  if (current.id !== user.id || current.role !== user.role) throw new InputError('The active account changed. Reload Office before approving work.', 409);
  const fresh = await prepareOfficeGbpAction(user, prepared.draft, prepared.text);
  if (fresh.fingerprint !== prepared.fingerprint) throw new InputError('The proposed change changed. Review it again before publishing.', 409);
  const destination = prepared.draft.destination;
  const call = (path: string, body: unknown) => new Request(new URL(path, request.url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let response: Response;
  if (prepared.draft.kind === 'description') {
    const route = await import('@/app/api/admin/gbp/update/route');
    response = await route.POST(call('/api/admin/gbp/update', { profile: destination.profileId, location: destination.locationId, change: { description: prepared.text } }));
  } else if (prepared.draft.kind === 'review_reply') {
    const route = await import('@/app/api/admin/gbp/reviews/route');
    response = await route.POST(call('/api/admin/gbp/reviews', { profile: destination.profileId, review: destination.reviewId, body: prepared.text }));
  } else {
    const route = await import('@/app/api/admin/gbp/posts/route');
    response = await route.POST(call('/api/admin/gbp/posts', { profile: destination.profileId, location: destination.locationId, draft: { ...emptyDraft(), body: prepared.text }, google: true, outlets: [] }));
  }
  let result: unknown;
  try { result = await response.json(); }
  catch { throw new Error('The provider response could not be read. Check the Google profile before retrying.'); }
  if (response.ok) {
    const body = result && typeof result === 'object' ? result as Record<string, unknown> : {};
    const confirmed = prepared.draft.kind === 'description'
      ? typeof body.id === 'string' && ['SENT', 'LIVE'].includes(String(body.status))
      : prepared.draft.kind === 'review_reply'
        ? body.sent === true
        : body.post && typeof body.post === 'object' && typeof (body.post as { id?: unknown }).id === 'string';
    if (!confirmed || body.error) throw new Error('The provider did not confirm the outcome. Check the Google profile before retrying.');
  }
  return { status: response.status, result };
}
