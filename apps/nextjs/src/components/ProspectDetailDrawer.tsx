'use client';

import { useEffect, useRef, useState } from 'react';
import type { Activity } from '@/lib/prospectAnalytics';
import styles from './Prospects.module.css';

type Range = { low: number; high: number };
export type ProspectRow = { opens?: number; lastOpened?: string | null; played?: boolean; key: string; name: string; points: number; averagePosition: number | null; inTop3: number; rating: number | null; reviews: number | null; lsaPoints: number; adPoints: number; list: 'contender' | 'spender' | null; chain?: boolean; chainTagged?: boolean; status?: string | null; prospectId?: string | null };
type Site = { url: string; reachable: boolean; https: boolean; mobileViewport: boolean; tapToCall: boolean; email: string | null; adTags: boolean; note: string | null; emails?: string[]; facebook?: string | null; instagram?: string | null; contactForm?: string | null; phone?: string | null; pagesRead?: number; foundBy?: string };
export type ProspectDetail = {
  id: string; key: string; name: string; status: string; notes: string; website: string | null; link: string | null; unlockedAt: string;
  keyword?: string; place?: string; totalPoints?: number; activity?: Activity;
  market?: { keyword: string; searches: number; cpc: number | null; why: string }[]; visibility?: { score: number } | null;
  row: ProspectRow; figures: { searches: number | null; cpc: number | null; via: string } | null; site: Site | null;
  assumptions: { callRate: number; closeRate: number; jobValue: number };
  projection: { searches: number; cpc: number | null; visitsNow: Range; visitsTop3: Range; extraVisits: Range; extraCalls: Range; extraJobs: Range; extraRevenue: Range; adCost: Range | null } | null;
  draft: { subject: string; body: string; variant: string };
};
export type ProspectSourceContext = { scanId: string; keyword?: string; place?: string; at?: string };
export const PROSPECT_STAGES: Record<string, string> = { unlocked: 'Ready to contact', contacted: 'Contacted', replied: 'Replied', won: 'Won', skip: 'Skipped' };
export const prospectDate = (value: string) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
const activityDate = (value: string) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
const rangeText = (value: Range, prefix = '') => value.low === value.high ? `${prefix}${value.low.toLocaleString('en-US')}` : `${prefix}${value.low.toLocaleString('en-US')}–${prefix}${value.high.toLocaleString('en-US')}`;
const positionText = (seconds: number | null, duration: number | null) => seconds === null ? 'Not recorded' : `${Math.round(seconds)}s${duration !== null ? ` / ${Math.round(duration)}s` : ' · duration not recorded'}`;
const deviceText = (value: string | null) => value === 'phone' ? 'Phone' : value === 'desktop' ? 'Desktop' : 'Device not recorded';
function externalUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined; } catch { return undefined; }
}

