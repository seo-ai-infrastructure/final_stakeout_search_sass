'use client';

import { useId, useMemo } from 'react';
import { ArrowRight, ArrowUpRight, ChevronDown, FileText } from 'lucide-react';
import { phraseKey } from '@stakeout/core/conversationObservations';
import { buildConversationBranchReport } from '@/lib/conversationBranchReport';
import type { ConversationReport } from '@/lib/conversationReport';
import type { ObservationSet } from './ConversationCharts';
import styles from './ConversationBranches.module.css';

type BranchReport = ReturnType<typeof buildConversationBranchReport>;
type Turn = BranchReport['rows'][number];
type Family = BranchReport['groups'][number];
export type BranchReceiptStatus = 'loading' | 'failed' | 'ready';
type Inspect = (pinId: string, turn: number) => void;

const evidenceNotes: Record<Turn['evidenceState'], string> = {
  ready: 'No qualifying follow-up was identified in this retained passage.',
  notAnalyzed: 'Follow-up questions have not been analyzed for this reply.',
  unread: 'This XML has not been read for this turn.',
  failed: 'The XML receipt could not be read or verified.',
  noExcerpt: 'The XML has no attributable reply passage for this turn.',
  noArchive: 'No final XML receipt is available for this point.',
  legacy: 'The earlier capture format has no verified final XML for this turn.',
};

function familyLabels(ids: Turn['promptBranches'], groups: Family[]) {
  return groups.filter(group => ids.includes(group.id)).map(group => group.label).join(' · ');
}

function TurnTrace({ row, groups, business, onInspect, branchStatus }: {
  row: Turn;
  groups: Family[];
  business: string;
  onInspect: Inspect;
  branchStatus: BranchReceiptStatus;
}) {
  const reading = branchStatus === 'loading' && !!row.xmlHref;
  const unavailable = branchStatus === 'failed' && !!row.xmlHref;
  const prompt = row.submittedPrompt ?? row.plannedPrompt;
  const promptLabel = row.submittedPrompt ? 'Submitted prompt' : row.plannedPrompt ? 'Planned prompt' : 'Prompt';
  const tested = row.submittedPrompt ? familyLabels(row.promptBranches, groups) || 'Unclassified' : '';
  const next = familyLabels(row.nextBranches, groups);
  const shared = familyLabels(row.overlap, groups);
  const competitors = row.named.filter(name => phraseKey(name) !== phraseKey(business));
  const signals = row.signals.filter(signal => !row.offers.some(offer => offer.text === signal.text));
  const hasExcerpt = !!row.excerpt && ![...row.offers, ...signals].some(quote => quote.text === row.excerpt);

  return (
    <li className={styles.turn}>
      <div className={styles.number} aria-hidden="true">{row.turn}</div>
      <div className={styles.turnBody}>
        <div className={styles.promptHeading}>
          <div>
            <div className={styles.meta}>Turn {row.turn} <span>·</span> {promptLabel}</div>
            <h3>{prompt ?? 'Prompt unavailable'}</h3>
          </div>
          {tested && <span className={styles.family}>{tested}</span>}
        </div>
        <div className={styles.comparison}>
          <div className={styles.offers}>
            <h4>{row.offers.length > 1 ? 'Google’s qualifying follow-ups' : 'Google’s qualifying follow-up'}</h4>
            {row.offers.length > 0 ? (
              <ul>
                {row.offers.map((offer, index) => (
                  <li key={index}>
                    <blockquote>{offer.text}</blockquote>
                    <small>{familyLabels(offer.branches, groups) || 'Unclassified'}</small>
                  </li>
                ))}
              </ul>
            ) : <p className={styles.note}>{reading ? 'Reading retained reply…' : unavailable ? 'Reply analysis unavailable.' : evidenceNotes[row.evidenceState]}</p>}
          </div>
          <div className={styles.next}>
            <h4>Next prompt tested</h4>
            {row.nextPrompt ? (
              <>
                <blockquote>{row.nextPrompt}</blockquote>
                <small>{next || 'Unclassified'}</small>
                {row.comparison === 'overlap' && shared && <p className={styles.match}>Shared family · {shared}</p>}
                {row.comparison === 'different' && <p className={styles.match}>Different family from the retained follow-up.</p>}
                {row.comparison === 'unknown' && row.offers.length > 0 && <p className={styles.match}>Family comparison unknown.</p>}
              </>
            ) : <p className={styles.note}>{row.turn === 4 ? 'End of the four-turn scan.' : 'No verified next submission.'}</p>}
          </div>
        </div>
        {!reading && <div className={styles.names}>
          <span><strong>{business || 'Tracked business'}</strong> · {row.targetNamed ? 'Named in retained reply' : 'Mention unknown'}</span>
          {competitors.length > 0 && <span><strong>Watched names found</strong> · {competitors.join(', ')}</span>}
        </div>}
        {(hasExcerpt || signals.length > 0) && (
          <details className={styles.source}>
            <summary>Retained reply evidence <ChevronDown size={14} aria-hidden="true" /></summary>
            {hasExcerpt && <blockquote>{row.excerpt}</blockquote>}
            {signals.map((signal, index) => (
              <div key={index}>
                <small>{familyLabels(signal.branches, groups)}</small>
                <blockquote>{signal.text}</blockquote>
              </div>
            ))}
          </details>
        )}
        <div className={styles.receiptActions}>
          {row.xmlHref && <a href={row.xmlHref} target="_blank" rel="noreferrer"
            aria-label={`Open XML for point ${row.pointNumber}, turn ${row.turn} (opens in a new tab)`}>
            <FileText size={15} aria-hidden="true" />Open XML <ArrowUpRight size={13} aria-hidden="true" />
          </a>}
          <button type="button" onClick={() => onInspect(row.pinId, row.turn)}
            aria-label={`Inspect point ${row.pointNumber}, turn ${row.turn}`}>
            Inspect turn <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  );
}

