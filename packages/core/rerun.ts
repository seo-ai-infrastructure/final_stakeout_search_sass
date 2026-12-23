/** Marks a point the worker queues again straight away; the worker clears it once queued. */
export const RERUN_MARKER = 'RERUN_REQUESTED';
export const CONVERSATION_RERUN_MARKER = 'CONVERSATION_RERUN_REQUESTED';
/** Older workers only claim PENDING points. Paid Loop retries require generation-aware settlement. */
export const CONVERSATION_RERUN_PENDING = 'RERUN_PENDING';

/**
 * A finished point an admin is searching again keeps its result until the new one is in, and for
 * good if the new search fails or is stopped. `proxyMeta.finishedBefore` marks it, and holds the
 * evidence behind that result: a refused try links its own to the point.
 */
export type FinishedBefore = { bundle: string | null; video: string | null; sha256: string | null };
export function finishedBefore(meta: unknown): FinishedBefore | null {
  const kept = (meta as { finishedBefore?: Partial<FinishedBefore> } | null)?.finishedBefore;
  return kept && typeof kept === 'object' ? { bundle: kept.bundle ?? null, video: kept.video ?? null, sha256: kept.sha256 ?? null } : null;
}
/** What to write on such a point when the new search failed: its result as it was, with the reason noted. */
export function keepResult(meta: unknown, kept: FinishedBefore, error: string) {
  const { finishedBefore: _marker, ...rest } = (meta ?? {}) as Record<string, unknown>;
  void _marker;
  return {
    status: 'COMPLETED',
    lastError: null,
    dumpsTarUrl: kept.bundle,
    videoUrl: kept.video,
    evidenceSha256: kept.sha256,
    proxyMeta: { ...rest, rerunFailed: { at: new Date().toISOString(), reason: error.slice(0, 200) } },
  };
}

/** Credits to re-run failed points: the normal price per point, only for points that were refunded. */
export function rerunCharge(points: { isRefunded: boolean }[], creditsCharged: number, totalPins: number) {
  const perPoint = totalPins > 0 ? creditsCharged / totalPins : 0;
  const refunded = points.filter((p) => p.isRefunded).length;
  return { perPoint, refunded, credits: perPoint * refunded };
}

/**
 * The ISP a re-run point should use. A point that failed for want of a working proxy would fail
 * the same way on the same ISP, so in "Mix of ISPs" mode it moves to the next ISP of the scan's
 * mix (or any ISP when the mix has no other). A single chosen ISP (mode "single") is kept, and
 * points that failed for other reasons keep theirs.
 */
export function rerunIsp(current: string | null, mode: string | null, isps: unknown, lastError: string | null): string | null {
  if (mode !== 'mix' || !/^(PROXY_|ISP_)/.test(lastError ?? '')) return current;
  const mix = Array.isArray(isps) ? isps.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
  const others = mix.filter((x) => x !== current);
  if (!others.length) return '';
  const at = mix.indexOf(current ?? '');
  return at < 0 ? others[0] : (mix.slice(at + 1).find((x) => x !== current) ?? others[0]);
}
