import test from 'node:test';
import assert from 'node:assert/strict';
import { captureRecordingKey, recordingMetadataMatches } from '../packages/core/officeRecording';

const evidence = { scanId: 'scan-a', pinId: 'pin-a', row: 1, column: 2 };
const artifact = { videoKey: 'scans/scan-a/pin_0_1/aabbccddeeff/video.mp4', metadataKey: null, rawEvidenceKey: null, recordingSha256: null, rawEvidenceSha256: 'a'.repeat(64) };

test('playback only follows the frozen pin and capture-specific path', () => {
  assert.equal(captureRecordingKey(evidence, artifact), artifact.videoKey);
  for (const key of ['scans/other/pin_0_1/aabbccddeeff/video.mp4', 'scans/scan-a/pin_0_0/aabbccddeeff/video.mp4', 'scans/scan-a/pin_0_1/video.mp4', 'https://elsewhere.example/video.mp4']) {
    assert.equal(captureRecordingKey(evidence, { ...artifact, videoKey: key }), null);
  }
});

test('recording metadata must match the pin, frozen path and saved bundle fingerprint', () => {
  const metadata = { pinId: 'pin-a', videoKey: artifact.videoKey, fingerprints: { 'raw.tar.gz': 'a'.repeat(64) } };
  assert.equal(recordingMetadataMatches(metadata, evidence, artifact), true);
  assert.equal(recordingMetadataMatches({ ...metadata, pinId: 'pin-b' }, evidence, artifact), false);
  assert.equal(recordingMetadataMatches({ ...metadata, videoKey: 'scans/scan-a/new/video.mp4' }, evidence, artifact), false);
  assert.equal(recordingMetadataMatches({ ...metadata, fingerprints: { 'raw.tar.gz': 'b'.repeat(64) } }, evidence, artifact), false);
});
