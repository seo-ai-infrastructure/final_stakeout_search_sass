'use client';

import { useId, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronDown, FileText } from 'lucide-react';
import type { BranchId } from '@stakeout/core/conversationBranches';
import { phraseKey } from '@stakeout/core/conversationObservations';
import { buildConversationBranchReport, type BranchGroup, type BranchTurnRow } from '@/lib/conversationBranchReport';
import type { ConversationReport } from '@/lib/conversationReport';
import type { ObservationSet } from './ConversationCharts';
import styles from './ConversationBranches.module.css';

type BranchReport = ReturnType<typeof buildConversationBranchReport>;
export type BranchReceiptStatus = 'loading' | 'failed' | 'ready';
type Inspect = (pinId: string, turn: number) => void;

const evidenceNotes: Record<BranchTurnRow['evidenceState'], string> = {
  ready: 'No qualifying follow-up identified in this passage.',
  notAnalyzed: 'Follow-ups have not been analyzed for this reply.',
  unread: 'This turn’s XML has not been read.',
  failed: 'The XML receipt could not be verified.',
  noExcerpt: 'The XML has no attributable reply passage for this turn.',
  noArchive: 'No final XML receipt is available for this point.',
  legacy: 'This capture used an earlier format without verified final XML.',
};

function countLabel(count: number, noun: string) {
  return count + ' ' + noun + (count === 1 ? '' : 's');
}

function familyLabels(ids: BranchTurnRow['promptBranches'], groups: BranchGroup[]) {
  return groups.filter(group => ids.includes(group.id)).map(group => group.label).join(' · ');
}

function ReceiptActions({ row, onInspect }: { row: BranchTurnRow; onInspect: Inspect }) {
  return <div className={styles.receiptActions}>
    <button type="button" className="report-button" onClick={() => onInspect(row.pinId, row.turn)}
      aria-label={`Inspect point ${row.pointNumber}, turn ${row.turn}`}>
      Inspect turn <ArrowRight size={14} aria-hidden="true" />
    </button>
    {row.xmlHref && <a href={row.xmlHref} target="_blank" rel="noreferrer"
      aria-label={`Open XML for point ${row.pointNumber}, turn ${row.turn} (opens in a new tab)`}>
      <FileText size={14} aria-hidden="true" /> Original XML <ArrowUpRight size={13} aria-hidden="true" />
    </a>}
  </div>;
}

function TurnTrace({ row, groups, business, onInspect, branchStatus }: {
  row: BranchTurnRow; groups: BranchGroup[]; business: string; onInspect: Inspect; branchStatus: BranchReceiptStatus;
}) {
  const prompt = row.submittedPrompt ?? row.plannedPrompt;
  const tested = row.submittedPrompt ? familyLabels(row.promptBranches, groups) || 'Unclassified' : '';
  const next = familyLabels(row.nextBranches, groups);
  const shared = familyLabels(row.overlap, groups);
  const competitors = row.named.filter(name => phraseKey(name) !== phraseKey(business));
  const signals = row.signals.filter(signal => !row.offers.some(offer => offer.text === signal.text));
  const hasExcerpt = !!row.excerpt && ![...row.offers, ...signals].some(quote => quote.text === row.excerpt);
  const reading = branchStatus === 'loading' && !!row.xmlHref;
  const unavailable = branchStatus === 'failed' && !!row.xmlHref;
  const note = reading ? 'Reading retained reply…' : unavailable ? 'Reply analysis unavailable.' : evidenceNotes[row.evidenceState];

  return <li className={styles.turn}>
    <details className={styles.turnDetails}>
      <summary>
        <span className={styles.turnNumber} aria-hidden="true">T{row.turn}</span>
        <span className={styles.turnTitle}>
          <small>Turn {row.turn} · {row.submittedPrompt ? 'Submitted prompt' : row.plannedPrompt ? 'Planned prompt' : 'Prompt'}</small>
          <strong>{prompt ?? 'Prompt unavailable'}</strong>
        </span>
        {tested && <span className={styles.turnFamily}>{tested}</span>}
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      <div className={styles.turnBody}>
        <div className={styles.comparison}>
          <div>
            <h4>Follow-ups Google offered</h4>
            {row.offers.length > 0 ? <ul>{row.offers.map(offer => <li key={offer.text}>
              <blockquote>{offer.text}</blockquote><small>{familyLabels(offer.branches, groups) || 'Unclassified'}</small>
            </li>)}</ul> : <p>{note}</p>}
          </div>
          <div>
            <h4>Next prompt tested</h4>
            {row.nextPrompt ? <>
              <blockquote>{row.nextPrompt}</blockquote><small>{next || 'Unclassified'}</small>
              {row.comparison === 'overlap' && shared && <p>Shared family · {shared}</p>}
              {row.comparison === 'different' && <p>The tested prompt followed a different family.</p>}
              {row.comparison === 'unknown' && row.offers.length > 0 && <p>Family overlap is unknown.</p>}
            </> : <p>{row.turn === 4 ? 'The scan ends at this turn.' : 'No verified next submission.'}</p>}
          </div>
        </div>
        {!reading && <div className={styles.names}>
          <span>{business || 'Tracked business'} · <strong>{row.targetNamed===true ? 'Named in retained reply' : row.targetNamed===false ? 'Not mentioned in the reviewed turn' : 'Mention unknown'}</strong></span>
          {competitors.length > 0 && <span>Watched names found · {competitors.join(', ')}</span>}
        </div>}
        {(hasExcerpt || signals.length > 0) && <details className={styles.more}>
          <summary>Retained reply passages <ChevronDown size={15} aria-hidden="true" /></summary>
          {hasExcerpt && <blockquote>{row.excerpt}</blockquote>}
          {signals.map(signal => <div key={signal.text}><small>{familyLabels(signal.branches, groups)}</small>
            <blockquote>{signal.text}</blockquote></div>)}
        </details>}
        <ReceiptActions row={row} onInspect={onInspect} />
      </div>
    </details>
  </li>;
}

