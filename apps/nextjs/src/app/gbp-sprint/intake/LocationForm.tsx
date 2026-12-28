'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { gaPurchase, once } from '@/lib/ga';

type Receipt = { reference: string; count: number; submitted: number; cents: number };
export default function LocationForm({ order }: { order: Receipt }) {
  const [submitted, setSubmitted] = useState(order.submitted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thanks, setThanks] = useState(false);
  const { count, reference, cents } = order;
  useEffect(() => {
    once(reference, () => gaPurchase({ id:reference, cents, item:'gbp_sprint_' + count, category:'one_time' }));
  }, [count, reference, cents]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const form = new FormData(e.currentTarget);
    try {
      const r = await fetch('/api/gbp-sprint/intake', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...Object.fromEntries(form), access:form.has('access'), reference, slot: submitted+1}),
      });
      const result = await r.json();
      if (!r.ok) return setError(result.error || 'Please retry or contact support.');
      setSubmitted(result.submitted);
      setThanks(true);
    } catch { setError('Check your connection and retry with the same details.'); }
    finally { setBusy(false); }
  }
  if (thanks || submitted >= count) return <div className="sp-form" role="status">
    <h2>{submitted} of {count} {count === 1 ? 'profile' : 'profiles'} received</h2>
    <p>Thanks. We’ll follow up by email about Manager access. Please keep other editors off the profile for 14 days after our edits are complete.</p>
    {submitted < count && <button type="button" className="sp-button" onClick={()=>setThanks(false)}>Submit another location</button>}
  </div>;
  return <form className="sp-form" onSubmit={submit} method="post" action="/api/gbp-sprint/intake">
    <h2>Location {submitted+1} of {count}</h2>
    <label>Google Maps share link or exact business name<input required maxLength={1000} name="business" /></label>
    <label>Which search matters most?<input required maxLength={200} name="query" placeholder="e.g. exterior house painters near me" /></label>
    <label>List 3–5 services you actually sell<textarea required maxLength={2000} rows={3} name="services" /></label>
    <label>What can we verify about your work?<textarea required maxLength={2000} rows={3} name="proof" placeholder="Tools, licenses, warranties or methods. Enter “None” if unavailable." /></label>
    <label>Which areas and customers do you serve?<textarea required maxLength={1000} rows={2} name="areas" placeholder="Cities, neighborhoods and customer types" /></label>
    <label className="sp-check"><input type="checkbox" required name="access" />I can grant Manager access once Brock confirms the invitation address.</label>
    {error && <p role="alert">{error}</p>}
    <button className="sp-button" disabled={busy}>{busy ? 'Saving…' : 'Submit this location'}</button>
  </form>;
}
