'use client';

import { useEffect, useRef, useState } from 'react';
import { gaEvent, goPay, once } from '@/lib/ga';
import type { State } from './contracts';
import PocketMap from './PocketMap';
import './receipt.css';

type Props = { s: State; token: string; onAudit: (blank: boolean) => void; retry: () => void };
type Result = NonNullable<State['result']>;
type Comparison = 'Close match' | 'Different' | 'Unsure';
const SUPPORT = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@stakeoutsearch.com';
const money = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Keep local rank distinct from both an AI position and a single-business panel. */
function reading(business: string | null, r: Result) {
  const { kind, rank } = r.pack;
  const own = kind === 'own_onebox';
  const ranked = kind === 'ranked' && typeof rank === 'number' && rank > 0;
  const position = ranked ? '#' + rank : own ? 'Solo panel' : kind === 'other_onebox' ? 'Rival panel'
    : kind === 'none' ? 'No pack' : kind === 'outside' ? 'Outside list' : 'Unconfirmed';
  const included = !business ? (r.aiOverview ? 'Shown' : 'Not shown') : r.featured ? 'Featured'
    : r.included === true ? 'Included' : r.included === null ? 'Unconfirmed' : r.aiOverview ? 'Not seen' : 'No AI answer';
  const ads = r.adsAbove && business && r.adsAbove > 0 ? r.adsAbove + ' ahead'
    : r.ads === null ? 'See video' : r.ads + ' seen';
  let title = 'Your search, recorded.';
  let question = 'Which businesses show up most often across town?';
  const uncertain = !!business && position === 'Unconfirmed';
  if (uncertain) title = 'The recording needs a closer look.';
  else if (business && own) {
    title = 'Google showed your business on its own.';
    question = 'How often do you get a solo panel nearby?';
  } else if (business && kind === 'other_onebox') {
    title = 'One competitor got the only local spot.';
    question = 'How often does a competitor get the only local spot?';
  } else if (kind === 'none') {
    title = 'No traditional local pack appeared.';
    question = 'What shows up instead of a local list across town?';
  } else if (business && r.featured) {
    title = 'Featured in the AI answer.';
    question = 'Does Google feature your business in other neighborhoods too?';
  } else if (business && (r.adsAbove ?? 0) > 0) {
    title = 'Paid listings appeared ahead of you.';
    question = 'How often do paid competitors appear before you?';
  } else if (business && ranked) {
    title = 'Ranked #' + rank + ' in the local list.';
    question = rank === 1 ? 'How far does your number-one ranking travel?'
      : rank <= 3 ? 'Where else are you in the top three, and who’s ahead?'
        : rank <= 10 ? 'Which neighborhoods put you closest to the top three?'
          : 'Which businesses appear first elsewhere in your service area?';
  } else if (business && kind === 'outside') {
    title = 'Outside the captured list.';
    question = 'Where does your business appear across town?';
  }
  return { title, question, uncertain, position: business ? position : kind === 'none' ? 'No pack' : 'No target', included, ads, mark: business && ranked ? position : '✓' };
}

function Monthly({ s, token }: Pick<Props, 's' | 'token'>) {
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const u = s.upgrade;
  const plan = u.plans.find(p => p.key === selected);
  async function openPlan() {
    if (!plan || busy || !u.signedIn || u.onPlan) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/pocket/' + encodeURIComponent(token), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: plan.key }),
      });
      const d = await res.json().catch(() => null) as { url?: string; error?: string; done?: boolean; pay?: string | null } | null;
      if (!res.ok || !d) throw new Error(d?.error || 'Check the plan in your account before trying again.');
      if (d.url && new URL(d.url).origin === 'https://checkout.stripe.com') goPay(d.url, 'saas_plan');
      else if (d.done || d.pay !== undefined) window.location.assign('/profiles?tab=plan');
      else throw new Error('Open your account to check the plan before trying again.');
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Could not open checkout.');
    }
  }
  if (u.onPlan) return <a className="ptUnder" href={u.signedIn ? '/new-scan' : '/login?next=%2Fnew-scan'}>Run a grid with your plan ↗</a>;
  return (
    <details className="ptrMonthly">
      <summary>See monthly plans</summary>
      <p>Your {money(u.offCents)} applies to the first month of an eligible first plan. The audit is a separate one-time purchase.</p>
      {u.signedIn ? <>
        <div className="ptrPlans">
          {u.plans.map(p => <button key={p.key} type="button" className="ptAlt" disabled={busy}
            aria-pressed={p.key === selected} onClick={() => { select(p.key); setError(''); }}>
            <b>{p.name} · {money(p.cents)}/mo</b>
            <small>{p.sessions.toLocaleString('en-US')} phone sessions</small>
          </button>)}
        </div>
        {plan && <>
          <p>Confirm a recurring subscription for {s.email} at {money(plan.cents)} per month. Any eligible discount applies to the first payment.</p>
          <button className="ptAlt" type="button" disabled={busy} onClick={() => void openPlan()}>{busy ? 'Opening…' : 'Continue with ' + plan.name + ' monthly'}</button>
        </>}
        {error && <p role="alert">{error}</p>}
      </> : <a className="ptUnder" href="/login?next=%2Fprofiles%3Ftab%3Dplan">Sign in as {s.email} to choose a plan</a>}
      <a className="ptUnder" href="/pricing#plans" target="_blank" rel="noopener noreferrer">Compare all plans ↗</a>
    </details>
  );
}

