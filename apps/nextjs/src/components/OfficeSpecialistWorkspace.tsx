'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Check, Download, ExternalLink, FileText, Loader2, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { OfficeWorkOrderDetail, OfficeWorkerHealth } from '@stakeout/core/officeTypes';
import { officeSpecialistLabel, type OfficeGbpSourceOption, type OfficeGoogleSourceOptions, type OfficeReportingSelection, type OfficeSpecialist, type OfficeSpecialistDraft, type OfficeSpecialistReport } from '@stakeout/core/officeSpecialistTypes';
import { officeListingKey } from './office3d/officePresentation';
import styles from './OfficeSpecialistWorkspace.module.css';

export type OfficeSpecialistSources = {
  listings: OfficeGbpSourceOption[];
  google: OfficeGoogleSourceOptions;
  worker: OfficeWorkerHealth;
  capabilities: { canAnalyze: boolean; note?: string };
  defaultPeriod: { from: string; to: string };
  notes?: string[];
};
export type OfficeSpecialistRequest = ({ specialist: 'gbp'; profileId: string; locationId: string }
  | ({ specialist: 'reporting' } & OfficeReportingSelection)) & { requestKey: string };
type ScanChoice = { id: string; targetBusiness: string; keyword: string; createdAt: string };
type AssignmentProps = {
  specialist: OfficeSpecialist;
  scans: ScanChoice[];
  listings: OfficeGbpSourceOption[];
  sources: OfficeSpecialistSources | null;
  loading: boolean;
  error: string;
  actionError: string;
  canAnalyze: boolean;
  workerReady: boolean;
  submitting: boolean;
  onRefresh: () => void;
  onAssign: (selection: OfficeSpecialistRequest) => Promise<boolean>;
};

const dateTime = (value: string) => Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Time unavailable';
const dateOnly = (value: string) => Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : value;
const safeHref = (value?: string) => {
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
};

export function officeReportingSelectionError(selection: OfficeReportingSelection): string | null {
  const scan = Boolean(selection.scanId), listing = Boolean(selection.profileId && selection.locationId);
  if (scan === listing) return 'Choose one saved scan or connected listing as the client source.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selection.from) || !/^\d{4}-\d{2}-\d{2}$/.test(selection.to)
    || !Number.isFinite(Date.parse(selection.from)) || !Number.isFinite(Date.parse(selection.to)) || selection.from > selection.to) return 'Choose a valid reporting period with the start on or before the end.';
  if ((selection.gscSiteUrl || selection.gaPropertyId) && !selection.confirmSources) return 'Confirm that the selected Google properties belong to this client.';
  if (selection.pageUrl) {
    try {
      const url = new URL(selection.pageUrl);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) return 'Enter a full HTTP or HTTPS page URL without a fragment or login information.';
    } catch { return 'Enter the full page URL, including https://.'; }
  }
  return null;
}

