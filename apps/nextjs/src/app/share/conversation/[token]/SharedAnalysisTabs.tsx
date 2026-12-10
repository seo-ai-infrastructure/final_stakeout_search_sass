'use client';

import { useId, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronDown } from 'lucide-react';
import type { BranchId } from '@stakeout/core/conversationBranches';
import type { ObservedCompetitor } from '@stakeout/core/conversationObservations';
import { competitorCoverage } from '@/lib/conversationCompetitorCoverage';
import { conversationRankAppearance, conversationRankTextColor } from '@/lib/conversationRankMarker';
import type { ConversationShareSnapshot, SharedConversationPoint } from '@/lib/conversationShareSnapshot';
import across from '@/app/(dashboard)/admin/ai-conversations/ConversationCompetitorsAcrossPoints.module.css';
import single from '@/app/(dashboard)/admin/ai-conversations/ConversationTurnCompetitors.module.css';
import branches from '@/app/(dashboard)/admin/ai-conversations/ConversationBranches.module.css';
import styles from './SharedAnalysisTabs.module.css';

type Props = {
  snapshot: ConversationShareSnapshot;
  point: SharedConversationPoint;
  onInspect: (pointId: string, turn: number) => void;
};
type Turn = SharedConversationPoint['turns'][number];
type Family = ConversationShareSnapshot['branchGroups'][number];
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');
const location = (p: SharedConversationPoint) => [p.city, p.stateCode].filter(Boolean).join(', ');
const sourceLabel: Record<ObservedCompetitor['source'], string> = {
  place_cards: 'Business card', ordered_list: 'Numbered reply', mention: 'Mention in reply',
};

function Rank({rank}: {rank: number | null}) {
  if (rank === null) return <span className={single.mention}>Mention only</span>;
  const fill = conversationRankAppearance(rank).fill;
  return <span className={single.position} style={{backgroundColor:fill, color:conversationRankTextColor(fill)}}>#{rank}</span>;
}

function Inspect({point, turn, onInspect, pointLabel = false}: {
  point: Pick<SharedConversationPoint, 'id' | 'number'>; turn: number; onInspect: Props['onInspect']; pointLabel?: boolean;
}) {
  return <button type="button" className={styles.inspect} onClick={() => onInspect(point.id, turn)}
    aria-label={'Inspect point '+point.number+', turn '+turn}>
    {pointLabel ? 'Point '+point.number : 'Inspect turn'} <ArrowUpRight size={14} aria-hidden="true"/>
  </button>;
}

