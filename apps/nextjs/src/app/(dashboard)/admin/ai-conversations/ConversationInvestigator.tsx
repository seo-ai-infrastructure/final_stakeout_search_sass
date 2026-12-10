'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronDown, FileText, MapPin, Search, Video } from 'lucide-react';
import type { ConversationInvestigation, InvestigatorFinding } from '@/lib/conversationInvestigator';
import type { ConversationReport } from '@/lib/conversationReport';
import { conversationFinished } from '@/lib/conversationInvestigatorStatus';
import styles from './ConversationInvestigator.module.css';

type FindingFilter = 'all' | InvestigatorFinding['kind'];

const filters: Record<FindingFilter, string> = {
  all: 'All findings',
  loss: 'Name lost',
  gain: 'Name gained',
  gap: 'Evidence gaps',
  stable: 'Unchanged mentions',
  mention: 'Name found in reply',
};

function ReceiptLink({ receipt, point, scanId }: {
  receipt: InvestigatorFinding['receipts'][number]; point: number; scanId: string;
}) {
  const params = new URLSearchParams({ pinId: receipt.pinId, name: receipt.name, sha256: receipt.sha256 });
  const href = '/api/admin/conversations/' + encodeURIComponent(scanId) + '/artifact?' + params;
  return (
    <a href={href} target="_blank" rel="noreferrer" className={styles.receiptLink}
      aria-label={'Point ' + point + ' · ' + receipt.label + ' (opens in a new tab)'}>
      {receipt.name.endsWith('.mp4') ? <Video size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
      <span>{receipt.label}</span> <ArrowUpRight size={13} aria-hidden="true" />
    </a>
  );
}

function ReplyExcerpt({ text, business }: { text: string; business: string }) {
  const name = business.trim();
  if (!name) return <blockquote>{text}</blockquote>;
  const match = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').exec(text);
  if (!match) return <blockquote>{text}</blockquote>;
  return <blockquote>{text.slice(0, match.index)}<mark>{match[0]}</mark>{text.slice(match.index + match[0].length)}</blockquote>;
}

function FindingCard({ finding, scanId, business, onInspectPoint }: {
  finding: InvestigatorFinding;
  scanId: string;
  business: string;
  onInspectPoint?: (pinId: string, turn: number) => void;
}) {
  const attached = finding.receipts.filter(receipt =>
    !finding.screenEvidence?.some(screen => screen.turn === receipt.turn && screen.receiptName === receipt.name)
  );
  return (
    <li className={styles.finding} data-kind={finding.kind}>
      <div className={styles.findingHeading}>
        <p className={styles.point}><span>Turn {finding.turn}</span><span>Point {finding.point}</span></p>
        {onInspectPoint && (
          <button type="button" className={styles.mapButton}
            aria-label={'Show point ' + finding.point + ', turn ' + finding.turn + ' on map'}
            onClick={() => onInspectPoint(finding.pinId, finding.turn)}>
            <MapPin size={14} aria-hidden="true" /> Show on map
          </button>
        )}
      </div>
      <h4>{finding.title}</h4>
      {finding.prompt && <p className={styles.prompt}><span>Prompt</span> {finding.prompt}</p>}
      <p className={styles.detail}>{finding.detail}</p>
      {finding.xmlExcerpt && <figure className={styles.screen}>
        <figcaption>Turn {finding.turn} · Captured reply excerpt</figcaption>
        <ReplyExcerpt text={finding.xmlExcerpt} business={finding.kind === 'mention' ? business : ''} />
      </figure>}
      {finding.screenEvidence?.map(screen => {
        const receipt = finding.receipts.find(file => file.turn === screen.turn && file.name === screen.receiptName);
        return receipt && (
          <figure className={styles.screen} key={screen.receiptName}>
            <figcaption>Turn {screen.turn} · Name visible in screen text</figcaption>
            <ReplyExcerpt text={screen.snippet} business={business} />
            <ReceiptLink receipt={receipt} point={finding.point} scanId={scanId} />
          </figure>
        );
      })}
      {attached.length > 0 && (
        <ul className={styles.receipts} aria-label={'Receipts for point ' + finding.point + ', turn ' + finding.turn}>
          {attached.map(receipt => (
            <li key={receipt.pinId + '/' + receipt.name}>
              <ReceiptLink receipt={receipt} point={finding.point} scanId={scanId} />
            </li>
          ))}
        </ul>
      )}
      {!finding.receipts.length && <p className={styles.noReceipt}>No receipt is available for this finding.</p>}
    </li>
  );
}

export function ConversationInvestigatorEmpty() {
  return (
    <section className={styles.panel} aria-label="Conversation Investigator">
      <div className={styles.heading}>
        <div>
          <h2>Conversation Investigator</h2>
          <p>Available after your first Conversation Loop scan finishes.</p>
        </div>
        <button type="button" className={styles.trigger} disabled>
          <Search size={15} aria-hidden="true" /> Investigate this scan
        </button>
      </div>
    </section>
  );
}

export default function ConversationInvestigator({ report, watchlist = [], onInspectPoint }: {
  report: ConversationReport;
  watchlist?: string[];
  onInspectPoint?: (pinId: string, turn: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState<FindingFilter>('all');
  const [limit, setLimit] = useState(4);
  const [result, setResult] = useState<{ key: string; scope: string; value: ConversationInvestigation } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const panelId = useId();
  const filterId = useId();
  const body = JSON.stringify({ watchlist });
  const evidence = useMemo(()=>JSON.stringify(report.pins.map(pin=>{
    const p=pin.insights?.conversation?.progress;
    return [pin.id,p?.attemptId,p?.turns,p?.artifacts.map(file=>[file.name,file.sha256])];
  })),[report]);
  const scope = JSON.stringify([report.id,report.status,report.targetBusiness,evidence,body]);
  const requestKey = JSON.stringify([scope,retry]);
  const investigation = result?.scope === scope ? result.value : null;
  const complete = result?.key === requestKey;
  const failure = error?.key === requestKey ? error.message : '';
  const running = !conversationFinished(report.status);

  useEffect(() => {
    if (!open || running || complete || failure) return;
    const controller = new AbortController();
    async function investigate() {
      try {
        const response = await fetch('/api/admin/conversations/' + encodeURIComponent(report.id) + '/investigate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) {
          if ([401,403,404].includes(response.status) && !controller.signal.aborted) setResult(null);
          const message = response.status === 401 ? 'Sign in again to investigate this scan.'
            : response.status === 403 ? 'This account does not have access to this investigation.'
            : response.status === 404 ? 'This conversation scan is unavailable.'
            : 'The investigation could not be loaded.';
          throw new Error(message);
        }
        const value: ConversationInvestigation = await response.json();
        if (!controller.signal.aborted) setResult({ key: requestKey, scope, value });
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError({ key: requestKey, message: cause instanceof Error && cause.name === 'Error'
            ? cause.message : 'The investigation could not be loaded.' });
        }
      }
    }
    void investigate();
    return () => controller.abort();
  }, [body, complete, failure, open, report.id, requestKey, running, scope]);

  const findings = investigation?.findings ?? [];
  const filtered = findings.filter(finding => filter === 'all' || finding.kind === filter);
  return (
    <section className={styles.panel} data-results-open={open && !!investigation} aria-label="Conversation Investigator">
      <div className={styles.heading}>
        <div>
          <h2>Conversation Investigator</h2>
          <p>{running ? 'Available when this scan finishes.' : report.targetBusiness ? <>Track mentions of <strong>{report.targetBusiness}</strong> across the four turns.</> : 'Track business mentions across the four turns.'}</p>
        </div>
        <button type="button" className={styles.trigger} disabled={running}
          onClick={() => setOpen(value => !value)} aria-expanded={open} aria-controls={panelId}>
          {open ? <ChevronDown size={16} aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
          {open ? 'Hide investigation' : 'Investigate this scan'}
        </button>
      </div>
      <div id={panelId} hidden={!open}>
        {open && !investigation && !failure && <p className={styles.message} role="status">Checking turn evidence across the scan…</p>}
        {open && failure && (
          <div className={styles.message}>
            <span role="alert">{failure}</span>
            <button type="button" className="report-button" onClick={() => setRetry(value => value + 1)}>Try again</button>
          </div>
        )}
        {open && !!investigation?.readFailureCount && !failure && (
          <div className={styles.message} role="status">
            <span>{investigation.readFailureCount} {investigation.readFailureCount===1?'receipt could':'receipts could'} not be read or verified.</span>
            <button type="button" className="report-button" disabled={!complete}
              onClick={()=>setRetry(value=>value+1)}>{complete?'Retry evidence':'Checking evidence…'}</button>
          </div>
        )}
        {open && investigation && (
          <div className={styles.result}>
            <dl className={styles.metrics} aria-label="Investigation coverage">
              <div><dt>Readable turns</dt><dd>{investigation.readableTurns}<small> / {investigation.totalPins * 4}</small></dd></div>
              <div><dt>Scan points</dt><dd>{investigation.totalPins}</dd></div>
              {investigation.finalXmlPoints > 0 && <div><dt>Points using final XML</dt><dd>{investigation.finalXmlPoints}</dd></div>}
              {investigation.finalXmlPoints < investigation.totalPins && <div><dt>Comparable text pairs</dt><dd>{investigation.comparablePairs}</dd></div>}
              {investigation.comparablePairs > 0 && <div><dt>Mentions lost in saved text</dt><dd>{investigation.lossCount}</dd></div>}
            </dl>
            {findings.length > 0 ? (
              <>
                <div className={styles.toolbar}>
                  <div>
                    <h3>Turn findings</h3>
                    <p role="status">Showing {Math.min(limit, filtered.length)} of {filtered.length} findings</p>
                  </div>
                  <label className={styles.srOnly} htmlFor={filterId}>Filter findings</label>
                  <select id={filterId} value={filter} onChange={event => {
                    setFilter(event.target.value as FindingFilter);
                    setLimit(4);
                  }}>
                    {(Object.keys(filters) as FindingFilter[]).map(kind => (
                      <option key={kind} value={kind}>
                        {filters[kind]} ({kind === 'all' ? findings.length : findings.filter(finding => finding.kind === kind).length})
                      </option>
                    ))}
                  </select>
                </div>
                {filtered.length > 0 ? (
                  <ul className={styles.list}>
                    {filtered.slice(0, limit).map(finding => (
                      <FindingCard key={finding.id} finding={finding} scanId={report.id} business={report.targetBusiness || ''} onInspectPoint={onInspectPoint} />
                    ))}
                  </ul>
                ) : <p className={styles.message}>No findings match this filter.</p>}
                {filtered.length > limit && (
                  <button className={'report-button ' + styles.more} type="button" onClick={() => setLimit(value => value + 4)}>
                    Show more findings <ChevronDown size={14} aria-hidden="true" />
                  </button>
                )}
              </>
            ) : <p className={styles.message}>There are no point findings available for this scan.</p>}
            {findings.length > 0 && investigation.nextStep && (
              <p className={styles.nextStep}><strong>Next check</strong> {investigation.nextStep}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
