'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { PinForecastRecord, ReceiptLineage } from './ForecastCharts';

export interface ReceiptLineageTarget {
  lineage: ReceiptLineage;
  pin?: PinForecastRecord | null;
}

export interface ReceiptLineageDrawerProps {
  target: ReceiptLineageTarget | null;
  onClose: () => void;
  onJumpToEvidence?: (target: ReceiptLineageTarget) => void;
}

async function computeSha256(text: string): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) return '';
  const encoder = new TextEncoder();
  const digest = await window.crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function ReceiptLineageDrawer({ target, onClose, onJumpToEvidence }: ReceiptLineageDrawerProps) {
  const [rawJsonText, setRawJsonText] = useState('');
  const [loadingRaw, setLoadingRaw] = useState(false);
  const [rawError, setRawError] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [verifiedHashMatch, setVerifiedHashMatch] = useState<boolean | null>(null);

  useEffect(() => {
    if (!target) {
      setRawJsonText('');
      setRawError(null);
      setVerifiedHashMatch(null);
      return;
    }
    let cancelled = false;
    const { lineage, pin } = target;
    const fallbackPayload = JSON.stringify({
      lineage,
      pinSnapshot: pin ? {
        scanId: pin.scanId,
        gridPinId: lineage.gridPinId,
        rowIdx: pin.rowIdx,
        colIdx: pin.colIdx,
        lat: pin.lat,
        lng: pin.lng,
        rankQ10: pin.rankQ10,
        rankQ50: pin.rankQ50,
        rankQ90: pin.rankQ90,
        soLvQ50: pin.soLvQ50,
        shrinkageWeight: pin.shrinkageWeight,
      } : null,
    }, null, 2);

    async function loadReceiptJson() {
      setLoadingRaw(true);
      setRawError(null);
      setVerifiedHashMatch(null);
      let resolvedText = fallbackPayload;
      if (lineage.rawJsonUrl) {
        try {
          const res = await fetch(lineage.rawJsonUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const bodyText = await res.text();
          try { resolvedText = JSON.stringify(JSON.parse(bodyText), null, 2); } catch { resolvedText = bodyText; }
        } catch (err) {
          if (!cancelled) setRawError(`Could not fetch raw receipt (${err instanceof Error ? err.message : 'error'}). Showing snapshot.`);
        }
      }
      if (cancelled) return;
      setRawJsonText(resolvedText);
      // The evidence bundle fingerprint is NOT a digest of the metadata JSON or reconstructed snapshot.
      if (lineage.sha256 && lineage.rawJsonUrl && !lineage.evidenceSha256) {
        const computed = await computeSha256(resolvedText);
        if (!cancelled && computed) setVerifiedHashMatch(computed.toLowerCase() === lineage.sha256.toLowerCase());
      }
      if (!cancelled) setLoadingRaw(false);
    }
    loadReceiptJson();
    return () => { cancelled = true; };
  }, [target]);

  useEffect(() => {
    if (!target) return;
    function onKeyDown(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  const handleCopyHash = useCallback(async () => {
    const hash = target?.lineage.evidenceSha256 ?? target?.lineage.sha256;
    if (!hash || !navigator?.clipboard) return;
    await navigator.clipboard.writeText(hash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 1800);
  }, [target]);

  const handleCopyJson = useCallback(async () => {
    if (!rawJsonText || !navigator?.clipboard) return;
    await navigator.clipboard.writeText(rawJsonText);
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  }, [rawJsonText]);

  if (!target) return null;
  const { lineage, pin } = target;
  const pinLabel = pin ? `R${pin.rowIdx + 1} · C${pin.colIdx + 1}` : lineage.gridPinId;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-[2px]" role="dialog" aria-modal="true" onClick={onClose}>
      <aside className="flex h-full w-full max-w-xl flex-col border-l border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-xs text-zinc-300 border border-zinc-800">{pinLabel}</span>
              <span className="font-mono text-xs text-zinc-400">{lineage.jsonFile}</span>
            </div>
            <h2 className="mt-1.5 text-base font-semibold">GridPin Receipt Lineage</h2>
            <p className="text-xs text-zinc-400">Scan <span className="font-mono text-zinc-300">{lineage.scanId}</span> · Pin <span className="font-mono text-zinc-300">{lineage.gridPinId}</span></p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300">Esc</button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-800/90 bg-zinc-900/60 p-3.5 text-xs">
            <div><dt className="text-zinc-500">Device ID</dt><dd className="mt-0.5 font-mono text-zinc-200">{lineage.deviceId ?? '—'}</dd></div>
            <div><dt className="text-zinc-500">Carrier</dt><dd className="mt-0.5 font-mono text-zinc-200">{lineage.carrier ?? '—'}</dd></div>
            <div><dt className="text-zinc-500">Captured At</dt><dd className="mt-0.5 font-mono text-zinc-200">{lineage.capturedAt ? new Date(lineage.capturedAt).toLocaleString() : '—'}</dd></div>
            <div><dt className="text-zinc-500">Coordinates</dt><dd className="mt-0.5 font-mono text-zinc-200">{pin ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : '—'}</dd></div>
          </dl>
          <div className="rounded-lg border border-zinc-800/90 bg-zinc-900/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-zinc-300">{lineage.evidenceSha256?'Evidence bundle SHA-256':'SHA-256 Digest'}</span>
                {verifiedHashMatch === true && <span className="rounded bg-emerald-950/80 px-1.5 py-0.5 font-mono text-[11px] text-emerald-400 border border-emerald-800/60">Verified match</span>}
                {verifiedHashMatch === false && <span className="rounded bg-amber-950/80 px-1.5 py-0.5 font-mono text-[11px] text-amber-300 border border-amber-800/60">Digest mismatch</span>}
              </div>
              <button type="button" onClick={handleCopyHash} disabled={!lineage.sha256&&!lineage.evidenceSha256} className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs"> {copiedHash ? 'Copied' : 'Copy SHA-256'}</button>
            </div>
            <p className="mt-2 break-all rounded bg-zinc-950 p-2.5 font-mono text-xs text-zinc-300 border border-zinc-800/80">{lineage.evidenceSha256 ?? lineage.sha256 ?? 'No hash recorded'}</p>
          </div>
          {lineage.evidenceSha256&&<p className="text-xs text-zinc-400">Fingerprint identifies the original evidence bundle, not the metadata JSON. Open the evidence tab to inspect the recorded search.</p>}
          {rawError && <div className="rounded-md border border-amber-800/60 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">{rawError}</div>}
          <div className="flex flex-col rounded-lg border border-zinc-800/90 bg-zinc-900/60">
            <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-2">
              <span className="text-xs font-medium text-zinc-300">{lineage.rawJsonUrl&&!rawError?'Capture metadata JSON':'Receipt lineage snapshot'}</span>
              <button type="button" onClick={handleCopyJson} disabled={!rawJsonText} className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs">{copiedJson ? 'Copied' : 'Copy JSON'}</button>
            </div>
            <pre className="max-h-[420px] overflow-auto p-3.5 font-mono text-xs leading-relaxed text-zinc-300">{loadingRaw ? 'Loading…' : rawJsonText}</pre>
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3">
          {onJumpToEvidence ? (
            <button type="button" onClick={() => { onJumpToEvidence(target); onClose(); }} className="text-xs font-medium text-sky-400">Open in Evidence tab →</button>
          ) : <span />}
          <button type="button" onClick={onClose} className="rounded-md bg-zinc-800 px-3.5 py-1.5 text-xs">Done</button>
        </div>
      </aside>
    </div>
  );
}