export default function ProspectDetailDrawer({ prospect: p, source, busy, error, notice, onClose, onPatch }: {
  prospect: ProspectDetail; source: ProspectSourceContext | null; busy: string; error: string; notice: string;
  onClose: () => void; onPatch: (body: Record<string, unknown>, action?: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const draftField = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState({ subject: p.draft.subject, body: p.draft.body });
  const [copyMessage, setCopyMessage] = useState('');
  useEffect(() => { setDraft({ subject: p.draft.subject, body: p.draft.body }); setCopyMessage(''); }, [p.id, p.draft.subject, p.draft.body]);
  useEffect(() => { if (notice) setCopyMessage(''); }, [notice]);
  useEffect(() => {
    const element = dialog.current;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus({ preventScroll: true });
    return () => { element?.close(); document.body.style.overflow = previousOverflow; const returnTo = origin?.isConnected ? origin : document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'); returnTo?.focus({ preventScroll: true }); };
  }, []);
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopyMessage('Copied. Nothing was sent.'); }
    catch { if (text === `${draft.subject}\n\n${draft.body}`) { draftField.current?.focus(); draftField.current?.select(); } setCopyMessage('Copy was unavailable. Select the text and use your device’s Copy command.'); }
  };
  const a = p.activity;
  const records = a?.recordings ?? [];
  const timeline = [...(a?.timeline ?? [])].reverse();
  const emails = p.site?.emails?.length ? p.site.emails : p.site?.email ? [p.site.email] : [];
  const link = externalUrl(p.link);
  const keyword = p.keyword || source?.keyword;
  const place = p.place || source?.place;
  const blocked = Boolean(busy);
  const lowest = a?.worstPlays ?? records.filter((record) => record.role === 'worst').reduce((sum, record) => sum + record.plays, 0);
  const highest = a?.bestPlays ?? records.filter((record) => record.role === 'best').reduce((sum, record) => sum + record.plays, 0);

  return <dialog ref={dialog} className={styles.drawer} aria-labelledby="prospect-detail-title" onCancel={onClose} onClick={(event) => {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }}>
    <header className={styles.drawerHeader}>
      <div><p className={styles.eyebrow}>Saved prospect</p><h2 id="prospect-detail-title">{p.name}</h2><p>{place || 'Source scan'}{keyword ? ` · “${keyword}”` : ''}</p></div>
      <button ref={closeButton} type="button" className={styles.iconButton} onClick={onClose} aria-label="Close prospect details">×</button>
    </header>
    <div className={styles.drawerBody}>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {(notice || copyMessage) && <p className={styles.notice} role="status">{copyMessage || notice}</p>}
      <section className={styles.drawerSection}>
        <div className={styles.stageLine}><label htmlFor="prospect-stage">Outreach stage</label><select id="prospect-stage" className={styles.field} value={p.status} disabled={blocked} onChange={(event) => onPatch({ status: event.target.value }, 'status')}>{Object.entries(PROSPECT_STAGES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <p className={styles.help}>Set manually. Changing this stage does not send a message, place a call, or detect a reply.</p>
        <p className={styles.help}>Brief created {prospectDate(p.unlockedAt)}. Opening this saved brief again is free.</p>
      </section>

      <section className={styles.drawerSection} aria-labelledby="prospect-activity-title">
        <h3 id="prospect-activity-title">Recorded engagement</h3>
        <p className={styles.help}>Activity on this shared brief. Viewer identity and actual reading are not verified.</p>
        <dl className={styles.activityStats}>
          <div><dt>Brief opens</dt><dd>{a ? a.opens.toLocaleString('en-US') : '—'}</dd></div>
          <div><dt>Bottom reached</dt><dd>{a ? a.reads.toLocaleString('en-US') : '—'}</dd><span>Approximate loaded signal</span></div>
          <div><dt>Lowest-ranking video</dt><dd>{a ? lowest.toLocaleString('en-US') : '—'} <small>plays</small></dd></div>
          <div><dt>Highest-ranking video</dt><dd>{a ? highest.toLocaleString('en-US') : '—'} <small>plays</small></dd></div>
        </dl>
        <p className={styles.help}>{a?.lastActivity ? `Latest activity: ${activityDate(a.lastActivity)} ET · ${deviceText(a.lastDevice)}` : 'No recorded activity yet.'}</p>
        {records.length > 0 && <div className={styles.recordings}>{records.map((record, index) => {
          const known = record.watchedSeconds !== null && record.lengthSeconds !== null && record.lengthSeconds > 0 && record.watchedSeconds >= 0 && record.watchedSeconds <= record.lengthSeconds;
          return <div key={`${record.pinId ?? 'unknown'}:${record.role}:${index}`} className={styles.recording}>
            <div><h4>{record.role === 'worst' ? 'Lowest-ranking video' : record.role === 'best' ? 'Highest-ranking video' : 'Recording'}</h4><span>{record.plays.toLocaleString('en-US')} {record.plays === 1 ? 'play' : 'plays'}</span></div>
            <p>Furthest position <strong>{positionText(record.watchedSeconds, record.lengthSeconds)}</strong></p>
            <div className={styles.positionTrack} aria-hidden="true"><span style={{ width: known ? `${record.watchedSeconds! / record.lengthSeconds! * 100}%` : '0%' }} /></div>
            <p className={styles.help}>Last play {activityDate(record.lastPlayed)} ET · {deviceText(record.lastDevice)}</p>
          </div>;
        })}</div>}
        <p className={styles.help}>Furthest position is a playback cursor, not time watched or proof of completion. A bottom signal means the end of the brief loaded; it does not prove it was read. Signed-in owner views and identifiable mail scanners are excluded.</p>
      </section>

      <section className={styles.drawerSection}>
        <h3>Activity timeline</h3>
        {timeline.length ? <><ol className={styles.timeline}>{timeline.map((event) => <li key={event.id}>
          <strong>{event.kind === 'open' ? 'Brief link opened' : event.kind === 'read' ? 'Bottom of brief loaded' : `Play recorded · ${event.role === 'worst' ? 'lowest-ranking video' : event.role === 'best' ? 'highest-ranking video' : 'recording'}`}</strong>
          <p>{activityDate(event.at)} ET · {deviceText(event.device)}</p>
          {event.kind === 'play' && <p>Position at this event: {positionText(event.watchedSeconds, event.lengthSeconds)}</p>}
          {event.kind === 'read' && <p>Approximate signal. Actual reading is not verified.</p>}
        </li>)}</ol>{a?.timelineTruncated && <p className={styles.help}>Showing the latest {timeline.length.toLocaleString('en-US')} of {a.timelineTotal.toLocaleString('en-US')} recorded events. Counts above include the full history.</p>}</> : <p className={styles.help}>No brief opens, bottom reaches, or recording plays are recorded. Changing an outreach stage does not create engagement events.</p>}
      </section>

      <section className={styles.drawerSection}>
        <h3>Scan observations</h3>
        <dl className={styles.facts}>
          <div><dt>Average local position</dt><dd>{p.row.averagePosition === null ? 'Not seen in local results' : p.row.averagePosition.toFixed(1)}</dd></div>
          <div><dt>Local result observations</dt><dd>{p.row.points.toLocaleString('en-US')}{typeof p.totalPoints === 'number' ? ` of ${p.totalPoints.toLocaleString('en-US')}` : ''} points</dd></div>
          <div><dt>Local Services Ads</dt><dd>{p.row.lsaPoints.toLocaleString('en-US')} points</dd></div>
          <div><dt>Google Ads</dt><dd>{p.row.adPoints.toLocaleString('en-US')} points</dd></div>
          <div><dt>Rating / reviews</dt><dd>{p.row.reviews === null ? 'Not recorded' : `${p.row.rating?.toFixed(1) ?? '—'} / ${p.row.reviews.toLocaleString('en-US')}`}</dd></div>
        </dl>
        <p className={styles.help}>These observations belong to this brief’s source scan{source?.at ? ` from ${prospectDate(source.at)}` : ''}. Ad counts are points where an ad appeared, not clicks or spending. Other source scans keep their own observations and paid brief histories.</p>
        {source?.scanId && <a className={styles.textButton} href={`/scans/${encodeURIComponent(source.scanId)}`}>Open source scan</a>}
      </section>

      <section className={styles.drawerSection}>
        <h3>Outreach draft</h3>
        <p className={styles.help}>Review and edit before copying. Nothing is sent here.{link && <> The link opens <a href={link} target="_blank" rel="noopener noreferrer">this prospect’s 90-day brief</a>.</>}</p>
        <label className={styles.label} htmlFor="prospect-draft-subject">Subject</label><input id="prospect-draft-subject" className={styles.field} value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} />
        <label className={styles.label} htmlFor="prospect-draft-body">Message</label><textarea ref={draftField} id="prospect-draft-body" className={styles.draft} rows={10} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
        <div className={styles.actions}>
          <button type="button" className={styles.primaryButton} onClick={() => copy(`${draft.subject}\n\n${draft.body}`)}>Copy draft</button>
          {emails[0] && <a className={styles.button} target="_blank" rel="noopener noreferrer" href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(emails[0])}&su=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`}>Open in Gmail</a>}
          <button type="button" className={styles.button} disabled={blocked || p.status === 'contacted'} onClick={() => onPatch({ status: 'contacted' }, 'status')}>Mark contacted</button>
        </div>
        <button type="button" className={styles.textButton} disabled={blocked} onClick={() => onPatch({ recheck: true }, 'fig')}>{busy === 'fig' ? 'Rebuilding…' : 'Rebuild the brief'}</button>
      </section>

      <section className={styles.drawerSection} id="prospect-contact-details">
        <h3>Contact details</h3>
        <form className={styles.websiteForm} onSubmit={(event) => { event.preventDefault(); onPatch({ website: String(new FormData(event.currentTarget).get('website') ?? '') }, 'site'); }}>
          <label className={styles.label} htmlFor="prospect-website">Business website</label><div><input id="prospect-website" name="website" key={p.id + (p.website ?? '')} defaultValue={p.website ?? ''} placeholder="https://" className={styles.field} /><button className={styles.button} disabled={blocked}>{busy === 'site' ? 'Checking…' : 'Check'}</button></div>
        </form>
        {!p.site && <><p className={styles.help}>No website was found on this business’s listing. Enter its address or look again.</p><button type="button" className={styles.textButton} disabled={blocked} onClick={() => onPatch({ recheck: true }, 'fig')}>{busy === 'fig' ? 'Looking…' : 'Look again'}</button></>}
        {p.site && <>
          {p.site.foundBy === 'listing' && <p className={styles.help}>Website taken from the business listing. Check that it belongs to this business before writing.</p>}
          <dl className={styles.facts}><div><dt>Email</dt><dd>{emails.length ? emails.map((email) => <span key={email} className={styles.contactValue}>{email}<button type="button" className={styles.textButton} onClick={() => copy(email)}>Copy</button></span>) : `Not found${p.site.pagesRead ? ` on ${p.site.pagesRead} checked pages` : ''}`}</dd></div>
            {p.site.phone && <div><dt>Phone</dt><dd><a href={`tel:${p.site.phone.replace(/[^+0-9]/g, '')}`}>{p.site.phone}</a></dd></div>}
            {([['Contact form', p.site.contactForm], ['Facebook', p.site.facebook], ['Instagram', p.site.instagram]] as const).map(([label, url]) => externalUrl(url) ? <div key={label}><dt>{label}</dt><dd><a href={externalUrl(url)} target="_blank" rel="noopener noreferrer">Open {label.toLowerCase()}</a></dd></div> : null)}
          </dl>
          <details className={styles.details}><summary>Website checks</summary>{p.site.note && <p className={styles.help}>{p.site.note}</p>}<dl className={styles.facts}>{([['Loads over HTTPS', p.site.https], ['Phone viewport', p.site.mobileViewport], ['Tap-to-call link', p.site.tapToCall], ['Ad tags on site', p.site.adTags]] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{p.site?.reachable ? value ? 'Yes' : 'No' : 'Not recorded'}</dd></div>)}</dl></details>
        </>}
      </section>

      <section className={styles.drawerSection}>
        <details className={styles.details}><summary>90-day modeled opportunity</summary>
          <p className={styles.help}>Modeled ranges, not measured outcomes or a promise of results.</p>
          {!p.projection ? <><p className={styles.help}>Search figures were unavailable or insufficient, so no opportunity is projected.</p><button type="button" className={styles.button} disabled={blocked} onClick={() => onPatch({ recheck: true }, 'fig')}>{busy === 'fig' ? 'Looking…' : 'Look again'}</button></> : <>
            <p className={styles.help}>{p.market && p.market.length > 1 ? `Based on ${p.market.length} searches: ${p.market.map((entry) => entry.keyword).join(', ')}.` : `Based on Google Ads figures for “${p.figures?.via ?? keyword ?? 'this search'}” (${p.figures?.searches?.toLocaleString('en-US') ?? '—'} searches per month).`} The largest search is counted in full and others at 40%. The model assumes a top-three listing receives 7%–12% of searches, or 3%–6% where ads fill the top of the page.{typeof p.visibility?.score === 'number' ? ` Current visibility score: ${p.visibility.score.toFixed(1)} of 100.` : ''}</p>
            <dl className={styles.facts}>{([['Searches', p.projection.searches.toLocaleString('en-US')], ['Visits now', rangeText(p.projection.visitsNow)], ['Visits in the top 3', rangeText(p.projection.visitsTop3)], ['Extra calls', rangeText(p.projection.extraCalls)], ['Extra jobs', rangeText(p.projection.extraJobs)], ['Extra revenue', rangeText(p.projection.extraRevenue, '$')], ...(p.projection.adCost ? [['Cost to buy those visits with ads', rangeText(p.projection.adCost, '$')]] : [])] as [string, string][]).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            <form className={styles.assumptions} onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); onPatch({ assumptions: { callRate: Number(data.get('call')) / 100, closeRate: Number(data.get('close')) / 100, jobValue: Number(data.get('job')) } }, 'assume'); }}>
              <label>Calls per 100 visits<input name="call" type="number" min={0.5} max={90} step={0.5} key={'call' + p.assumptions.callRate} defaultValue={+(p.assumptions.callRate * 100).toFixed(1)} className={styles.field} required /></label>
              <label>Jobs per 100 calls<input name="close" type="number" min={1} max={100} step={1} key={'close' + p.assumptions.closeRate} defaultValue={+(p.assumptions.closeRate * 100).toFixed(0)} className={styles.field} required /></label>
              <label>Average job, $<input name="job" type="number" min={1} step={1} key={'job' + p.assumptions.jobValue} defaultValue={p.assumptions.jobValue} className={styles.field} required /></label>
              <button className={styles.button} disabled={blocked}>{busy === 'assume' ? 'Recalculating…' : 'Recalculate'}</button>
            </form>
          </>}
        </details>
      </section>

      <section className={styles.drawerSection}><h3>Your notes</h3><form onSubmit={(event) => { event.preventDefault(); onPatch({ notes: String(new FormData(event.currentTarget).get('notes') ?? '') }, 'notes'); }}><label className={styles.srOnly} htmlFor="prospect-notes">Notes for this prospect</label><textarea id="prospect-notes" name="notes" key={p.id} defaultValue={p.notes} rows={4} maxLength={4000} placeholder="Context, questions, or a next step…" className={styles.draft} /><button className={styles.button} disabled={blocked}>{busy === 'notes' ? 'Saving…' : 'Save notes'}</button></form></section>
    </div>
    <footer className={styles.drawerFooter}>{link && <a className={styles.primaryButton} href={link} target="_blank" rel="noopener noreferrer">Open saved brief</a>}<button type="button" className={styles.button} onClick={() => document.getElementById('prospect-contact-details')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}>Contact details</button></footer>
  </dialog>;
}
