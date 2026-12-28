'use client';

import { useState, useEffect, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { goPay } from '@/lib/ga';
import type { Pack } from '@/lib/gbpSprintOffer';

let opening = false;
export default function Book({pack, children}: {pack: Pack; children: ReactNode}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const reset = () => { opening = false; setBusy(false); };
    window.addEventListener('pageshow', reset);
    return () => { window.removeEventListener('pageshow', reset); opening = false; };
  }, []);
  async function pay() {
    if (opening) return;
    opening = true;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/gbp-sprint/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count: pack.count }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await r.json();
      if (!r.ok || !data.url) {
        setError(r.status === 429 ? 'Please wait a minute and try again.' : 'Stripe couldn’t open. Try again or email support.');
      } else {
        goPay(data.url, 'one_time');
        return;
      }
    } catch { setError('Check your connection and try again.'); }
    setBusy(false);
    opening = false;
  }
  return <div className="sp-book">
    <button type="button" className="sp-button" onClick={pay} disabled={busy}>
      {busy ? 'Opening Stripe…' : children} <ArrowRight size={17} aria-hidden />
    </button>
    {error && <p role="alert">{error} <a href="mailto:support@stakeoutsearch.com">Contact us</a></p>}
  </div>;
}
