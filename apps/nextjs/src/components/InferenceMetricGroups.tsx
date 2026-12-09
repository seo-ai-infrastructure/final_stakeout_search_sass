'use client';

import React from 'react';

export interface InferenceMetricItem {
  key: string;
  label: string;
  badge?: string;
  value: string | number | null;
  observedText: string;
  scanCount: number;
  accent?: 'default' | 'green' | 'purple' | 'red';
}

export interface InferenceMetricSet {
  localTop3Visibility: InferenceMetricItem;
  rankWhenFound: InferenceMetricItem;
  oneBoxOccurrence: InferenceMetricItem;
  aioTrigger: InferenceMetricItem;
  overallAiVisibility: InferenceMetricItem;
  businessVisibleReadableAio: InferenceMetricItem;
  featuredOrNamedParsedAio: InferenceMetricItem;
  namedParsedAio: InferenceMetricItem;
  listingCitedParsedAio: InferenceMetricItem;
  verifiedWebsiteCitedParsedAio: InferenceMetricItem;
  verifiedCitationParsedAio: InferenceMetricItem;
  featuredParsedAio: InferenceMetricItem;
  cardPositionWhenFeatured: InferenceMetricItem;
}

export interface InferenceMetricGroupsProps {
  // Unsupported or permission-withheld metrics stay absent, not zero-valued cards.
  metrics: Partial<InferenceMetricSet>;
  scopeLabel?: string;
  onInspectReceipt?: () => void;
  receiptHashShort?: string | null;
}

const ACCENT_CLASSES: Record<NonNullable<InferenceMetricItem['accent']>, string> = {
  default: 'text-zinc-100',
  green: 'text-emerald-400',
  purple: 'text-purple-400',
  red: 'text-rose-400',
};

function MetricCard({ item, className = '' }: { item: InferenceMetricItem; className?: string }) {
  const missingValue = item.value === null || item.value === '' || item.value === '—';
  const isInactive = item.scanCount === 0 || missingValue;
  const displayValue = item.scanCount === 0 || missingValue ? '—' : String(item.value);
  const valueTone = isInactive ? 'text-zinc-500' : ACCENT_CLASSES[item.accent ?? 'default'];

  return (
    <div
      data-metric={item.key}
      className={`flex min-w-0 flex-col justify-between rounded-lg border px-4 py-3.5 transition-colors ${className} ${
        isInactive
          ? 'border-zinc-800/60 bg-zinc-950/50'
          : 'border-zinc-800 bg-zinc-900/70 hover:border-zinc-700'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-400">{item.label}</span>
        {item.badge && (
          <span className="shrink-0 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
            {item.badge}
          </span>
        )}
      </div>
      <div className={`mt-2 font-mono text-2xl font-semibold tracking-tight ${valueTone}`}>
        {displayValue}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>{item.observedText}</span>
        <span className="whitespace-nowrap font-mono">
          {item.scanCount} {item.scanCount === 1 ? 'scan' : 'scans'}
        </span>
      </div>
    </div>
  );
}

function MetricGroup({ title, items, local = false }: {
  title: string;
  items: InferenceMetricItem[];
  local?: boolean;
}) {
  if (!items.length) return null;
  // Static classes let Tailwind generate every layout, including permission-filtered sets.
  const layout = items.length === 1 ? 'grid-cols-1'
    : items.length === 2 ? 'grid-cols-1 sm:grid-cols-2'
    : items.length === 3 ? local ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 lg:grid-cols-3'
    : items.length === 4 ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
    : items.length === 6 ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-6';

  return (
    <section className="space-y-2.5" aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          {title}
        </h4>
        <span className="shrink-0 text-[11px] text-zinc-500">
          {items.length} {items.length === 1 ? 'signal' : 'signals'}
        </span>
      </div>
      <div className={`grid gap-3 ${layout}`}>
        {items.map((item, index) => (
          <MetricCard
            key={item.key}
            item={item}
            className={items.length === 5
              ? index >= 3
                ? `lg:col-span-3 ${index === 4 ? 'sm:col-span-2' : ''}`
                : 'lg:col-span-2'
              : ''}
          />
        ))}
      </div>
    </section>
  );
}

const available = (item: InferenceMetricItem | undefined): item is InferenceMetricItem => item !== undefined;
const unmeasured = (item: InferenceMetricItem) => item.scanCount === 0 || item.value === null || item.value === '' || item.value === '—';

function AiMetricGroup({title,items}:{title:string;items:InferenceMetricItem[]}){
 const measured=items.filter(item=>!unmeasured(item)),unavailable=items.filter(unmeasured);
 if(!items.length)return null;
 return <div className="space-y-2">
   {measured.length>0&&<MetricGroup title={title} items={measured}/>}
   {unavailable.length>0&&<details className="tf-unmeasured-signals">
    <summary><span>{measured.length? 'Additional unmeasured signals':title}</span><span>{unavailable.length} {unavailable.length===1?'signal':'signals'} · not measured</span></summary>
    <p className="tf-muted">No usable observations for these signals yet. A recorded zero remains visible in the measured cards above.</p>
    <MetricGroup title={measured.length?'Unmeasured signals':title} items={unavailable}/>
   </details>}
 </div>;
}

export function InferenceMetricGroups({
  metrics,
  scopeLabel,
  onInspectReceipt,
  receiptHashShort,
}: InferenceMetricGroupsProps) {
  const localPackRow = [
    metrics.localTop3Visibility,
    metrics.rankWhenFound,
    metrics.oneBoxOccurrence,
  ].filter(available);
  const aiPresenceRow = [
    metrics.aioTrigger,
    metrics.overallAiVisibility,
    metrics.businessVisibleReadableAio,
    metrics.featuredOrNamedParsedAio,
  ].filter(available);
  const aiCitationRows = [
    metrics.namedParsedAio,
    metrics.listingCitedParsedAio,
    metrics.verifiedWebsiteCitedParsedAio,
    metrics.verifiedCitationParsedAio,
    metrics.featuredParsedAio,
    metrics.cardPositionWhenFeatured,
  ].filter(available);
  const signalCount = localPackRow.length + aiPresenceRow.length + aiCitationRows.length;

  return (
    <div className="my-4 space-y-5">
      {(scopeLabel || onInspectReceipt) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-zinc-400">
            {scopeLabel && (
              <span className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-200">
                {scopeLabel}
              </span>
            )}
            <span>{signalCount} surface {signalCount === 1 ? 'signal' : 'signals'}</span>
          </div>
          {(receiptHashShort || onInspectReceipt) && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              {receiptHashShort && (
                <span title="Evidence bundle fingerprint" className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-zinc-400">
                  sha256:{receiptHashShort}
                </span>
              )}
              {onInspectReceipt && (
                <button
                  type="button"
                  onClick={onInspectReceipt}
                  className="rounded text-sky-400 hover:text-sky-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400"
                >
                  View receipt →
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <MetricGroup title="Local Pack & SERP Position" items={localPackRow} local />
      <AiMetricGroup title="AI Overview Presence & Visibility" items={aiPresenceRow} />
      <AiMetricGroup title="AI Citations & Card Placement" items={aiCitationRows} />
    </div>
  );
}