export default function OfficeSpecialistWorkspace({ specialist, scans, listings, sources, loading, error, actionError, canAnalyze, workerReady, submitting, onRefresh, onAssign }: AssignmentProps) {
  const [anchorType, setAnchorType] = useState<'scan' | 'listing'>(specialist === 'gbp' ? 'listing' : 'scan');
  const [anchor, setAnchor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [gscSiteUrl, setGscSiteUrl] = useState('');
  const [gaPropertyId, setGaPropertyId] = useState('');
  const [pageUrl, setPageUrl] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [validation, setValidation] = useState('');
  const request = useRef<{ input: string; key: string } | null>(null);
  const instance = useId();
  const selectedListing = listings.find(item => officeListingKey(item) === anchor) ?? null;
  const selectedScan = scans.find(item => item.id === anchor) ?? null;
  const selectedName = anchorType === 'listing' ? selectedListing?.name : selectedScan?.targetBusiness;
  const providersSelected = Boolean(gscSiteUrl || gaPropertyId);
  const sourceReady = anchorType === 'listing' ? Boolean(selectedListing?.eligible) : Boolean(selectedScan);
  const available = sources !== null && !loading && !error;

  useEffect(() => {
    if (sources?.defaultPeriod) { setFrom(previous => previous || sources.defaultPeriod.from); setTo(previous => previous || sources.defaultPeriod.to); }
  }, [sources?.defaultPeriod]);

  const resetConfirmation = () => { setConfirmed(false); setValidation(''); };
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!available || !sourceReady || !canAnalyze || !workerReady || submitting) return;
    const reporting: OfficeReportingSelection = {
      ...(anchorType === 'scan' ? { scanId: selectedScan!.id } : { profileId: selectedListing!.profileId, locationId: selectedListing!.locationId }),
      from, to, ...(gscSiteUrl ? { gscSiteUrl } : {}), ...(gaPropertyId ? { gaPropertyId } : {}),
      ...(pageUrl.trim() ? { pageUrl: pageUrl.trim() } : {}), confirmSources: !providersSelected || confirmed,
    };
    const problem = specialist === 'reporting' ? officeReportingSelectionError(reporting) : null;
    if (problem) { setValidation(problem); return; }
    const body = specialist === 'gbp'
      ? { specialist: 'gbp' as const, profileId: selectedListing!.profileId, locationId: selectedListing!.locationId }
      : { specialist: 'reporting' as const, ...reporting };
    const input = JSON.stringify(body);
    if (request.current?.input !== input) request.current = { input, key: crypto.randomUUID() };
    if (await onAssign({ ...body, requestKey: request.current.key })) request.current = null;
  }

  return <form className={styles.form} onSubmit={submit} aria-label={`Assign to ${officeSpecialistLabel(specialist)}`}>
    <p className={styles.intro}>{specialist === 'gbp'
      ? 'Review a connected Google listing, find evidence gaps, and prepare drafts for your approval.'
      : 'Build a client update from a saved scan or listing and the Google properties you choose.'}</p>
    <div className={styles.sourceToolbar}><span>{loading ? 'Loading connected sources…' : sources ? 'Account sources loaded' : 'Connect an authorized source'}</span><button type="button" className={styles.textButton} onClick={onRefresh} disabled={loading || submitting}><RefreshCw size={12} className={loading ? styles.spin : undefined} /> Refresh sources</button></div>
    {error && <p className={styles.error} role="alert">{error} Use Refresh sources to try again.</p>}
    {sources?.notes?.map((note, index) => <p key={index} className={styles.helper}>{note}</p>)}
    <fieldset className={styles.fields} disabled={!available || submitting}>
      <legend className={styles.srOnly}>Assignment sources</legend>
      {specialist === 'reporting' && <label className={styles.field}><span>Client source</span><select value={anchorType} onChange={event => { setAnchorType(event.target.value as 'scan' | 'listing'); setAnchor(''); resetConfirmation(); }}><option value="scan">Saved scan</option><option value="listing">Connected Google listing</option></select></label>}
      {anchorType === 'listing' ? <label className={styles.field}><span>Google listing</span><select value={anchor} onChange={event => { setAnchor(event.target.value); resetConfirmation(); }} required><option value="">Choose a listing</option>{listings.map(listing => <option key={officeListingKey(listing)} value={officeListingKey(listing)} disabled={!listing.eligible}>{listing.name}{listing.eligible ? '' : ' · unavailable'} · {listing.locationId.split('/').at(-1)}</option>)}</select></label>
        : <label className={styles.field}><span>Saved scan for this client</span><select value={anchor} onChange={event => { setAnchor(event.target.value); resetConfirmation(); }} required><option value="">Choose a saved scan</option>{scans.map(scan => <option key={scan.id} value={scan.id}>{scan.targetBusiness} · {scan.keyword} · {dateOnly(scan.createdAt)}</option>)}</select></label>}
      {anchorType === 'listing' && selectedListing && <div className={styles.scope}><strong>{selectedListing.name}</strong><span>Google profile: {selectedListing.profileId}</span><span>Listing: {selectedListing.locationId}</span>{selectedListing.note && <span>{selectedListing.note}</span>}</div>}
      {available && anchorType === 'listing' && !listings.length && <p className={styles.helper}>No connected listings are available in this client view. Choose All clients or <a href="/profiles">open Listings</a> to manage your Google connection.</p>}
      {available && anchorType === 'listing' && listings.length > 0 && !listings.some(listing => listing.eligible) && <p className={styles.helper}>These listings are not currently eligible for specialist work. {[...new Set(listings.map(listing => listing.note).filter(Boolean))].join(' ')} <a href="/profiles">Review listing access</a></p>}
      {available && anchorType === 'scan' && !scans.length && <p className={styles.helper}>No completed scans are available in this client view. Choose a connected listing or <a href="/scans">open Search</a>.</p>}
      {specialist === 'reporting' && <>
        <div className={styles.dateFields}><label className={styles.field}><span>Period start</span><input type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); resetConfirmation(); }} required /></label><label className={styles.field}><span>Period end</span><input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); resetConfirmation(); }} required /></label></div>
        <p className={styles.helper}>The report compares this window with the preceding window of the same length. Each source records its own coverage and freshness.</p>
        <div className={styles.subheading}>Optional Google evidence</div>
        {sources?.google.note && <p className={styles.helper}>{sources.google.note}</p>}
        {!sources?.google.connected && <p className={styles.helper}>Search Console and Analytics are not connected. You can still report on the selected saved source. <a href="/api/google/connect">Connect Google</a></p>}
        <label className={styles.field}><span>Search Console property</span><select value={gscSiteUrl} onChange={event => { setGscSiteUrl(event.target.value); resetConfirmation(); }} disabled={!sources?.google.connected}><option value="">Do not include Search Console</option>{sources?.google.sites.map(site => <option key={site.id} value={site.id}>{site.label} · {site.id}</option>)}</select></label>
        <label className={styles.field}><span>GA4 property</span><select value={gaPropertyId} onChange={event => { setGaPropertyId(event.target.value); resetConfirmation(); }} disabled={!sources?.google.connected}><option value="">Do not include Analytics</option>{sources?.google.properties.map(property => <option key={property.id} value={property.id}>{property.label} · {property.id}</option>)}</select></label>
        {providersSelected && <>
          <label className={styles.field}><span>Exact page URL <small>(optional)</small></span><input type="url" placeholder="https://example.com/location" value={pageUrl} onChange={event => { setPageUrl(event.target.value); resetConfirmation(); }} maxLength={2000} aria-describedby={`${instance}-scope`} /></label>
          <p className={styles.scopeNote} id={`${instance}-scope`}>{pageUrl.trim() ? `Page scope: ${pageUrl.trim()}. The report will note any source that cannot provide this exact scope.` : 'Whole-property scope: all pages in each selected Google property will be included. A shared property can contain data for other locations or clients.'}</p>
          <label className={styles.checkbox}><input type="checkbox" checked={confirmed} onChange={event => { setConfirmed(event.target.checked); setValidation(''); }} required /><span>I confirm that these exact Google properties belong to <strong>{selectedName || 'the client source selected above'}</strong> and that the {pageUrl.trim() ? 'exact page' : 'whole-property'} scope is appropriate.</span></label>
        </>}
      </>}
    </fieldset>
    <p className={styles.safety}><ShieldCheck size={15} /><span>{specialist === 'gbp' ? 'Saves a reviewable brief and drafts. Publishing requires your separate approval.' : 'Saves a private report in this account. Downloading a report does not send it to a client.'} <strong>0 new phone sessions.</strong></span></p>
    {!workerReady && canAnalyze && <p className={styles.helper} role="status">The specialist worker is getting connected. Saved work remains available.</p>}
    {(validation || actionError) && <p className={styles.error} role="alert">{validation || actionError}</p>}
    <button type="submit" className={styles.primary} disabled={!available || !sourceReady || !canAnalyze || !workerReady || submitting || (specialist === 'reporting' && providersSelected && !confirmed)}>{submitting ? <Loader2 size={15} className={styles.spin} /> : <ArrowRight size={15} />}{submitting ? 'Saving assignment…' : `Assign to ${officeSpecialistLabel(specialist)}`}</button>
  </form>;
}