function FamilyDetail({ family, rows, onInspect, canRead }: {
  family: BranchGroup; rows: BranchTurnRow[]; onInspect: Inspect; canRead: boolean;
}) {
  const [limit, setLimit] = useState(2);
  const matches = rows.flatMap(row => {
    const offers = row.offers.filter(offer => offer.branches.includes(family.id));
    const passages = row.signals.filter(signal => signal.branches.includes(family.id) && !offers.some(offer => offer.text === signal.text));
    const prompt = row.promptBranches.includes(family.id) ? row.submittedPrompt : null;
    const quotes = [
      ...offers.map(offer => ({ label: 'Follow-up offered by Google', text: offer.text })),
      ...passages.map(passage => ({ label: 'Reply passage', text: passage.text })),
      ...(prompt ? [{ label: 'Tested prompt', text: prompt }] : []),
    ];
    return quotes.length ? [{ row, quotes, priority: offers.length ? 2 : passages.length ? 1 : 0 }] : [];
  }).sort((a, b) => b.priority - a.priority);

  function evidenceQuote(quote: { label: string; text: string }) {
    return <div className={quote.label === 'Tested prompt' ? styles.promptQuote : styles.quote} key={quote.label + quote.text}>
      <small>{quote.label}</small><blockquote>{quote.text}</blockquote>
    </div>;
  }

  return <>
    <header className={styles.detailHeading}>
      <h3>{family.label}</h3>
      <p>{countLabel(matches.length, 'matching turn')}{canRead ? ' across submitted prompts and analyzed replies.' : ' in verified prompts. Reply evidence is unavailable.'}</p>
    </header>
    {matches.length ? <ul className={styles.matches}>{matches.slice(0, limit).map(({ row, quotes }) =>
      <li key={row.pinId + '/' + row.turn}>
        <h4>Point {row.pointNumber} <span>·</span> Turn {row.turn}</h4>
        {evidenceQuote(quotes[0])}
        {quotes.length > 1 && <details className={styles.more}>
          <summary>{countLabel(quotes.length - 1, 'additional quote')} at this turn <ChevronDown size={14} aria-hidden="true" /></summary>
          {quotes.slice(1).map(evidenceQuote)}
        </details>}
        <ReceiptActions row={row} onInspect={onInspect} />
      </li>)}</ul>
      : <p className={styles.empty}>{canRead ? 'No matching prompt or passage in the evidence analyzed so far.' : 'No verified prompt matched this family.'}</p>}
    {matches.length > limit && <button type="button" className={styles.showMore} onClick={() => setLimit(value => value + 4)}>
      Show {countLabel(Math.min(4, matches.length - limit), 'more turn')} <ChevronDown size={15} aria-hidden="true" />
    </button>}
    {!!matches.length && <details className={styles.checks}>
      <summary>Profile and website checks <ChevronDown size={16} aria-hidden="true" /></summary>
      <dl>
        <div><dt>Google Business Profile</dt><dd>{family.gbp}</dd></div>
        <div><dt>Website</dt><dd>{family.website}</dd></div>
        <div><dt>Proof to verify</dt><dd>{family.proof}</dd></div>
      </dl>
    </details>}
  </>;
}

