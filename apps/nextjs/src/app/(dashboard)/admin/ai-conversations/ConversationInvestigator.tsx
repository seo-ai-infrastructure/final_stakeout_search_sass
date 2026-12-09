'use client';

import { useEffect, useId, useState } from 'react';
import { ArrowUpRight, ChevronDown, MapPin, Search } from 'lucide-react';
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
      {receipt.label} <ArrowUpRight size={13} aria-hidden="true" />
    </a>
  );
}

function FindingCard({ finding, scanId, onInspectPoint }: {
  finding: InvestigatorFinding;
  scanId: string;
  onInspectPoint?: (pinId: string, turn: number) => void;
}) {
  return (
    <li className={styles.finding} data-kind={finding.kind}>
      <div className={styles.findingHeading}>
        <div>
          <p className={styles.point}>Point {finding.point} · Turn {finding.turn}</p>
          <h4>{finding.title}</h4>
        </div>
        {onInspectPoint && (
          <button type="button" className={styles.mapButton}
            aria-label={'Show point ' + finding.point + ', turn ' + finding.turn + ' on map'}
            onClick={() => onInspectPoint(finding.pinId, finding.turn)}>
            <MapPin size={14} aria-hidden="true" /> Show on map
          </button>
        )}
      </div>
      {finding.prompt && <blockquote className={styles.prompt}>{finding.prompt}</blockquote>}
      <p className={styles.detail}>{finding.detail}</p>
      {finding.xmlExcerpt && <div className={styles.screen}>
        <p>Turn {finding.turn} · Captured reply excerpt</p>
        <blockquote>{finding.xmlExcerpt}</blockquote>
      </div>}
      {finding.screenEvidence?.map(screen => {
        const receipt = finding.receipts.find(file => file.turn === screen.turn && file.name === screen.receiptName);
        return receipt && (
          <div className={styles.screen} key={screen.receiptName}>
            <p>Turn {screen.turn} · Name visible in screen text</p>
            <blockquote>{screen.snippet}</blockquote>
            <ReceiptLink receipt={receipt} point={finding.point} scanId={scanId} />
          </div>
        );
      })}
      {finding.receipts.length > 0 ? (
        <ul className={styles.receipts} aria-label={'Receipts for point ' + finding.point}>
          {finding.receipts.filter(receipt =>
            !finding.screenEvidence?.some(screen => screen.turn === receipt.turn && screen.receiptName === receipt.name)
          ).map(receipt => (
            <li key={receipt.pinId + '/' + receipt.name}>
              <ReceiptLink receipt={receipt} point={finding.point} scanId={scanId} />
            </li>
          ))}
        </ul>
      ) : <p className={styles.noReceipt}>No receipt is available for this finding.</p>}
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
        <button type="button" className="report-button" disabled>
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
  const [result, setResult] = useState<{ key: string; value: ConversationInvestigation } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const panelId = useId();
  const filterId = useId();
  const body = JSON.stringify({ watchlist });
  const requestKey = JSON.stringify([report.id, body, retry]);
  const investigation = result?.key === requestKey ? result.value : null;
  const failure = !investigation && error?.key === requestKey ? error.message : '';
  const running = !conversationFinished(report.status);

  useEffect(() => {
    if (!open || running || investigation || failure) return;
    const controller = new AbortController();
    async function investigate() {
      try {
        const response = await fetch('/api/admin/conversations/' + encodeURIComponent(report.id) + '/investigate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) {
          const message = response.status === 401 ? 'Sign in again to investigate this scan.'
            : response.status === 403 ? 'This account does not have access to this investigation.'
            : response.status === 404 ? 'This conversation scan is unavailable.'
            : 'The investigation could not be loaded.';
          throw new Error(message);
        }
        const value: ConversationInvestigation = await response.json();
        if (!controller.signal.aborted) setResult({ key: requestKey, value });
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError({ key: requestKey, message: cause instanceof Error && cause.name === 'Error'
            ? cause.message : 'The investigation could not be loaded.' });
        }
      }
    }
    void investigate();
    return () => controller.abort();
  }, [body, failure, investigation, open, report.id, requestKey, running]);

  const findings = investigation?.findings ?? [];
  const filtered = findings.filter(finding => filter === 'all' || finding.kind === filter);
  return (
    <section className={styles.panel} aria-label="Conversation Investigator">
      <div className={styles.heading}>
        <div>
          <h2>Conversation Investigator</h2>
          <p>{running ? 'Available when this scan finishes.' : 'Follow the tracked name across turns and inspect the original receipts.'}</p>
        </div>
        <button type="button" className="report-button" disabled={running}
          onClick={() => setOpen(value => !value)} aria-expanded={open} aria-controls={panelId}>
          <Search size={15} aria-hidden="true" />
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
        {open && investigation && (
          <div className={styles.result}>
            <div className={styles.metrics} role="status">
              <span><b>{investigation.readableTurns} / {investigation.totalPins * 4}</b> readable turns</span>
              {investigation.finalXmlPoints>0 && <span><b>{investigation.finalXmlPoints}</b> {investigation.finalXmlPoints === 1 ? 'point' : 'points'} using final XML</span>}
              {investigation.finalXmlPoints<investigation.totalPins && <span><b>{investigation.comparablePairs}</b> comparable text pairs</span>}
              {investigation.comparablePairs > 0 && (
                <span><b>{investigation.lossCount}</b> lost {investigation.lossCount === 1 ? 'mention' : 'mentions'} in saved text</span>
              )}
            </div>
            {investigation.nextStep && <p className={styles.nextStep}><strong>Next check</strong> {investigation.nextStep}</p>}
            {findings.length > 0 ? (
              <>
                <div className={styles.toolbar}>
                  <label htmlFor={filterId}>Findings</label>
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
                      <FindingCard key={finding.id} finding={finding} scanId={report.id} onInspectPoint={onInspectPoint} />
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
          </div>
        )}
      </div>
    </section>
  );
}
