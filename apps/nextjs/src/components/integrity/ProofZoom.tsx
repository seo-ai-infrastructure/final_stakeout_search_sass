'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ZoomIn } from 'lucide-react';
import { Cropped, type ProofShot } from './shots';

/** A phone screenshot in a card. A click opens the whole screen, enlarged; Esc or a click outside closes it. */
export function ProofZoom({ shot, label }: { shot: ProofShot; label: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <figure className="shrink-0 w-[232px] mx-auto sm:mx-0">
      <button type="button" onClick={() => setOpen(true)} aria-label={'Enlarge the screenshot: ' + label} className="group relative block w-full rounded-[22px] bg-[#05080C] border border-[#2A3A4B] hover:border-[#FF6A28]/60 p-1.5 shadow-2xl shadow-black/50 transition-colors cursor-zoom-in">
        <Cropped shot={shot} view="thumb" className="rounded-[16px]" />
        <span aria-hidden="true" className="absolute right-3.5 bottom-3.5 inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#090E14]/85 border border-[#2A3A4B] text-slate-200 group-hover:text-white group-hover:border-[#FF6A28]/60 transition-colors"><ZoomIn className="w-4 h-4" /></span>
      </button>
      <figcaption className="mt-2.5 text-center text-[11px] text-slate-500">Screenshot from a Stakeout phone · tap to enlarge</figcaption>

      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[60] flex items-center justify-center bg-[#05080C]/90 backdrop-blur-sm p-4 cursor-zoom-out" onClick={() => setOpen(false)}>
          <div className="relative" style={{ width: `min(88vw, 440px, calc(84vh * ${shot.full.ratio}))` }} onClick={(e) => e.stopPropagation()}>
            <Cropped shot={shot} view="full" className="rounded-2xl border border-[#2A3A4B] shadow-2xl cursor-default" />
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" autoFocus className="absolute -top-3 -right-3 inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#111923] border border-[#2A3A4B] text-slate-200 hover:text-white transition-colors cursor-pointer"><X className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        </div>,
        document.body,
      )}
    </figure>
  );
}
