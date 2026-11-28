'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Copies a piece of text (a server address, a playbook's prompt) and says so for a moment. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { /* the text is on the page to select by hand */ }
  };
  return (
    <button type="button" onClick={copy} className="shrink-0 inline-flex items-center gap-1.5 rounded-md bg-[#090E14] border border-[#243444] px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer">
      {done ? <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />} {done ? 'Copied' : label}
    </button>
  );
}