export default function Receipt({ s, token, onAudit, retry }: Props) {
  const [comparison, compare] = useState<Comparison | null>(null);
  const [played, setPlayed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const help = useRef<HTMLDetailsElement>(null);
  const next = useRef<HTMLElement>(null);
  const r = s.result;
  const src = r?.video;
  useEffect(() => {
    const player = video.current;
    setReady(!!player && player.readyState >= 1);
    setFailed(!!player?.error);
    setPlayed(false);
    setSlow(false);
    if (!src) return;
    const timer = window.setTimeout(() => { if (player && player.readyState < 1) setSlow(true); }, 35000);
    return () => window.clearTimeout(timer);
  }, [src, attempt]);
  if (!r) return null;
  const view = reading(s.business, r);
  const different = comparison === 'Different';
  const support = different || view.uncertain;
  const coords = s.lat.toFixed(5) + ', ' + s.lng.toFixed(5);
  const when = r.finishedAt ? new Date(r.finishedAt).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  }) : 'See full report';
  const mail = 'mailto:' + SUPPORT + '?subject=' + encodeURIComponent('$1 Pocket Test comparison · ' + s.ref)
    + '&body=' + encodeURIComponent([s.ref, s.keyword, coords, r.finishedAt || '', s.email, '', 'Please review this comparison. I’ll attach my uncropped phone screenshot showing the time and connection.'].join('\n'));
  const advise = comparison === 'Close match' ? 'A match here gives you a reference point for other locations.'
    : different ? 'Check Google’s location label and compare Search with Search. If the results are far apart, use the refund steps below.'
      : comparison === 'Unsure' ? 'Compare the search phrase, location, time, local list and ads before deciding.' : '';
  const trouble = failed || !src || (slow && !ready);
  function showHelp() {
    if (!help.current) return;
    help.current.open = true;
    help.current.scrollIntoView({ block: 'center' });
    help.current.querySelector('summary')?.focus({ preventScroll: true });
  }
  function tracking(event: string) {
    once(event + '_' + s.ref, () => gaEvent(event));
  }
  return (
    <div className="ptrReceipt">
      <div className="ptrLead">
        <span className="label">Your Pocket Test</span>
        <h1>{view.title}</h1>
        <p>{s.business && <><b>{s.business}</b> · </>}“{s.keyword}”</p>
      </div>
      <div className="ptrEvidence">
        <div className="ptrDevice ptPane">
          <div className="ptrLine">Your recording <strong>Android</strong></div>
          {src && <video ref={video} key={attempt} controls playsInline preload="metadata" src={src}
            aria-label={'Mobile Google search for ' + s.keyword}
            onLoadedMetadata={() => { setReady(true); setSlow(false); }}
            onError={() => setFailed(true)}
            onPlaying={() => {
              setPlayed(true); setReady(true); setSlow(false); setFailed(false); tracking('pocket_video_play');
            }}
            onTimeUpdate={event => {
              const player = event.currentTarget;
              if (!played || !player.duration) return;
              let viewed = 0;
              for (let i = 0; i < player.played.length; i++) viewed += player.played.end(i) - player.played.start(i);
              if (viewed >= player.duration * .75) tracking('pocket_video_75');
            }} />}
          <small>Mobile Chrome · {r.carrier || 'Mobile data'}</small>
          <a className="ptUnder" href="/device-integrity" target="_blank" rel="noopener noreferrer">How we check the phone ↗</a>
        </div>
        <div className="ptrReadout">
          <section className="ptPane">
            <div className="ptrLine">Search receipt <strong>{s.ref}</strong></div>
            <dl className="ptrFigures">
              <div><dt>Local list</dt><dd>{view.position}</dd></div>
              <div><dt>AI answer</dt><dd>{view.included}</dd></div>
              <div><dt>Paid listings</dt><dd>{view.ads}</dd></div>
            </dl>
            <p className="ptrFine">Recorded · {when}<br />Requested · {s.place ? s.place + ' · ' : ''}{coords}<br />Google reported · {r.googleLocation || 'Check location in the video'}</p>
            {r.top.length > 0 && <details className="ptrList">
              <summary>Businesses in this search</summary>
              <ul>{r.top.slice(0, 10).map((name, i) => <li key={i}>{name}</li>)}</ul>
            </details>}
            {r.report && <a className="ptUnder" href={r.report} target="_blank" rel="noopener noreferrer">Open full report ↗</a>}
            <div className="ptrStatus" role="status">
              {trouble ? <>
                <span>{!src ? 'Your video is still being stored.' : 'The recording couldn’t load.'} Retry this receipt without paying again.</span>
                <button type="button" className="ptUnder" onClick={() => { setAttempt(a => a + 1); retry(); }}>Try again</button>
                <button type="button" className="ptUnder" onClick={showHelp}>Get help</button>
              </> : played ? <>
                <span>✓ Recording played</span>
                <button type="button" className="ptUnder" onClick={() => { next.current?.focus({ preventScroll: true }); next.current?.scrollIntoView({ block: 'start' }); }}>
                  {support ? 'Check the evidence ↓' : 'See your next check ↓'}
                </button>
              </> : ready ? 'Ready · Play the recording to see what to check next.' : 'Checking the recording…'}
            </div>
          </section>
          <section className="ptPane">
            <h2>How does your phone compare?</h2>
            <p>Check the same words from the same place on cellular in a private tab. Look for the first Call button.</p>
            <div className="ptrChoices" role="group" aria-label="Compare your result">
              {(['Close match', 'Different', 'Unsure'] as const).map(c => <button type="button" className="ptAlt" key={c} aria-pressed={comparison === c}
                onClick={() => {
                  compare(c);
                  if (help.current) help.current.open = c === 'Different';
                  gaEvent('pocket_comparison', { outcome: c });
                }}>{c}</button>)}
            </div>
            <p className="ptrFine" role="status">{advise}</p>
            <details ref={help} className="ptrHelp">
              <summary>Results aren’t close? Request a refund</summary>
              <p>Turn off Wi-Fi and use a fresh private tab. If the results are far apart, email an uncropped screenshot showing the time and cellular status bar to {SUPPORT} within 10 minutes of the scan for your $1 refund. Clear private notifications first.</p>
              <a className="ptUnder" href={mail}>Prepare refund email ↗</a>
            </details>
          </section>
        </div>
      </div>
      {played && !trouble && <section ref={next} tabIndex={-1} className="ptrNext" aria-label="Your next check">
        {support ? <div className="ptPane ptrSupport">
          <h2>Let’s check the evidence first.</h2>
          <p>{different ? 'Review the location and the original recording side by side. Send us your screenshot so we can check the difference.' : 'We couldn’t confirm a local rank. Review the location and the original recording before drawing conclusions.'}</p>
          <button className="ptAlt" type="button" onClick={showHelp}>Review support options</button>
        </div> : <div className="ptrOffer">
          <div>
            <span className="label">Your next check</span>
            <h2>{view.question}</h2>
            <p>One location checked. The other 24 are still unknown. Run a fresh 25-point grid, then repeat it at another time to see what changes.</p>
            {s.upgrade.eligible === false ? <div className="ptrActions">
              <p>The one-time $19 pack isn’t available on this account. Use your existing sessions to run a grid.</p>
              <a className="ptAlt" href="/new-scan">Open scan builder ↗</a>
            </div> : <>
              <p><b>50 phone sessions · 1 Revenue Report</b><br /><small>One per account. No subscription. No expiration.</small></p>
              <div className="ptrActions">
                <button type="button" className="mainButton" onClick={() => onAudit(false)}>Unlock my neighborhood audit · $19</button>
                <button type="button" className="ptUnder" onClick={() => onAudit(true)}>Choose a client’s market</button>
              </div>
            </>}
            <Monthly s={s} token={token} />
          </div>
          <div className="ptPane">
            <div className="ptrLine">Neighborhood view <strong>5 × 5</strong></div>
            <PocketMap lat={s.lat} lng={s.lng} spacing={1} mark={view.mark} />
            <small>Highlighted · this search &nbsp; / &nbsp; Gray · unchecked</small>
          </div>
        </div>}
      </section>}
      {s.upgrade.signedIn && !s.upgrade.hasPassword && <p className="ptrFine">You’re signed in on this browser. Use the link sent to {s.email} to choose a password for other devices.</p>}
    </div>
  );
}