export function SharedCompetitors({snapshot, point, onInspect}: Props) {
  const [all, setAll] = useState(false);
  const points = all ? snapshot.points : [point];
  const id = useId();
  return <section aria-label="Competitors by turn" className={across.panel}>
    <header className={styles.scopeHead}>
      <div><h2>Competitors by turn</h2><p>{all ? count(points.length,'search location') :
        ['Point '+point.number, location(point)].filter(Boolean).join(' · ')}</p></div>
      <div role="group" aria-label="Competitor scope" className={styles.scope}>
        <button type="button" aria-controls={id} aria-pressed={!all} onClick={() => setAll(false)}>Selected point</button>
        <button type="button" aria-controls={id} aria-pressed={all} onClick={() => setAll(true)}>All points</button>
      </div>
    </header>
    <div id={id} className={across.turns}>
      {[1,2,3,4].map(turn => {
        const perPoint = points.map(p => ({p, result:p.turns.find(t => t.turn===turn)}));
        const prompts = new Set(perPoint.map(({result}) => result?.prompt).filter(Boolean));
        const {rows, readable} = competitorCoverage(perPoint.map(({p,result}) => ({
          id:p.id, number:p.number, location:location(p), competitors:result?.competitors ?? undefined,
        })), snapshot.targetBusiness);
        return <section className={across.turn} key={turn} aria-label={'Turn '+turn+' competitors'}>
          <header className={across.turnHead}>
            <div className={across.caption}><span>Turn {turn}</span><small>{all
              ? readable+' of '+count(points.length,'point')+' with readable competitor evidence'
              : readable ? count(rows.length,'competitor') : 'Evidence unavailable'}</small></div>
            <h3 className={styles.prompt}>{prompts.size>1 ? 'Prompts vary by point' : [...prompts][0] || 'Prompt unavailable'}</h3>
          </header>
          {!rows.length ? <p className={across.empty}>{!readable ? 'Competitor evidence is unavailable for this turn.' :
            all ? 'No competitors identified at the readable points for this turn.' : 'No competitors identified in this reply.'}</p> :
            all ? <>
              <div className={across.columns} aria-hidden="true"><span>Competitor</span><span>Points</span><span>Rank</span><span>Mention only</span></div>
              <ul className={across.businesses}>{rows.map(row => <li key={row.key}><details className={across.business}>
                <summary><span className={across.name}>{row.name}</span>
                  <span className={across.metric} aria-label={'Named at '+row.locations.length+' of '+readable+' readable points'}>{row.locations.length}/{readable}</span>
                  <span className={across.metric}>{row.best===null ? '—' : row.best===row.worst ? '#'+row.best : '#'+row.best+'–#'+row.worst}</span>
                  <span className={across.metric} aria-label={count(row.mentionOnly,'mention-only point')}>{row.mentionOnly}</span>
                  <ChevronDown size={14} className={across.chevron} aria-hidden="true"/>
                </summary>
                <ul className={across.locations}>{row.locations.map(loc => <li key={loc.id}>
                  <div className={across.locationHead}><Inspect point={loc} turn={turn} onInspect={onInspect} pointLabel/>
                    <Rank rank={loc.evidence.rank}/><span className={across.source}>{sourceLabel[loc.evidence.source]}</span></div>
                  {loc.location && <p className={across.location}>{loc.location}</p>}
                  {loc.evidence.excerpt && <blockquote>{loc.evidence.excerpt}</blockquote>}
                </li>)}</ul>
              </details></li>)}</ul>
            </> : <ul className={single.businesses}>{rows.map(row => {
              const c = row.locations[0].evidence;
              return <li key={row.key}><details className={single.evidence}>
                <summary><span className={single.name}>{c.name}</span><Rank rank={c.rank}/>
                  <ChevronDown size={14} className={single.chevron} aria-hidden="true"/></summary>
                <div className={single.excerpt}><span>{sourceLabel[c.source]}</span>{c.excerpt && <blockquote>{c.excerpt}</blockquote>}</div>
              </details></li>;
            })}</ul>}
          {!all && readable>0 && <div className={styles.turnAction}><Inspect point={point} turn={turn} onInspect={onInspect}/></div>}
        </section>;
      })}
    </div>
  </section>;
}

function familyLabels(ids: BranchId[], families: Family[]) {
  return families.filter(f => ids.includes(f.id)).map(f => f.label).join(' · ');
}

function FamilyEvidence({family, snapshot, onInspect}: {family: Family; snapshot: ConversationShareSnapshot; onInspect: Props['onInspect']}) {
  const [limit, setLimit] = useState(2);
  const matches = snapshot.points.flatMap(p => p.turns.flatMap(t => {
    const offers = t.branch.offers.filter(s => s.branches.includes(family.id));
    const signals = t.branch.signals.filter(s => s.branches.includes(family.id) && !offers.some(o => o.text===s.text));
    const tested = t.submitted && t.prompt && t.branch.promptBranches.includes(family.id);
    const passages = [
      ...offers.map(o => ({label:'Follow-up offered by Google', text:o.text})),
      ...signals.map(s => ({label:'Reply passage', text:s.text})),
      ...(tested && t.prompt ? [{label:'Tested prompt',text:t.prompt}] : []),
    ];
    return passages.length ? [{point:p, turn:t.turn, passages, priority:offers.length ? 2 : signals.length ? 1 : 0}] : [];
  })).sort((a,b) => b.priority-a.priority);
  return <>
    <header className={branches.detailHeading}><h3>{family.label}</h3>
      <p>{count(matches.length,'matching turn')} across verified prompts and analyzed replies.</p></header>
    {!matches.length ? <p className={branches.empty}>No matching prompt or passage was captured for this family.</p> :
      <ul className={branches.matches}>{matches.slice(0,limit).map(({point,turn,passages}) => {
        const quote = (passage: typeof passages[number]) => <div key={passage.label+passage.text}
          className={passage.label==='Tested prompt' ? branches.promptQuote : branches.quote}>
          <small>{passage.label}</small><blockquote>{passage.text}</blockquote></div>;
        return <li key={point.id+'-'+turn}><h4>Point {point.number} · Turn {turn}</h4>
          {quote(passages[0])}
          {passages.length>1 && <details className={branches.more}><summary>{count(passages.length-1,'additional passage')}
            <ChevronDown size={14} aria-hidden="true"/></summary>{passages.slice(1).map(quote)}</details>}
          <Inspect point={point} turn={turn} onInspect={onInspect}/>
        </li>;
      })}</ul>}
    {matches.length>limit && <button className={branches.showMore} type="button" onClick={() => setLimit(limit+4)}>
      Show {count(Math.min(4,matches.length-limit),'more turn')} <ChevronDown size={14} aria-hidden="true"/></button>}
    {matches.length>0 && <details className={branches.checks}>
      <summary>Profile and website checks <ChevronDown size={15} aria-hidden="true"/></summary>
      <dl><div><dt>Google Business Profile</dt><dd>{family.gbp}</dd></div>
        <div><dt>Website</dt><dd>{family.website}</dd></div>
        <div><dt>Proof to verify</dt><dd>{family.proof}</dd></div></dl>
    </details>}
  </>;
}

