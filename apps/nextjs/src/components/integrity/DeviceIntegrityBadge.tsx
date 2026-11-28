'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, X } from 'lucide-react';
import { Cropped, SHOTS } from './shots';

const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/**
 * The pill for a report's top bar: says what kind of phone ran the searches and opens the two
 * checks. It describes the fleet, not this one scan, so it carries no scan number. With whiteLabel
 * (a report under a customer's own name) the Stakeout name and the link to our page are left out.
 */
export function DeviceIntegrityBadge({ whiteLabel = false }: { whiteLabel?: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 border border-emerald-500/35 hover:border-emerald-400 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors cursor-pointer whitespace-nowrap">
        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-400" />
        <span>Play Integrity: Strong</span>
        <span className="text-emerald-400/70">• Unrooted</span>
      </button>

      {/* Drawn on the body, so the page it sits in (a report, the pocket test) cannot restyle or clip it. */}
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Device integrity" className="fixed inset-0 z-[60] flex items-center justify-center bg-[#05080C]/80 backdrop-blur-sm p-4" style={{ fontFamily: FONT }} onClick={() => setOpen(false)}>
          <div className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-[#111923] border border-[#1E2B38] p-5 sm:p-6 text-left text-slate-100 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#1E2B38]">
              <div>
                <p className="m-0 font-mono text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">Device Check</p>
                <h3 className="m-0 mt-1 text-lg sm:text-xl font-bold leading-snug text-white">Captured on Unrooted, Signed-In, Play-Certified Android Phones</h3>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" autoFocus className="shrink-0 rounded-lg bg-[#090E14] border border-[#243444] p-2 text-slate-400 hover:text-white transition-colors cursor-pointer"><X className="w-4 h-4" aria-hidden="true" /></button>
            </div>

            <p className="m-0 mt-4 text-sm text-slate-300 leading-relaxed">
              The phones behind this report pass all three Google Play Integrity tiers and an eleven-point root check. Every search ran in Chrome on one of them, signed in to a Google account—never headless Chromium, a Maps-only API or a <code className="rounded bg-[#090E14] px-1.5 py-0.5 font-mono text-xs text-emerald-300">uule</code> location string.
            </p>

            <div className="mt-5 grid sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="rounded-xl bg-[#090E14] border border-[#1E2B38] p-3">
                <p className="m-0 mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-400"><Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> Play Integrity: 3 / 3 passed</p>
                <Cropped shot={SHOTS.play} view="thumb" className="mx-auto w-full max-w-[220px] rounded-lg" />
              </div>
              <div className="rounded-xl bg-[#090E14] border border-[#1E2B38] p-3">
                <p className="m-0 mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-sky-400"><Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> Root check: 11 / 11 pass</p>
                <Cropped shot={SHOTS.root} view="thumb" className="mx-auto w-full max-w-[220px] rounded-lg" />
              </div>
            </div>

            {!whiteLabel && (
              <div className="mt-5 pt-4 border-t border-[#1E2B38] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
                <span>Checked on Stakeout Search’s phones</span>
                <a href="/device-integrity" className="inline-flex items-center gap-1 font-semibold text-[#FF8A4F] hover:text-white transition-colors">View the full Device Integrity Report <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" /></a>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