const metricValue = (value: number | null, unit: string) => value === null || !Number.isFinite(value) ? 'Not available'
  : new Intl.NumberFormat(undefined, { maximumFractionDigits: unit === 'count' ? 0 : 2 }).format(value) + (unit === 'percent' ? '%' : '');
const sourceAnchor = (orderId: string, sourceId: string) => `office-source-${Array.from(orderId, char => char.codePointAt(0)!.toString(16)).join('-')}_${Array.from(sourceId, char => char.codePointAt(0)!.toString(16)).join('-')}`;

function SourceCitations({ ids, report, orderId }: { ids: string[]; report: OfficeSpecialistReport; orderId: string }) {
  return <div className={styles.citations}>{ids.map(id => {
    const source = report.sources.find(item => item.id === id);
    return source ? <a key={id} href={`#${sourceAnchor(orderId, id)}`}>{source.label}</a> : null;
  })}</div>;
}

export function OfficeSpecialistReportView({ order, report, canApprove, onActionChanged }: {
  order: OfficeWorkOrderDetail; report: OfficeSpecialistReport; canApprove: boolean; onActionChanged: () => void;
}) {
  return <div className={styles.report}>
    <div className={styles.reportToolbar}><span>Saved {dateTime(report.generatedAt)}</span><div><a href={`/api/office/${encodeURIComponent(order.id)}/export?format=html`} download><Download size={13} /> HTML</a><a href={`/api/office/${encodeURIComponent(order.id)}/export?format=markdown`} download><Download size={13} /> Markdown</a></div></div>
    <p className={styles.summary}>{report.summary}</p>
    {report.period && <div className={styles.period}><strong>{dateOnly(report.period.from)} – {dateOnly(report.period.to)}</strong><span>Compared with {dateOnly(report.period.previousFrom)} – {dateOnly(report.period.previousTo)}</span></div>}
    {report.metrics.length > 0 && <div className={styles.metrics}>{report.metrics.map(metric => <article className={styles.metric} key={metric.id}><h4>{metric.label}</h4><strong>{metricValue(metric.value, metric.unit)}</strong>{metric.previous !== null && <span>Previous: {metricValue(metric.previous, metric.unit)}</span>}<p>{metric.note}</p><SourceCitations ids={metric.sourceIds} report={report} orderId={order.id} /></article>)}</div>}
    {report.findings.length > 0 && <section aria-labelledby={`findings-${order.id}`}><h4 className={styles.sectionTitle} id={`findings-${order.id}`}><FileText size={15} /> Findings and next steps</h4>{report.findings.map(finding => <article key={finding.id} className={styles.finding} data-priority={finding.priority}><div><h5>{finding.title}</h5><span className={styles.badge}>{finding.priority === 'info' ? 'Observation' : `${finding.priority} priority`}</span></div><p>{finding.text}</p>{finding.nextStep && <p className={styles.nextStep}><strong>Next step:</strong> {finding.nextStep}</p>}<SourceCitations ids={finding.sourceIds} report={report} orderId={order.id} /></article>)}</section>}
    {report.tables.map(table => <section key={table.id}><h4 className={styles.sectionTitle}>{table.title}</h4>{table.note && <p className={styles.helper}>{table.note}</p>}<div className={styles.tableScroll} tabIndex={0} role="region" aria-label={table.title}><table><thead><tr>{table.columns.map(column => <th scope="col" key={column.key}>{column.label}</th>)}</tr></thead><tbody>{table.rows.length ? table.rows.map((row, index) => <tr key={index}>{table.columns.map(column => <td key={column.key}>{row[column.key] ?? 'Not available'}</td>)}</tr>) : <tr><td colSpan={Math.max(1, table.columns.length)}>No rows were available in this snapshot.</td></tr>}</tbody></table></div><SourceCitations ids={table.sourceIds} report={report} orderId={order.id} /></section>)}
    {report.drafts.length > 0 && <section aria-labelledby={`drafts-${order.id}`}><h4 className={styles.sectionTitle} id={`drafts-${order.id}`}>Drafts for your approval</h4><p className={styles.helper}>Review and edit each draft. Every publication requires an explicit approval for its saved Google destination.</p>{report.drafts.map(draft => <DraftReview key={`${order.id}:${draft.id}`} order={order} draft={draft} canApprove={canApprove} onActionChanged={onActionChanged} />)}</section>}
    {report.limitations.length > 0 && <section className={styles.limitations} aria-label="Coverage and limitations"><h4><TriangleAlert size={15} /> Coverage and limitations</h4><ul>{report.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}</ul></section>}
    <section aria-labelledby={`sources-${order.id}`}><h4 className={styles.sectionTitle} id={`sources-${order.id}`}>Source ledger</h4><p className={styles.helper}>These source snapshots and coverage notes were saved with this report.</p><ol className={styles.sources}>{report.sources.map(source => <li key={source.id} id={sourceAnchor(order.id, source.id)} tabIndex={-1}><div><strong>{source.label}</strong><span className={styles.badge} data-state={source.status}>{source.status.replaceAll('_', ' ')}</span></div><p>{source.note}</p>{source.scope && <p><strong>Scope:</strong> {source.scope}</p>}<small>Snapshot {dateTime(source.capturedAt)}</small>{safeHref(source.href) && <a href={safeHref(source.href)!} target="_blank" rel="noopener noreferrer">Open source <ExternalLink size={11} /></a>}</li>)}</ol></section>
    <p className={styles.fingerprint}>Saved evidence fingerprint: {order.snapshotHash}</p>
  </div>;
}