function TurnTrace({families, turn, point, business, onInspect}: {
  families: Family[]; turn: Turn; point: SharedConversationPoint; business: string; onInspect: Props['onInspect'];
}) {
  const {branch} = turn;
  const signals = branch.signals.filter(s => !branch.offers.some(o => o.text===s.text));
  const passage = turn.excerpt && ![...branch.offers,...signals].some(s => s.text===turn.excerpt) ? turn.excerpt : null;
  const tested = turn.submitted && familyLabels(branch.promptBranches,families);
  return <li className={branches.turn}><details className={branches.turnDetails}>
    <summary><span className={branches.turnNumber} aria-hidden="true">T{turn.turn}</span><span className={branches.turnTitle}>
      <small>Turn {turn.turn} · {turn.submitted ? 'Submitted prompt' : 'Planned prompt'}</small>
      <strong>{turn.prompt || 'Prompt unavailable'}</strong></span>
      {tested && <span className={branches.turnFamily}>{tested}</span>}<ChevronDown size={16} aria-hidden="true"/></summary>
    <div className={branches.turnBody}>
      <div className={branches.comparison}>
        <div><h4>Follow-ups Google offered</h4>
          {branch.offers.length ? <ul>{branch.offers.map(o => <li key={o.text}>
            <blockquote>{o.text}</blockquote><small>{familyLabels(o.branches,families)||'Unclassified'}</small>
          </li>)}</ul> : <p>{branch.analyzed ? 'No qualifying follow-up identified in this reply.' : 'Follow-up evidence is unavailable for this turn.'}</p>}
        </div>
        <div><h4>Next prompt tested</h4>
          {branch.nextPrompt ? <><blockquote>{branch.nextPrompt}</blockquote><small>{familyLabels(branch.nextBranches,families)||'Unclassified'}</small>
            {branch.comparison==='overlap' && <p>Shared family · {familyLabels(branch.overlap,families)}</p>}
            {branch.comparison==='different' && <p>The next prompt tested a different family.</p>}
            {branch.comparison==='unknown' && branch.offers.length>0 && <p>Family overlap is unknown.</p>}</>
            : <p>{turn.turn===4 ? 'The scan ends at this turn.' : 'No verified next submission.'}</p>}
        </div>
      </div>
      <div className={branches.names}><span>{business} · <strong>{turn.rank===null ? 'Mention unknown' :
        turn.rank==='absent' ? 'Not mentioned in the reviewed turn' : 'Named in the reply'}</strong></span></div>
      {(passage || signals.length>0) && <details className={branches.more}><summary>Observed reply passages <ChevronDown size={14} aria-hidden="true"/></summary>
        {passage && <blockquote>{passage}</blockquote>}
        {signals.map(s => <div key={s.text}><small>{familyLabels(s.branches,families)||'Unclassified'}</small><blockquote>{s.text}</blockquote></div>)}
      </details>}
      <Inspect point={point} turn={turn.turn} onInspect={onInspect}/>
    </div>
  </details></li>;
}

