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
    const services = form.getAll('services').map(s => String(s).trim().replace(/\s+/g, ' ')).filter(Boolean);
    if (services.length < 3 || services.length > 5 || new Set(services.map(s => s.toLowerCase())).size !== services.length) {
      setError('Enter 3–5 distinct services. Each one gets its own HTML page.');
      setBusy(false);
      return;
    }
    try {
      const r = await fetch('/api/gbp-sprint/intake', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...Object.fromEntries(form), services, access:form.has('access'), reference, slot: submitted+1}),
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
    <p>Thanks. We’ll follow up by email about Manager access. Please keep other editors off the profile for 14 days after our GBP edits are complete.</p>
    {submitted < count && <button type="button" className="sp-button" onClick={()=>setThanks(false)}>Submit another location</button>}
  </div>;
  return <form className="sp-form" onSubmit={submit} method="post" action="/api/gbp-sprint/intake">
    <h2>Location {submitted+1} of {count}</h2>
    <label>Google Maps share link or exact business name<input required maxLength={1000} name="business" /></label>
    <label>Which search matters most?<input required maxLength={200} name="query" placeholder="e.g. exterior house painters near me" /></label>
    <fieldset>
      <legend>Which 3–5 core services should we feature?</legend>
      <p>Enter one distinct service per field, starting with your top priority. We’ll build one HTML page for each and link them from your city hub.</p>
      {[1, 2, 3, 4, 5].map(n => <label key={n}>Service {n}{n > 3 && ' (optional)'}
        <input required={n <= 3} maxLength={300} name="services" placeholder={n === 1 ? 'e.g. Exterior house painting' : undefined} />
      </label>)}
    </fieldset>
    <label>What can we verify about your work?<textarea required maxLength={2000} rows={3} name="proof" placeholder="Tools, licenses, warranties or methods. Enter “None” if unavailable." /></label>
    <label>Which areas and customers do you serve?<textarea required maxLength={1000} rows={2} name="areas" placeholder="Cities, neighborhoods and customer types" /></label>
    <label>Primary city for your website hub<input required maxLength={150} name="city" placeholder="e.g. Lakeland, FL" /></label>
    <label>Public website URL (optional)<input type="url" maxLength={1000} name="website" placeholder="https://example.com" /></label>
    <label>Details for the HTML pages (optional)<textarea maxLength={2000} rows={3} name="pageNotes" placeholder="Preferred page URLs, booking link, business phone or existing service pages. No login details." /></label>
    <label className="sp-check"><input type="checkbox" required name="access" />I can grant Manager access once Brock confirms the invitation address.</label>
    {error && <p role="alert">{error}</p>}
    <button className="sp-button" disabled={busy}>{busy ? 'Saving…' : 'Submit this location'}</button>
  </form>;
}
