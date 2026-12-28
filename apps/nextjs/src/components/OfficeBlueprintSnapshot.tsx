import type { ReactNode } from 'react';
import { ChevronDown, Database } from 'lucide-react';
import type { BlueprintInput } from '../lib/officeBlueprint';
import s from './OfficeBlueprintSnapshot.module.css';

type Row = Record<string, unknown>;
type Column = { key: string; label: string };
const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const stamp = (value: string) => value.replace(/T(\d\d:\d\d:\d\d)(?:\.\d+)?Z$/, ' $1 UTC');
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');
const names = new Map(Object.entries({
  gbpUrl: 'Business Profile URL', landing: 'Landing page', secondary: 'Secondary keywords', areas: 'Service areas',
  surfaces: 'Search surfaces', inspect: 'Page inspection requested', gscSiteUrl: 'Search Console property',
  gaPropertyId: 'Analytics property', pageUrl: 'Page filter', confirmSources: 'Source match confirmed',
  targetLinks: 'Links to the business site', schemaTypes: 'Structured data types', uri: 'URL', rel: 'Link relation',
}));
const label = (key: string) => names.get(key) ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')
  .toLowerCase().replace(/\b(id|url|gbp)\b/g, v => v.toUpperCase()).replace(/^./, c => c.toUpperCase());

function Group({ title, detail, status, children }: { title: string; detail?: string; status?: string; children: ReactNode }) {
  return <details className={s.group}>
    <summary>
      <span>{title}{detail && <small>{detail}</small>}</span>
      {status && <span className={s.status} data-status={status}>{label(status)}</span>}
      <ChevronDown aria-hidden size={15} />
    </summary>
    <div className={s.content}>{children}</div>
  </details>;
}

function Table({ title, rows, columns }: { title: string; rows: Row[]; columns: Column[] }) {
  if (!rows.length) return <p>No rows returned.</p>;
  return <div className={s.scroll} role="region" aria-label={title} tabIndex={0}>
    <table aria-label={title}>
      <thead><tr>{columns.map(c => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{columns.map(c =>
        <td key={c.key} data-number={typeof row[c.key] === 'number'}>
          <Value value={row[c.key]} title={c.label} />
        </td>)}</tr>)}</tbody>
    </table>
  </div>;
}

// Keep website excerpts, profile values and URLs inert, including in nested table cells.
function Value({ value, title }: { value: unknown; title: string }) {
  if (value == null) return <span className={s.muted}>Unknown</span>;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return format.format(value);
  if (Array.isArray(value)) {
    if (!value.length) return <span className={s.muted}>None returned</span>;
    if (value.every(isRow)) {
      const columns = [...new Set(value.flatMap(row => Object.keys(row)))].map(key => ({ key, label: label(key) }));
      return <Table title={title} columns={columns} rows={value} />;
    }
    return <ul>{value.map((item, i) => <li key={i}><Value value={item} title={title} /></li>)}</ul>;
  }
  if (isRow(value)) return <Fields data={value} />;
  return value === '' ? <span className={s.muted}>Blank</span> : <span className={s.text}>{String(value)}</span>;
}

function Fields({ data }: { data: Row }) {
  return <dl className={s.fields}>{Object.entries(data).map(([key, value]) => {
    const title = label(key);
    return <div key={key}><dt>{title}</dt><dd><Value value={value} title={title} /></dd></div>;
  })}</dl>;
}

export default function OfficeBlueprintSnapshot({ input }: { input: BlueprintInput }) {
  const { evidence, pages, selection, ...brief } = input;
  const { capturedAt, period, sources, limitations, metrics, tables, listing, scan, ...subject } = evidence;
  const included = sources.filter(src => ['available', 'partial'].includes(src.status)).length;
  const byId = new Map(sources.map(src => [src.id, src.label]));
  const provenance = (ids: string[]) => ids.map(id => byId.get(id) ?? id).join(' · ');
  const metricRows = metrics.map(({ label, value, previous, unit, sourceIds, note }) => ({
    label, current: unit === 'percent' && value !== null ? format.format(value) + '%' : value,
    previous: unit === 'percent' && previous !== null ? format.format(previous) + '%' : previous,
    source: provenance(sourceIds), note,
  }));
  return <details className={s.snapshot}>
    <summary>
      <Database size={17} aria-hidden />
      <span className={s.heading}>
        <span>Evidence snapshot</span>
        <small>{count(included, 'source')} · {count(metrics.length, 'metric')} · {count(tables.length, 'table')}</small>
        <small>{period.from} – {period.to}</small>
      </span>
      <ChevronDown size={17} aria-hidden />
    </summary>
    <div className={s.body}>
      <p>Saved {stamp(capturedAt)}. This snapshot stays fixed for this blueprint.</p>
      <Group title="Business brief" detail={input.business}>
        <Fields data={brief} />
      </Group>
      {!!limitations.length && <Group title="Data limitations" detail={count(limitations.length, 'note')}>
        <Value value={limitations} title="Data limitations" />
      </Group>}
      <Group title="Data sources" detail={included + ' available or partial'}>
        {sources.map(src => <Group key={src.id} title={src.label} detail={src.scope} status={src.status}>
          <p>{src.note}</p>
          <small>Captured {stamp(src.capturedAt)} · {src.id}</small>
        </Group>)}
        <Group title="Source selection"><Fields data={selection} /></Group>
        <Group title="Business identified by sources"><Fields data={subject} /></Group>
      </Group>
      {listing && <Group title="Google Business Profile"><Fields data={listing} /></Group>}
      {scan && <Group title="Saved scans"><Fields data={scan} /></Group>}
      {!!metrics.length && <Group title="Metrics" detail={count(metrics.length, 'metric')}>
        <p>Selected period {period.from} – {period.to} · Previous period {period.previousFrom} – {period.previousTo}</p>
        <Table title="Captured metrics" rows={metricRows} columns={[
          { key: 'label', label: 'Metric' }, { key: 'current', label: 'Value' }, { key: 'previous', label: 'Previous' },
          { key: 'source', label: 'Source' }, { key: 'note', label: 'Notes' },
        ]} />
      </Group>}
      {!!tables.length && <Group title="Data tables" detail={count(tables.length, 'table')}>
        {tables.map(t => <Group key={t.id} title={t.title} detail={[provenance(t.sourceIds), count(t.rows.length, 'row')].filter(Boolean).join(' · ')}>
          {t.note && <p>{t.note}</p>}
          <Table title={t.title} columns={t.columns} rows={t.rows} />
        </Group>)}
      </Group>}
      {(input.inspect || !!pages.length) && <Group title="Website inspection" detail={pages.filter(p => p.status === 'read').length + ' of ' + count(pages.length, 'page') + ' read'}>
        {!pages.length && <p>No page observations saved.</p>}
        {pages.map(({ url, title, status, capturedAt, note, relationship, ...data }, i) =>
          <Group key={i} title={title || url} detail={title ? url : undefined} status={status}>
            <small>{label(relationship)} · Captured {stamp(capturedAt)}</small>
            <p>{note}</p>
            {!!Object.keys(data).length && <Fields data={data} />}
          </Group>)}
      </Group>}
    </div>
  </details>;
}