function FamilyExplorer({ branchReport, branchStatus, onInspect, selectedFamily, onSelectFamily }: {
  branchReport: BranchReport; branchStatus: BranchReceiptStatus; onInspect: Inspect;
  selectedFamily: BranchId | null; onSelectFamily: (family: BranchId) => void;
}) {
  const { groups, rows, totals } = branchReport;
  const detailId = useId();
  const ordered = [...groups].sort((a, b) => b.replyPoints - a.replyPoints || b.offerTurns - a.offerTurns ||
    b.replyTurns - a.replyTurns || b.promptTurns - a.promptTurns);
  const selected = ordered.find(group => group.id === selectedFamily) ?? ordered[0];
  const canRead = branchStatus === 'ready' && totals.analyzedReplyTurns > 0;
  const unclassified = rows.flatMap(row => {
    const quotes = row.offers.filter(offer => !offer.branches.length);
    return quotes.length ? [{ row, quotes }] : [];
  });
  return <section className={styles.explorer} aria-label="Branch coverage across scan points">
    <header className={styles.sectionHead}>
      <div><h2>Branch families</h2><p>Topics in the prompts you tested and the replies Google returned.</p></div>
      <div className={styles.coverage}>
        <strong>{totals.submittedTurns} / {totals.plannedTurns}</strong> prompts verified
        <span>{canRead ? `${totals.analyzedReplyTurns} ${totals.analyzedReplyTurns === 1 ? 'reply' : 'replies'} analyzed across ${totals.analyzedPoints} of ${countLabel(totals.plannedPoints, 'point')}` :
          branchStatus === 'loading' ? 'Reading reply evidence…' : branchStatus === 'failed' ? 'Reply analysis unavailable' : 'No analyzed replies'}</span>
      </div>
    </header>
    <div className={styles.explorerGrid}>
      <div className={styles.index}>
        <table className={styles.familyTable}>
          <caption className={styles.srOnly}>Select a branch family to inspect its matching turns. Reply points count distinct points with evidence for this family.</caption>
          <thead><tr>
            <th scope="col">Family</th><th scope="col">Tested<br />prompts</th>
            <th scope="col">Turns with<br />follow-ups</th><th scope="col">Reply<br />points</th>
          </tr></thead>
          <tbody>{ordered.map(group => <tr key={group.id} data-selected={group.id === selected.id}>
            <th scope="row"><button type="button" aria-pressed={group.id === selected.id} aria-controls={detailId}
              onClick={() => onSelectFamily(group.id)}>{group.label} <ArrowRight size={14} aria-hidden="true" /></button></th>
            <td>{group.promptTurns}</td><td>{canRead ? group.offerTurns : '—'}</td>
            <td><span className={styles.pointCount}>{canRead ? group.replyPoints : '—'}</span>
              {canRead && <span className={styles.bar} aria-hidden="true"><i style={{width: (100 * group.replyPoints / totals.analyzedPoints) + '%'}} /></span>}
            </td>
          </tr>)}</tbody>
        </table>
        <p className={styles.footnote}>Reply points count locations with a matching passage. A turn can cover more than one family.</p>
        {branchStatus === 'ready' && totals.offeredQuestions > 0 && <div className={styles.classification}>
          <p>{totals.classifiedQuestions} of {countLabel(totals.offeredQuestions, 'quoted follow-up')} matched a family.</p>
          {!!unclassified.length && <details className={styles.more}>
            <summary>Review {countLabel(totals.unclassifiedQuestions, 'unclassified follow-up')} <ChevronDown size={15} aria-hidden="true" /></summary>
            {unclassified.map(({ row, quotes }) => <div className={styles.unclassified} key={row.pinId + '/' + row.turn}>
              <strong>Point {row.pointNumber} · Turn {row.turn}</strong>
              {quotes.map(quote => <blockquote key={quote.text}>{quote.text}</blockquote>)}
              <ReceiptActions row={row} onInspect={onInspect} />
            </div>)}
          </details>}
        </div>}
      </div>
      <div id={detailId} className={styles.detail} role="region" aria-label={selected.label + ' evidence'}>
        <FamilyDetail key={selected.id} family={selected} rows={rows} canRead={canRead} onInspect={onInspect} />
      </div>
    </div>
  </section>;
}

export default function ConversationBranches({ report, data, pinId, onInspect, branchStatus = 'ready', selectedFamily, onSelectFamily }: {
  report: ConversationReport; data: ObservationSet | null; pinId: string; onInspect: Inspect; branchStatus?: BranchReceiptStatus;
  selectedFamily: BranchId | null; onSelectFamily: (family: BranchId) => void;
}) {
  const branchReport = useMemo(() => buildConversationBranchReport(report, data), [report, data]);
  const rows = branchReport.rows.filter(row => row.pinId === pinId);
  const point = report.pins.find(item => item.id === pinId);
  const location = [point?.city, point?.stateCode].filter(Boolean).join(', ');
  return <div className={styles.branches}>
    <FamilyExplorer key={report.id} branchReport={branchReport} branchStatus={branchStatus} onInspect={onInspect} selectedFamily={selectedFamily} onSelectFamily={onSelectFamily} />
    <section className={styles.trace} aria-label="Conversation branch trace">
      <header className={styles.sectionHead}>
        <div><h2>Conversation at this point</h2>
          {rows.length > 0 && <p>Point {rows[0].pointNumber}{location && ' · ' + location}</p>}</div>
        {rows.length > 0 && <div className={styles.coverage}><strong>{rows.filter(row => row.submittedPrompt).length} / 4</strong> prompts verified here</div>}
      </header>
      {rows.length > 0 ? <ol className={styles.timeline} aria-label={`Turns at point ${rows[0].pointNumber}`}>
        {rows.map(row => <TurnTrace key={row.pinId + '/' + row.turn} row={row} groups={branchReport.groups} business={report.targetBusiness} onInspect={onInspect} branchStatus={branchStatus} />)}
      </ol> : <p className={styles.empty}>Choose a scan point to inspect its conversation.</p>}
    </section>
  </div>;
}
