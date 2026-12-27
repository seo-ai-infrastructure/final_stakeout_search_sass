'use client';

import { useEffect, useRef, useState } from 'react';
import { gaPurchase, gaScanRun, once } from '@/lib/ga';
import { stripeId, type Search } from './contracts';
import PocketMap from './PocketMap';
import './audit.css';

type Props = { sessionId: string; setup: Search | null; onExit: () => void };
type Grid = Omit<Search, 'email'>;
type AuditState = { grid: Grid | null; runs: string[] };
type Result = {
  item?: string; credits?: number; refunded?: boolean; cents?: number;
  scanId?: string; error?: string;
};
const login = '/login?next=%2Fpocket-test%2Faudit';
const keyFor = (order: string) => 'pocket:audit:' + order;
const validScan = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

function gridOf(value: Grid | null | undefined): Grid | null {
  if (!value) return null;
  const { keyword, business, lat, lng, placeLabel, spacing } = value;
  if (typeof keyword !== 'string' || !keyword.trim() || typeof business !== 'string' || !business.trim() ||
      !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) >= 85 || Math.abs(lng) > 180 ||
      ![0.5, 1, 2].includes(spacing)) return null;
  return { keyword, business, lat, lng, spacing, placeLabel: typeof placeLabel === 'string' ? placeLabel : '' };
}

function restore(order: string, setup: Search | null): AuditState {
  try {
    const saved = JSON.parse(sessionStorage.getItem(keyFor(order)) || 'null') as AuditState | null;
    if (saved && Array.isArray(saved.runs) && saved.runs.length <= 2 && saved.runs.every(validScan)) {
      return { grid: gridOf(saved.grid) || gridOf(setup), runs: saved.runs };
    }
  } catch { /* The payment is still in the account, even if browser storage is blocked. */ }
  return { grid: gridOf(setup), runs: [] };
}

function remember(order: string, state: AuditState) {
  try { sessionStorage.setItem(keyFor(order), JSON.stringify(state)); } catch { /* This tab can continue. */ }
}

class SignIn extends Error {}
class Refunded extends Error {}