type DraftAction = { id: string; draftId: string; status: 'SUCCEEDED' | 'RUNNING' | 'FAILED' | 'UNKNOWN'; message: string; updatedAt?: string };
function DraftReview({ order, draft, canApprove, onActionChanged }: { order: OfficeWorkOrderDetail; draft: OfficeSpecialistDraft; canApprove: boolean; onActionChanged: () => void }) {
  const [text, setText] = useState(draft.text);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const request = useRef<{ input: string; key: string } | null>(null);
  const mounted = useRef(true);
  const submitLock = useRef(false);
  const instance = useId();
  const action = (order as OfficeWorkOrderDetail & { actions?: DraftAction[] }).actions?.find(item => item.draftId === draft.id);
  const blocked = succeeded || uncertain || Boolean(action);
  const completed = succeeded || action?.status === 'SUCCEEDED';
  const verb = draft.kind === 'review_reply' ? 'Publish review reply' : draft.kind === 'post' ? 'Publish Google post' : 'Update listing description';

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function publish(event: React.FormEvent) {
    event.preventDefault();
    if (!confirmed || !canApprove || blocked || busy || submitLock.current || !text.trim()) return;
    submitLock.current = true; setBusy(true); setMessage('');
    const input = JSON.stringify([draft.id, text.trim()]);
    if (request.current?.input !== input) request.current = { input, key: crypto.randomUUID() };
    try {
      const response = await fetch(`/api/office/${encodeURIComponent(order.id)}/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftId: draft.id, text: text.trim(), confirm: true, requestKey: request.current.key }),
      });
      const body = await response.json().catch(() => ({}));
      if (!mounted.current) return;
      if (!response.ok) {
        if (response.status >= 500 || response.status === 409) setUncertain(true);
        setMessage(typeof body.error === 'string' ? body.error : typeof body.action?.message === 'string' ? body.action.message : 'The action could not be completed. Refresh its saved status before trying again.');
      } else {
        const outcome = body.action;
        if (outcome?.status === 'SUCCEEDED') setSucceeded(true);
        else setUncertain(true);
        setMessage(typeof outcome?.message === 'string' ? outcome.message : 'The action was received. Refresh the saved status to verify its outcome.');
      }
      setConfirmed(false);
    } catch {
      if (mounted.current) { setUncertain(true); setConfirmed(false); setMessage('The connection ended before publication could be confirmed. Check the saved action status and Google destination before taking another action.'); }
    } finally {
      submitLock.current = false;
      if (mounted.current) { setBusy(false); onActionChanged(); }
    }
  }

  return <details className={styles.draft}><summary><span>{draft.title}</span><span>{completed ? 'Approval recorded' : action?.status === 'RUNNING' ? 'Processing' : action?.status === 'FAILED' ? 'Action failed' : uncertain || action?.status === 'UNKNOWN' ? 'Check outcome' : 'Review draft'}</span></summary><form onSubmit={publish} className={styles.draftBody} aria-label={`Approve ${draft.title}`}>
    <p className={styles.helper}>{draft.note}</p>
    <div className={styles.destination}><strong>Exact Google destination</strong><span>{draft.destination.label}</span><span>Profile: {draft.destination.profileId}</span><span>Listing: {draft.destination.locationId}</span>{draft.destination.reviewId && <span>Review: {draft.destination.reviewId}</span>}{safeHref(draft.href) && <a href={safeHref(draft.href)!} target="_blank" rel="noopener noreferrer">Open existing editor <ExternalLink size={12} /></a>}</div>
    {draft.originalText !== undefined && draft.originalText !== null && <details className={styles.original}><summary>Text recorded when this draft was prepared</summary><p>{draft.originalText || 'No existing text.'}</p></details>}
    <label className={styles.field} htmlFor={`${instance}-draft`}><span>{draft.kind === 'description' ? 'Listing description' : draft.kind === 'review_reply' ? 'Review reply' : 'Google post'} · {completed ? 'prepared draft' : 'editable draft'}</span><textarea id={`${instance}-draft`} rows={7} value={text} maxLength={draft.kind === 'description' ? 750 : draft.kind === 'post' ? 1500 : 4096} onChange={event => { setText(event.target.value); setConfirmed(false); setMessage(''); }} disabled={busy || blocked} /></label>
    {completed && <p className={styles.helper}>The approved text may include edits made at submission. Open the Google destination to inspect the saved text and publication status.</p>}
    {(message || action?.message) && <p className={completed ? styles.success : styles.actionMessage} role="status">{completed && <Check size={14} />}{message || action?.message}</p>}
    {blocked ? <div className={styles.safety}><ShieldCheck size={15} /><span>{completed ? 'This draft’s approved action is recorded. Google profiles shows its current publication status.' : action?.status === 'FAILED' ? 'This action failed and cannot be resubmitted from the saved draft. Review the Google destination, then create a new assignment if another change is needed.' : 'Publication is pending or its outcome needs checking. A second publish action is disabled.'} <button type="button" className={styles.textButton} onClick={onActionChanged}>Refresh saved status</button></span></div> : <>
      <label className={styles.checkbox}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy || !canApprove} /><span>I approve this exact text for <strong>{draft.destination.label}</strong>{draft.destination.reviewId ? `, review ${draft.destination.reviewId}` : ''}. {draft.kind === 'description' ? 'This replaces the listing description.' : 'It will be published to Google.'}</span></label>
      <button type="submit" className={styles.approveButton} disabled={!confirmed || !canApprove || busy || !text.trim()}>{busy ? <Loader2 size={14} className={styles.spin} /> : <ShieldCheck size={14} />}{busy ? 'Submitting approval…' : verb}</button>
      {!canApprove && <p className={styles.helper}>Active Office access is required to approve a publication.</p>}
    </>}
  </form></details>;
}
