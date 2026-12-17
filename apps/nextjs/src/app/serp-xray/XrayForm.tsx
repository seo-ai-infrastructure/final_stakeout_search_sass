'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, LoaderCircle, Mail } from 'lucide-react';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import styles from './xray.module.css';
import { metaTrack } from '@/lib/metaPixel';

export default function XrayForm() {
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [linkOnly, setLinkOnly] = useState(false);
  const [token, setToken] = useState('');
  const [widget, setWidget] = useState(0);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status === 'sending') return;
    setStatus('sending'); setError('');
    try {
      const result = await fetch('/api/serp-xray', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, website, linkOnly, turnstileToken: token }) });
      const data = await result.json();
      if (!result.ok || !data.ok) throw new Error(data.error || 'Could not send the email. Please try again.');
      if (typeof data.eventId === 'string') metaTrack('Lead', { content_name: 'SERP X-Ray' }, data.eventId);
      setSentTo(email.trim()); setStatus('sent');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the email. Please try again.');
      setStatus('idle');
    } finally {
      setToken(''); setWidget(x => x + 1);
    }
  }
  return <div className={styles.formCard}>
    {status === 'sent' ? <div className={styles.success} role="status" aria-live="polite">
      <CheckCircle2 size={32} aria-hidden="true" />
      <h2>Check your inbox.</h2><p>Your download email has been sent to <strong>{sentTo}</strong>. Check spam or promotions if it hasn't arrived.</p>
      <button className={styles.textButton} type="button" onClick={() => { setLinkOnly(true); setStatus('idle'); }}>Send again with a download link only</button>
    </div> : <form onSubmit={submit}>
      <div className={styles.formHead}><Mail size={18} aria-hidden="true" /> Get the free extension</div>
      <label htmlFor="xray-email" className={styles.label}>Email address</label>
      <div className={styles.inputRow}>
        <input id="xray-email" autoComplete="email" name="email" inputMode="email" type="email" placeholder="you@youragency.com" maxLength={254} required value={email} onChange={e => setEmail(e.target.value)} />
        <button type="submit" disabled={status === 'sending' || (Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) && !token)}>{status === 'sending' ? <><LoaderCircle size={19} className={styles.spin} /> Sending…</> : <>Email me the ZIP <ArrowRight size={19} /></>}</button>
      </div>
      <div className={styles.trap} aria-hidden="true"><label>Leave blank<input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} /></label></div>
      <label className={styles.option}><input type="checkbox" checked={linkOnly} onChange={e => setLinkOnly(e.target.checked)} /> Send a download link only (if your inbox blocks ZIP files).</label>
      <TurnstileWidget key={widget} action="serp_xray" onToken={setToken} />
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <p className={styles.formNote}>No account required. We email your download and quick-start instructions. Gmail receives a secure download link because it blocks JavaScript ZIPs. <a href="/privacy">Privacy policy</a>.</p>
    </form>}
  </div>;
}