export function SharedBranches({snapshot, point, onInspect}: Props) {
  const families = [...snapshot.branchGroups].sort((a,b) => b.replyPoints-a.replyPoints || b.offerTurns-a.offerTurns ||
    b.replyTurns-a.replyTurns || b.promptTurns-a.promptTurns);
  const [familyId,setFamilyId] = useState<BranchId|null>(null);
  const detailId = useId();
  const selected = families.find(g => g.id===familyId) ?? families[0];
  const totals = snapshot.branchTotals;
  const analyzed = totals.analyzedReplyTurns>0;
  const unclassified = snapshot.points.flatMap(p => p.turns.flatMap(t => {
    const offers = t.branch.offers.filter(o => !o.branches.length);
    return offers.length ? [{point:p, turn:t.turn, offers}] : [];
  }));
  return <div className={branches.branches}>
    <section className={branches.explorer} aria-label="Branch coverage across scan points">
      <header className={branches.sectionHead}><div><h2>Branch families</h2><p>Topics in tested prompts and the replies Google returned.</p></div>
        <div className={branches.coverage}><strong>{totals.submittedTurns} / {totals.plannedTurns}</strong> prompts verified
          <span>{count(totals.analyzedReplyTurns,'reply turn')} analyzed across {totals.analyzedPoints} of {count(totals.plannedPoints,'point')}</span></div>
      </header>
      <div className={branches.explorerGrid}><div className={branches.index}>
        <table className={branches.familyTable}><caption className={branches.srOnly}>Select a branch family to inspect its matching turns.</caption>
          <thead><tr><th scope="col">Family</th><th scope="col">Tested prompts</th><th scope="col">Turns with follow-ups</th><th scope="col">Reply points</th></tr></thead>
          <tbody>{families.map(f => <tr key={f.id} data-selected={f.id===selected?.id}>
            <th scope="row"><button type="button" aria-controls={detailId} aria-pressed={f.id===selected?.id} onClick={() => setFamilyId(f.id)}>
              {f.label}<ArrowRight size={14} aria-hidden="true"/></button></th>
            <td>{f.promptTurns}</td><td>{analyzed ? f.offerTurns : '—'}</td><td><span className={branches.pointCount}>{analyzed ? f.replyPoints : '—'}</span>
              {analyzed && totals.analyzedPoints>0 && <span className={branches.bar} aria-hidden="true"><i style={{width:(100*f.replyPoints/totals.analyzedPoints)+'%'}}/></span>}</td>
          </tr>)}</tbody>
        </table>
        <p className={branches.footnote}>Reply points count distinct locations with a matching passage. A turn can cover more than one family.</p>
        {totals.offeredQuestions>0 && <div className={branches.classification}>
          <p>{totals.classifiedQuestions} of {count(totals.offeredQuestions,'offered follow-up')} matched a family.</p>
          {unclassified.length>0 && <details className={branches.more}>
            <summary>{count(totals.unclassifiedQuestions,'unclassified follow-up')} <ChevronDown size={14} aria-hidden="true"/></summary>
            {unclassified.map(row => <div key={row.point.id+'-'+row.turn} className={branches.unclassified}>
              <strong>Point {row.point.number} · Turn {row.turn}</strong>
              {row.offers.map(o => <blockquote key={o.text}>{o.text}</blockquote>)}
              <Inspect point={row.point} turn={row.turn} onInspect={onInspect}/>
            </div>)}
          </details>}
        </div>}
      </div><div id={detailId} className={branches.detail} role="region" aria-label={selected ? selected.label+' evidence' : 'Family evidence'}>
        {selected ? <FamilyEvidence key={selected.id} family={selected} snapshot={snapshot} onInspect={onInspect}/> : <p>No branch families available.</p>}
      </div></div>
    </section>
    <section className={branches.trace} aria-label="Conversation branch trace">
      <header className={branches.sectionHead}><div><h2>Conversation at this point</h2>
        <p>{['Point '+point.number,location(point)].filter(Boolean).join(' · ')}</p></div>
        <div className={branches.coverage}><strong>{point.turns.filter(t=>t.submitted).length} / 4</strong> prompts verified here</div></header>
      <ol className={branches.timeline} aria-label={'Turns at point '+point.number}>{point.turns.map(t =>
        <TurnTrace key={point.id+'-'+t.turn} families={families} turn={t} point={point} business={snapshot.targetBusiness} onInspect={onInspect}/>)}</ol>
    </section>
  </div>;
}
