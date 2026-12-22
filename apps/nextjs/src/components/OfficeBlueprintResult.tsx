'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Braces, Check, ChevronDown, Copy, FileText } from 'lucide-react';
import s from './OfficeBlueprintResult.module.css';

type Fields = Record<string, unknown>;
type Props = { section: number; result: Fields };
const record = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
const rows = (v: unknown): v is Fields[] => Array.isArray(v) && v.length > 0 && v.every(record);
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const number = (v: unknown, min = 0, max = 100) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const labels = new Map(Object.entries({
  gbp: 'Business Profile', top_opportunities: 'Top opportunities', competitor_blind_spots: 'Competitor blind spots',
  page_changes: 'Website changes', gbp_changes: 'Business Profile changes', facts_to_verify: 'Facts to verify',
  ai_recommendations: 'AI visibility', identity: 'Identity and consistency', relevance: 'Service and query relevance',
  corroboration: 'Factual evidence', architecture: 'Website architecture', technical: 'Technical accessibility',
  authority: 'Independent authority', multimedia: 'Media quality', measurement_kpi: 'How to measure', attainable: 'Attainable points',
}));
function label(key: string): string {
  return labels.get(key) ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
    .replace(/\b(gbp|gsc|ga4|ai|seo|url|urls|cta|kpi|json|html|id|faq|h[1-6])\b/gi, word => word.toUpperCase())
    .replace(/^./, c => c.toUpperCase());
}
const omit = (fields: Fields, keys: string[]) => Object.fromEntries(Object.entries(fields).filter(([k]) => !keys.includes(k)));

function CopyButton({ value, title }: { value: string; title: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  return <>
    <button type="button" className={s.button} aria-live="polite" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setState('copied'); }
      catch { setState('error'); }
    }}>
      {state === 'copied' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> {title}</>}
    </button>
    {state === 'error' && <label role="alert" className={s.copyError}>Select and copy manually
      <textarea readOnly autoFocus onFocus={event => event.target.select()} value={value} />
    </label>}
  </>;
}

// Treat model output as untrusted text, including URLs, HTML snippets and schema.
function Value({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value == null || (typeof value === 'string' && !value.trim())) return <span className={s.note}>Unknown</span>;
  if (typeof value === 'boolean') return <span>{value ? 'Yes' : 'No'}</span>;
  if (typeof value !== 'object') return <span className={s.text}>{String(value)}</span>;
  if (depth >= 5) return <pre className={s.code}>{JSON.stringify(value, null, 2)}</pre>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className={s.note}>None supplied</span>;
    if (value.every(item => item == null || typeof item !== 'object')) {
      return <ul className={s.list}>{value.map((item, i) => <li key={i}><Value value={item} depth={depth + 1} /></li>)}</ul>;
    }
    return <div className={s.stack}>{value.map((item, i) => {
      const title = record(item) && ['title','name','question','action','service','heading','query','url','description','signal','id']
        .map(k => text(item[k])).find(Boolean);
      return <details className={s.item} key={i} open={depth <= 1 && i === 0}>
        <summary><small>{String(i + 1).padStart(2, '0')}</small><span className={s.truncate}>{title || 'Item ' + (i + 1)}</span><ChevronDown size={16} /></summary>
        <div className={s.body}><Value value={item} depth={depth + 1} /></div>
      </details>;
    })}</div>;
  }
  const entries = Object.entries(value);
  if (!entries.length) return <span className={s.note}>None supplied</span>;
  return <dl className={s.fields}>{entries.map(([key, child]) => {
    const nested = (record(child) && Object.keys(child).length > 2) || (Array.isArray(child) && child.some(record));
    if (nested && depth > 0) return <div key={key}>
      <dt className={s.sr}>{label(key)}</dt>
      <dd><details className={s.item}>
        <summary><span>{label(key)}{Array.isArray(child) && ' · ' + child.length}</span><ChevronDown size={16} /></summary>
        <div className={s.body}><Value value={child} depth={depth + 1} /></div>
      </details></dd>
    </div>;
    return <div key={key}><dt>{label(key)}</dt><dd><Value value={child} depth={depth + 1} /></dd></div>;
  })}</dl>;
}

function Readiness({ index }: { index: Fields }) {
  if (!rows(index.components)) return <Value value={index} />;
  const coverage = number(index.evidence_coverage_pct);
  const score = coverage === 0 ? null : number(index.score);
  return <div className={s.stack}>
    <div className={s.scoreboard}>
      <div><small>Readiness</small><strong>{score === null ? 'Unknown' : formatted.format(score)}{score !== null && <span> / 100</span>}</strong></div>
      <div><small>Evidence coverage</small><strong>{coverage === null ? 'Unknown' : formatted.format(coverage) + '%'}</strong></div>
    </div>
    <p className={s.note}>Stakeout’s planning benchmark uses only assessed categories. Missing evidence reduces coverage. Google does not publish these weights.</p>
    {index.components.map((component, i) => {
      const max = number(component.weight, 1);
      const points = max ? number(component.score, 0, max) : null;
      const known = max !== null && points !== null;
      return <details className={s.item} key={i}>
        <summary>
          <span className={s.trackTitle}>{label(text(component.key)) || 'Category ' + (i + 1)}
            <span className={s.track} data-unknown={!known} aria-hidden="true">
              {known && <span style={{ width: (100 * points / max) + '%' }} />}
            </span>
          </span>
          <small>{known ? formatted.format(points) + ' / ' + max : 'Unassessed'}</small><ChevronDown size={16} />
        </summary>
        <div className={s.body}><Value value={omit(component, ['key','score','weight'])} /></div>
      </details>;
    })}
  </div>;
}

