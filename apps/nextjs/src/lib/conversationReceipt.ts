import { createHash } from 'node:crypto';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { bucket, r2 } from '@stakeout/core/r2';
import { ARTIFACT_NAME, SAFE_ID, type ConversationReceipt } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';

/** Reads the exact attempt-scoped object named by the worker's receipt. */
export async function readConversationReceipt(scanId: string, pinId: string, attempt: string | undefined, file: ConversationReceipt, limit: number) {
  if (!attempt || ![scanId,pinId,attempt].every(id => SAFE_ID.test(id)) || !ARTIFACT_NAME.test(file.name))
    throw new InputError('Invalid receipt scope.', 409);
  const key = `scans/${scanId}/conversation/${pinId}/${attempt}/artifacts/${file.name}`;
  if (file.key !== key || !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > limit)
    throw new InputError('Invalid receipt scope or size.', 409);
  const object = await r2().send(new GetObjectCommand({Bucket:bucket,Key:key}), {abortSignal:AbortSignal.timeout(10000)});
  if (!object.Body || object.ContentLength !== file.bytes) throw new InputError('Artifact length mismatch.', 409);
  const bytes = Buffer.from(await object.Body.transformToByteArray());
  if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256)
    throw new InputError('Artifact fingerprint mismatch.', 409);
  return new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(bytes);
}
