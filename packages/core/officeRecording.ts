import type { OfficeArtifactLocator, OfficeEvidence } from './officeAnalysis';

/** Legacy paths may be reused on reruns; only capture-specific paths are eligible for playback. */
export function captureRecordingKey(evidence: Pick<OfficeEvidence, 'scanId' | 'row' | 'column'>, artifact: OfficeArtifactLocator): string | null {
  const prefix = `scans/${evidence.scanId}/pin_${evidence.row - 1}_${evidence.column - 1}/`;
  const key = artifact.videoKey;
  if (!key || !key.startsWith(prefix) || !/^[a-f0-9]{12,32}\/video\.mp4$/i.test(key.slice(prefix.length))) return null;
  return key;
}

export function recordingMetadataMatches(metadata: unknown, evidence: Pick<OfficeEvidence, 'pinId'>, artifact: OfficeArtifactLocator): boolean {
  if (!metadata || typeof metadata !== 'object') return false;
  const value = metadata as Record<string, unknown>;
  if (value.pinId !== evidence.pinId || value.videoKey !== artifact.videoKey) return false;
  const prints = value.fingerprints && typeof value.fingerprints === 'object' ? value.fingerprints as Record<string, unknown> : {};
  if (artifact.rawEvidenceSha256 && prints['raw.tar.gz'] !== artifact.rawEvidenceSha256) return false;
  if (artifact.recordingSha256 && prints['video.mp4'] !== artifact.recordingSha256) return false;
  return true;
}