function WorkOrders({ orders }: { orders: Fields[] }) {
  return <div className={s.stack}>{orders.map((item, i) => {
    const copy = text(item.exact_recommended_copy);
    const priority = text(item.priority);
    const hours = number(item.estimated_effort_hours, 0, Number.MAX_SAFE_INTEGER);
    return <details className={s.item} key={i} open={i === 0}>
      <summary><span>
        <span className={s.meta}><small>{text(item.task_id) || 'Task ' + (i + 1)}</small>
          {priority && <small data-priority={priority}>{priority}</small>}
          {text(item.assigned_role) && <span>{label(text(item.assigned_role))}</span>}
          {hours !== null && <span>{formatted.format(hours)} h</span>}
        </span>
        {text(item.required_change) || text(item.target_field) || 'Review work order'}
      </span><ChevronDown size={16} /></summary>
      <div className={s.body}>
        {copy && <div className={s.draft}>
          <div className={s.tools}><small>Proposed copy</small><CopyButton value={copy} title="Copy text" /></div>
          <p className={s.text}>{copy}</p>
        </div>}
        <Value value={Object.fromEntries(Object.entries(omit(item, ['task_id','priority','assigned_role','estimated_effort_hours','required_change',
          ...(copy ? ['exact_recommended_copy'] : [])])).filter(([, v]) => !Array.isArray(v) || v.length))} />
        <CopyButton value={JSON.stringify(item, null, 2)} title="Copy work order" />
      </div>
    </details>;
  })}</div>;
}

function Roadmap({ weeks }: { weeks: Fields[] }) {
  return <div className={s.stack}>{weeks.map((week, i) => {
    const phase = number(week.phase, 1, 4);
    const from = number(week.day_start, 1, 90), to = number(week.day_end, 1, 90);
    const lead = Array.isArray(week.deliverables) ? text(week.deliverables[0]) : text(week.deliverables);
    return <div key={i}>
      {phase && week.phase !== weeks[i - 1]?.phase && <small className={s.phase}>Phase {phase}</small>}
      <details className={s.item} open={i === 0}>
        <summary><span>
          <span className={s.meta}><small>Week {number(week.week, 1, 13) ?? i + 1}</small>
            {from && to && <span>Days {from}–{to}</span>}
            {text(week.assigned_role) && <span>{label(text(week.assigned_role))}</span>}
          </span>
          {lead || 'Review milestones'}
        </span><ChevronDown size={16} /></summary>
        <div className={s.body}><Value value={omit(week, ['phase','week','day_start','day_end','assigned_role'])} /></div>
      </details>
    </div>;
  })}</div>;
}

function Report({ section, result }: Props) {
  const data = Object.entries(result);
  return <div className={s.stack}>{data.length ? data.map(([key, value]) => {
    if (section === 25 && key === 'readiness_index' && record(value)) return <Readiness key={key} index={value} />;
    if (section === 29 && key === 'implementation_work_orders' && rows(value)) return <WorkOrders key={key} orders={value} />;
    if (section === 30 && key === 'ninety_day_roadmap' && rows(value)) return <Roadmap key={key} weeks={value} />;
    if (section === 34 && key === 'executive_summary' && record(value) && text(value.first_action)) return <div className={s.stack} key={key}>
      <div className={s.first}><small><ArrowRight size={14} /> Start here</small><p>{text(value.first_action)}</p></div>
      <Value value={omit(value, ['first_action'])} />
    </div>;
    return <div key={key}>{data.length > 1 && <small className={s.phase}>{label(key)}</small>}<Value value={value} /></div>;
  }) : <span className={s.note}>No results supplied.</span>}</div>;
}

export default function OfficeBlueprintResult({ section, result }: Props) {
  const [raw, setRaw] = useState(false);
  const json = JSON.stringify(result, null, 2);
  return <div className={s.result} key={section}>
    <div className={s.tools}>
      <button type="button" className={s.button} onClick={() => setRaw(v => !v)}>
        {raw ? <><FileText size={14} /> Read report</> : <><Braces size={14} /> View JSON</>}
      </button>
      <CopyButton value={json} title="Copy JSON" />
    </div>
    {raw ? <pre tabIndex={0} className={s.code}>{json}</pre> : <Report section={section} result={result} />}
  </div>;
}