async function post(url: string, payload: object, launchKey?: string): Promise<Result> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), launchKey ? 300000 : 60000);
  try {
    const response = await fetch(url, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', ...(launchKey ? { 'Idempotency-Key': launchKey } : {}) },
      body: JSON.stringify(payload), signal: controller.signal,
    });
    const data: Result | null = await response.json().catch(() => null);
    if ([401, 403].includes(response.status) || (!launchKey && response.status === 404)) {
      throw new SignIn('Sign in with the email you used to buy the audit, then check this order again.');
    }
    if (!response.ok || !data || data.error) {
      throw new Error(data?.error || 'We couldn’t confirm the request. Check again in a moment.');
    }
    return data;
  } catch (error) {
    if (controller.signal.aborted || error instanceof TypeError) {
      throw new Error(launchKey ? 'We lost the connection. Check your scans or retry this same run.' : 'We couldn’t reach checkout. Check your order again.');
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

async function verify(sessionId: string) {
  if (!stripeId(sessionId)) throw new Error('Open your audit from the original checkout tab or check your account.');
  const receipt = await post('/api/billing/confirm', { sessionId });
  if (receipt.refunded) throw new Refunded('The payment was refunded. No phone sessions were added for this order.');
  if (receipt.item !== 'closer' || receipt.credits !== 50) throw new Error('This order does not match a 50-session Proof Audit. Check your account before continuing.');
  return receipt;
}

export default function Audit(props: Props) {
  return <Order key={props.sessionId} {...props} />;
}

function Order({ sessionId, setup, onExit }: Props) {
  const [state, setState] = useState<AuditState | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [review, setReview] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const lock = useRef(false);
  const active = useRef(false);
  const initial = useRef(setup);

  useEffect(() => {
    let current = true;
    active.current = true;
    void verify(sessionId).then(receipt => {
      if (!current) return;
      const restored = restore(sessionId, initial.current);
      remember(sessionId, restored);
      setState(restored);
      // A webhook may already have credited the account. Use the order, not the webhook race.
      if (typeof receipt.cents === 'number' && receipt.cents > 0) {
        const cents = receipt.cents;
        once('purchase_' + sessionId, () => gaPurchase({ id: sessionId, cents, item: 'closer', category: 'one_time' }));
      }
    }).catch(e => { if (current) setError(e); });
    return () => { current = false; active.current = false; };
  }, [attempt, sessionId]);

  const exit = <button type="button" className="ptUnder" onClick={onExit} disabled={sending}>Back to the Pocket Test</button>;
  const signIn = <a className="ptUnder" rel="noreferrer" href={login}>Sign in to your account</a>;
  const account = <a className="ptUnder" href="/scans" target="_blank" rel="noopener noreferrer">View account scans ↗</a>;

  if (!state || error instanceof Refunded) {
    return <section className="ptaMessage ptPane" aria-live="polite">
      <span className="label">Live 5G Proof Audit</span>
      <h1>{error instanceof Refunded ? 'Payment refunded' : error ? 'Check your order' : 'Confirming your payment…'}</h1>
      <p>{error?.message || 'We’re checking the receipt with Stripe. No scans will start until you confirm a run.'}</p>
      {error && <div className="ptaActions">
        {error instanceof SignIn && signIn}
        {!(error instanceof Refunded) && <>
          <p>Don’t pay again. You can retry this check without another charge.</p>
          <button type="button" className="ptAlt" onClick={() => { setError(null); setAttempt(a => a + 1); }}>Check payment again</button>
        </>}
        {account}
        <a className="ptUnder" href="mailto:support@stakeoutsearch.com">Contact support</a>
        {exit}
      </div>}
    </section>;
  }

  const { grid, runs } = state;
  if (!grid) return <section className="ptaMessage ptPane">
    <span className="label">Payment confirmed</span>
    <h1>Your audit is <span className="hl">ready.</span></h1>
    <p>Your account received 50 phone sessions and one Revenue Report. Your original grid settings aren’t available in this tab. Choose a business, keyword and 5 × 5 grid in the scan builder.</p>
    <div className="ptaActions"><a className="mainButton" href="/new-scan">Open scan builder →</a>{account}{exit}</div>
  </section>;

  const n = runs.length;
  async function launch() {
    if (lock.current || !grid || !review || !confirmed || n >= 2) return;
    lock.current = true;
    setSending(true);
    setError(null);
    try {
      // The user may have changed accounts in another tab since paying.
      await verify(sessionId);
      if (!active.current) return;
      const { lat, lng, keyword, business, spacing } = grid;
      const r = await post('/api/scans/create', {
        targetType: 'mobile_chrome', targetBusiness: business, keyword, gridSize: 5,
        spacingKm: spacing === 0.5 ? 0.80467 : spacing === 2 ? 3.21868 : 1.60934,
        centerLat: lat, centerLng: lng, trackAiOverviews: true, network: 'mobile',
        ispMode: 'any', isps: [], scheduleType: 'once', speed: 'now',
      }, 'proof-' + sessionId.slice(-38) + '-' + n);
      if (!validScan(r.scanId)) throw new Error('Check your scans before retrying this run.');
      const next = { grid, runs: [...runs, r.scanId] };
      remember(sessionId, next);
      setState(next);
      setReview(false);
      once('proof_run_' + sessionId + '_' + n, () => gaScanRun(5, true));
    } catch (e) {
      setError(e instanceof Error ? e : new Error('Check your scans before retrying this run.'));
    } finally {
      setSending(false);
      setConfirmed(false);
      lock.current = false;
    }
  }

  return <div className="pta">
    <section className="ptaIntro">
      <span className="label">Payment confirmed · Proof Audit</span>
      <h1>Your audit is <span className="hl">ready.</span></h1>
      <p>One keyword across 25 locations. Start the first run, then repeat the same grid when you want to compare results. Nothing repeats automatically.</p>
    </section>
    <div className="ptSplit">
      <section className="ptPane">
        <div className="ptaMapHeading"><b>5 × 5 grid</b><span>{grid.spacing} mi spacing</span></div>
        <PocketMap lat={grid.lat} lng={grid.lng} spacing={grid.spacing} mark="●" />
        <dl className="ptaFacts">
          <div><dt>Keyword</dt><dd>{grid.keyword}</dd></div>
          <div><dt>Business</dt><dd>{grid.business}</dd></div>
          <div><dt>Center</dt><dd>{grid.placeLabel || 'Selected location'}</dd></div>
          <div><dt>Coordinates</dt><dd>{grid.lat.toFixed(5)}, {grid.lng.toFixed(5)}</dd></div>
        </dl>
      </section>
      <section className="ptPane">
        <div className="label">Your audit plan</div>
        <h2 className="ptaCount" aria-live="polite"><span>{50 - n * 25}</span> of 50 sessions unallocated</h2>
        <p className="ptaNote">Includes one Revenue Report. Each run uses 25 phone sessions from your account. The original $1 search is separate.</p>
        <ol className="ptaList">{['Establish the baseline', 'Repeat these points'].map((label, i) =>
          <li key={label}>
            <span className="ptaNum">{runs[i] ? '✓' : '0' + (i + 1)}</span>
            <div><b>{label}</b><small>{runs[i] ? 'Submitted to your account' : i === n ? 'Start when ready · 25 sessions' : 'Available after the first run'}</small></div>
            {runs[i] && <a href={'/scans/' + runs[i]} className="ptUnder" target="_blank" rel="noopener noreferrer" aria-label={'Open scan ' + (i + 1)}>Open scan ↗</a>}
          </li>)}</ol>
        {n === 2 ? <div className="ptaDone" role="status">Both runs submitted. When the recordings are ready, compare the same point in each report.</div> :
          review ? <div className="ptaConfirm">
            <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={sending} />
              <span>Start run {n + 1} now and use 25 sessions for “{grid.keyword}” at these locations.</span>
            </label>
            <button type="button" className="mainButton" disabled={!confirmed || sending} onClick={launch}>{sending ? 'Submitting run…' : 'Start live run ' + (n + 1) + ' · 25 sessions'}</button>
            <button type="button" className="ptUnder" disabled={sending} onClick={() => { setReview(false); setConfirmed(false); setError(null); }}>Cancel</button>
          </div> : <button type="button" className="mainButton" onClick={() => setReview(true)}>Review run {n + 1} · 25 sessions</button>}
        {error && <div className="ptaError" role="alert">{error.message} {error instanceof SignIn && signIn}</div>}
        <div className="ptaActions">{account}{exit}</div>
        {n < 2 && <p className="ptaNote">Keep this tab open to return to this grid. Your purchased sessions stay in your account if you close it.</p>}
      </section>
    </div>
  </div>;
}
