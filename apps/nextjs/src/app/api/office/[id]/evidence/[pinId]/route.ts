import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeResponse } from '@/lib/officeAccess';
import { getOfficeEvidence } from '@stakeout/core/officeRuntime';
import { captureRecordingKey, recordingMetadataMatches } from '@stakeout/core/officeRecording';
import { InputError } from '@stakeout/core/grid';
import { bucket, r2 } from '@stakeout/core/r2';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, context: { params: Promise<{ id: string; pinId: string }> }) {
  try {
    const user = await getAuthenticatedUser();
    const { id, pinId } = await context.params;
    const saved = await getOfficeEvidence(user.id, id, pinId);
    if (!saved) throw new InputError('This receipt is not part of your assignment.', 404);
    const { evidence, artifact } = saved;
    const key = captureRecordingKey(evidence, artifact);
    const unavailable = (recordingNote: string) => officeResponse({ evidence, recordingUrl: null, recordingNote });
    if (!key) return unavailable('The saved summary is available. This legacy recording has no capture-specific path, so Office cannot confirm the original video.');
    if (artifact.metadataKey !== key.replace(/video\.mp4$/, 'meta.json')) return unavailable('The original recording metadata is not available in this saved capture.');
    try {
      const metadataObject = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: artifact.metadataKey }), { abortSignal: AbortSignal.timeout(8000) });
      if ((metadataObject.ContentLength ?? 0) > 1_000_000 || !metadataObject.Body) return unavailable('The recording metadata could not be verified.');
      const text = await metadataObject.Body.transformToString();
      if (text.length > 1_000_000 || !recordingMetadataMatches(JSON.parse(text), evidence, artifact)) return unavailable('The stored recording no longer matches the capture attached to this assignment.');
      const head = await r2().send(new HeadObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: AbortSignal.timeout(8000) });
      const recordingUrl = await getSignedUrl(r2(), new GetObjectCommand({ Bucket: bucket, Key: key,
        ...(head.VersionId && head.VersionId !== 'null' ? { VersionId: head.VersionId } : {}),
      }), { expiresIn: 300 });
      return officeResponse({ evidence, recordingUrl,
        recordingNote: 'Original recording from the capture path saved with this assignment. The capture metadata matches the saved receipt.',
      });
    } catch {
      return unavailable('The saved receipt is available. Its original recording is temporarily unavailable.');
    }
  } catch (error) { return errorResponse(error); }
}