function actionContext(group: Family) {
  if (!group.replyTurns) return `${group.promptTurns} tested ${group.promptTurns === 1 ? 'prompt' : 'prompts'} only`;
  const points = `${group.replyPoints} ${group.replyPoints === 1 ? 'point' : 'points'}`;
  return group.offerTurns
    ? `${points} · ${group.offerTurns} ${group.offerTurns === 1 ? 'turn' : 'turns'} with follow-ups`
    : `${points} · ${group.replyTurns} ${group.replyTurns === 1 ? 'turn' : 'turns'} with reply evidence`;
}

function FamilySummary({ branchReport, coverageId, checksId, branchStatus }: {
  branchReport: BranchReport; coverageId: string; checksId: string; branchStatus: BranchReceiptStatus;
}) {
  const { groups, rows, totals } = branchReport;
  if (branchStatus !== 'ready') return (
    <section className={styles.panel} id={coverageId} tabIndex={-1} aria-busy={branchStatus === 'loading'} aria-label="Branch coverage across scan points">
      <h3>Branch coverage across points</h3>
      <p className={styles.caption}>{branchStatus === 'loading'
        ? 'Reading retained replies to count follow-up offers and rank profile checks.'
        : 'The receipt analysis could not be loaded. Retry receipt analysis to see branch coverage and ranked checks.'}</p>
    </section>
  );
  const read = totals.analyzedReplyTurns > 0;
  const actions = groups.filter(group => group.promptTurns > 0 || group.replyTurns > 0)
    .sort((a, b) => b.replyPoints - a.replyPoints || b.offerTurns - a.offerTurns ||
      b.replyTurns - a.replyTurns || b.promptTurns - a.promptTurns);
  const unknown = rows.flatMap(row => {
    const quotes = row.offers.filter(offer => !offer.branches.length);
    return quotes.length ? [{ row, quotes }] : [];
  });
  return (
    <div className={styles.scope}>
      <section className={styles.panel} id={coverageId} tabIndex={-1} aria-label="Branch coverage across scan points">
        <h3>Branch coverage across points</h3>
        <p className={styles.caption}>
          {totals.submittedTurns} of {totals.plannedTurns} prompts verified · {totals.analyzedReplyTurns} replies analyzed across {totals.analyzedPoints} of {totals.plannedPoints} points.
        </p>
        {totals.offeredQuestions > 0 && <div className={styles.coverageFact}>
          <p><strong>{totals.classifiedQuestions} of {totals.offeredQuestions}</strong> quoted follow-up {totals.offeredQuestions === 1 ? 'offer' : 'offers'} matched a family.</p>
          {totals.unclassifiedQuestions > 0 && <details className={styles.unclassified}>
            <summary>Review {totals.unclassifiedQuestions} unclassified {totals.unclassifiedQuestions === 1 ? 'follow-up' : 'follow-ups'} <ChevronDown size={14} aria-hidden="true" /></summary>
            <ul>{unknown.map(({ row, quotes }) => (
              <li key={row.pinId + '/' + row.turn}>
                <div>
                  <strong>Point {row.pointNumber} · Turn {row.turn}</strong>
                  {row.xmlHref && <a href={row.xmlHref} target="_blank" rel="noreferrer"
                    aria-label={`Open XML for unclassified follow-up at point ${row.pointNumber}, turn ${row.turn} (opens in a new tab)`}>
                    Open XML <ArrowUpRight size={13} aria-hidden="true" />
                  </a>}
                </div>
                {quotes.map(quote => <blockquote key={quote.text}>{quote.text}</blockquote>)}
              </li>
            ))}</ul>
          </details>}
        </div>}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Branch family</th><th scope="col">Tested prompts</th><th scope="col">Turns with a follow-up</th><th scope="col">Points with reply evidence</th></tr></thead>
            <tbody>{groups.map(group => (
              <tr key={group.id}>
                <th scope="row">{group.label}</th>
                <td>{group.promptTurns}</td>
                <td>{read ? group.offerTurns : '—'}</td>
                <td>{read ? group.replyPoints : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className={styles.footnote}>Each quoted offer counts once per point and turn. Point totals include retained questions and other reply passages. A turn can cover several families.</p>
      </section>
      {actions.length > 0 && <section className={styles.panel} id={checksId} tabIndex={-1} aria-label="Business profile and website checks">
        <h3>Profile and website checks</h3>
        <p className={styles.caption}>Families with reply evidence at more points appear first.</p>
        <div className={styles.checks}>
          {actions.map((group, index) => (
            <details key={group.id} className={styles.action} open={index === 0}>
              <summary><span>{group.label}<small>{actionContext(group)}</small></span><ChevronDown size={15} aria-hidden="true" /></summary>
              <dl>
                <div><dt>Google Business Profile</dt><dd>{group.gbp}</dd></div>
                <div><dt>Website</dt><dd>{group.website}</dd></div>
                <div><dt>Proof to verify</dt><dd>{group.proof}</dd></div>
              </dl>
            </details>
          ))}
        </div>
      </section>}
    </div>
  );
}

export default function ConversationBranches({ report, data, pinId, onInspect, branchStatus = 'ready' }: {
  report: ConversationReport;
  data: ObservationSet | null;
  pinId: string;
  onInspect: Inspect;
  branchStatus?: BranchReceiptStatus;
}) {
  const branchReport = useMemo(() => buildConversationBranchReport(report, data), [report, data]);
  const coverageId = useId();
  const checksId = useId();
  const hasChecks = branchStatus === 'ready' && branchReport.groups.some(group => group.replyTurns > 0 || group.promptTurns > 0);
  const rows = branchReport.rows.filter(row => row.pinId === pinId);
  const point = report.pins.find(item => item.id === pinId);
  const location = [point?.city, point?.stateCode].filter(Boolean).join(', ');
  return (
    <section className={styles.branches} aria-label="Conversation branch trace">
      <div className={styles.trace}>
        <header>
          <h2>Conversation branch trace</h2>
          {rows.length > 0 && <p className={styles.caption}>Point {rows[0].pointNumber}{location && ' · ' + location} · {rows.filter(row => row.submittedPrompt).length} of 4 prompts verified</p>}
          {branchStatus !== 'ready' && <p className={styles.caption} role="status">
            {branchStatus === 'loading' ? 'Reading the final XML for this branch trace…' : 'Receipt analysis unavailable.'}
          </p>}
          <nav className={styles.jump} aria-label="Branch report sections">
            <a href={'#' + coverageId}>Branch coverage</a>
            {hasChecks && <a href={'#' + checksId}>Profile and website checks</a>}
          </nav>
        </header>
        {rows.length > 0 ? <ol className={styles.timeline} aria-label={`Turns at point ${rows[0].pointNumber}`}>
          {rows.map(row => <TurnTrace key={row.turn} row={row} groups={branchReport.groups} business={report.targetBusiness} onInspect={onInspect} branchStatus={branchStatus} />)}
        </ol> : <p className={styles.caption}>Choose a scan point to inspect its conversation.</p>}
      </div>
      <FamilySummary branchReport={branchReport} coverageId={coverageId} checksId={checksId} branchStatus={branchStatus} />
    </section>
  );
}
