'use client';

import { useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  CreditCard,
  FileText,
  Loader2,
  LockKeyhole,
  MapPin,
  Radar,
  Search,
  Sparkles,
  Target,
  TriangleAlert,
} from 'lucide-react';
import { OFFICE_PLAN, officeYearCents, officeYearlyMonthlyCents, type OfficeBillingInterval } from '@stakeout/core/officePlan';
import type { OfficeDeskId, OfficePresentation } from './types';
import { OFFICE_ROSTER } from './officeRoster';
import { officeDeskLabelStatus } from './officeProjectedLabels';
import styles from './OfficeExperience.module.css';

const ROLE_ICONS = {
  visibility: Search,
  gbp: MapPin,
  reporting: FileText,
  'data-science': BarChart3,
  conversion: Target,
  'ai-visibility': Sparkles,
  'maps-onebox': Radar,
};

const ROLES = OFFICE_ROSTER.map((role) => ({
  ...role,
  icon: ROLE_ICONS[role.id],
  copy: role.description,
}));

export type OfficeExperienceBilling = {
  active: boolean;
  status: string;
  interval: OfficeBillingInterval;
  periodEnd: string | null;
  cancelAtEnd: boolean;
  includedByPlan: boolean;
  hasSubscription: boolean;
  monthlyCents: number;
  yearlyCents: number;
  ready: boolean;
};

type OfficeExperienceProps = {
  presentation: OfficePresentation;
  deskPresentations: Record<OfficeDeskId, OfficePresentation>;
  clients: { key: string; name: string }[];
  selectedClient: string;
  canAssign: boolean;
  onClientChange: (value: string) => void;
  onAssign: (role?: OfficeDeskId) => void;
  onOpenWork: (orderId?: string, role?: OfficeDeskId) => void;
  onOpenNeedsYou: () => void;
  onRoleOpen: (role: OfficeDeskId) => void;
  assignmentRole: OfficeDeskId;
  assignmentPanel: ReactNode;
  billing?: OfficeExperienceBilling | null;
  checkoutBusy?: boolean;
  checkoutError?: string;
  onCheckout?: (interval: OfficeBillingInterval) => void;
  onManageBilling?: () => void;
};

const usd = (cents: number) =>
  '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });

function toneOfState(state: OfficePresentation['analystState']): 'good' | 'active' | 'warning' | 'bad' | 'neutral' {
  if (state === 'working' || state === 'queued') return 'active';
  if (state === 'needs_attention') return 'warning';
  if (state === 'offline') return 'bad';
  if (state === 'idle') return 'good';
  return 'neutral';
}

export default function OfficeExperience({
  presentation,
  deskPresentations,
  clients,
  selectedClient,
  canAssign,
  onClientChange,
  onOpenWork,
  onOpenNeedsYou,
  onRoleOpen,
  assignmentRole,
  assignmentPanel,
  billing,
  checkoutBusy = false,
  checkoutError = '',
  onCheckout,
  onManageBilling,
}: OfficeExperienceProps) {
  const [interval, setInterval] = useState<OfficeBillingInterval>('month');
  const activeClientName = clients.find((c) => c.key === selectedClient)?.name ?? 'All connected clients';
  const activeDesk = ROLES.find((r) => r.id === assignmentRole) ?? ROLES[0];
  const activeDeskPres = deskPresentations[assignmentRole];

  const monthlyCents = billing?.monthlyCents ?? OFFICE_PLAN.monthlyCents;
  const yearlyCents = billing?.yearlyCents ?? officeYearCents();
  const yearlyMonthly = Math.round(yearlyCents / 12) || officeYearlyMonthlyCents();

  return (
    <section className={styles.experience} aria-label="Stakeout Office Intelligence Desk">
      <div className={styles.masthead}>
        <div className={styles.mastheadCopy}>
          <p className={styles.eyebrow}>STAKEOUT OFFICE // SEVEN SPECIALIST DESKS</p>
          <h1 className={styles.headline}>
            Intelligence Desk
            <em>{activeClientName}</em>
          </h1>
          <p className={styles.standfirst}>
            Verified briefs, Google Business audits, AI citation tracking, and client-ready scorecards compiled directly from your saved Stakeout evidence — zero extra phone sessions.
          </p>
        </div>

        <aside className={styles.editionBox} aria-label="Workspace scope and status">
          <div className={styles.editionRow}>
            <span className={styles.editionLabel}>CLIENT SCOPE</span>
            <select
              className={styles.clientSelect}
              value={selectedClient}
              onChange={(e) => onClientChange(e.target.value)}
              aria-label="Filter Stakeout Office by client"
            >
              <option value="">All clients ({clients.length})</option>
              {clients.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.editionMeta}>
            <div>
              <span>Worker status</span>
              <strong data-tone={toneOfState(presentation.analystState)}>{presentation.workerLabel}</strong>
            </div>
            <div>
              <span>Access tier</span>
              <strong>
                {billing?.includedByPlan
                  ? 'Agency Max'
                  : billing?.hasSubscription
                    ? `Office (${billing.interval === 'year' ? 'Yearly' : 'Monthly'})`
                    : canAssign
                      ? 'Active'
                      : 'Preview'}
              </strong>
            </div>
          </div>
          {billing?.hasSubscription && onManageBilling && (
            <button
              type="button"
              className={styles.editionLink}
              onClick={onManageBilling}
              disabled={checkoutBusy}
            >
              <CreditCard size={14} /> Manage Office billing
            </button>
          )}
        </aside>
      </div>

      <div className={styles.kpiStrip} role="region" aria-label="Workspace summary metrics">
        <div className={styles.kpiTile}>
          <p className={styles.kpiValue}>
            {presentation.countsAvailable ? presentation.readyCount.toLocaleString('en-US') : '—'}
          </p>
          <p className={styles.kpiLabel}>Briefs ready to inspect</p>
        </div>
        <div className={styles.kpiTile}>
          <p className={`${styles.kpiValue} ${presentation.activeCount > 0 ? styles.kpiAccent : ''}`}>
            {presentation.countsAvailable ? presentation.activeCount.toLocaleString('en-US') : '—'}
          </p>
          <p className={styles.kpiLabel}>Assignments in progress</p>
        </div>
        <button
          type="button"
          className={`${styles.kpiTile} ${styles.kpiButton}`}
          onClick={onOpenNeedsYou}
        >
          <p className={`${styles.kpiValue} ${presentation.attentionCount > 0 ? styles.kpiAccent : ''}`}>
            {presentation.countsAvailable ? presentation.attentionCount.toLocaleString('en-US') : '—'}
          </p>
          <p className={styles.kpiLabel}>
            {presentation.attentionCount > 0 ? 'Items needing review →' : 'Items needing review'}
          </p>
        </button>
        <div className={styles.kpiTile}>
          <p className={styles.kpiValue}>0</p>
          <p className={styles.kpiLabel}>Phone sessions charged per brief</p>
        </div>
      </div>

      {!canAssign && onCheckout && (
        <div className={styles.paywall} role="region" aria-label="Unlock Stakeout Office">
          <div className={styles.paywallCopy}>
            <p className={styles.eyebrow}>
              <LockKeyhole size={13} /> UNLOCK ALL SEVEN SPECIALIST DESKS
            </p>
            <h2>
              Put seven dedicated specialists to work on your saved scans and listings.
            </h2>
            <p>
              Run unlimited verified visibility briefs, GBP audits &amp; draft approvals, GA4/GSC performance reports, AI citation strategies, and automated future scan reviews — with{' '}
              <strong>0 extra phone sessions</strong>. Included free on{' '}
              <strong>Agency Max (\$497/mo)</strong>, or add it to any account today.
            </p>
            <ul className={styles.paywallBullets}>
              <li><Check size={15} /> All 7 desks unlocked immediately on checkout</li>
              <li><Check size={15} /> Zero phone sessions or token fees for deterministic briefs</li>
              <li><Check size={15} /> Cancel anytime — saved briefs and receipts stay yours</li>
            </ul>
          </div>

          <div className={styles.paywallAction}>
            <div className={styles.intervalSwitch} role="group" aria-label="Office billing interval">
              <button
                type="button"
                aria-pressed={interval === 'month'}
                onClick={() => setInterval('month')}
              >
                Monthly
              </button>
              <button
                type="button"
                aria-pressed={interval === 'year'}
                onClick={() => setInterval('year')}
              >
                Yearly · 2 mo free
              </button>
            </div>
            <div className={styles.paywallPrice}>
              <strong>{interval === 'year' ? usd(yearlyCents) : usd(monthlyCents)}</strong>
              <span>{interval === 'year' ? `/ year (${usd(yearlyMonthly)}/mo)` : '/ month · per account'}</span>
            </div>
            {checkoutError && (
              <p className={styles.paywallError} role="alert">
                <TriangleAlert size={14} /> {checkoutError}
              </p>
            )}
            <button
              type="button"
              className={styles.unlockButton}
              disabled={checkoutBusy}
              onClick={() => onCheckout(interval)}
            >
              {checkoutBusy ? <Loader2 size={16} className={styles.spin} /> : <ArrowRight size={16} />}
              {checkoutBusy
                ? 'Opening Stripe Checkout…'
                : `Unlock Stakeout Office · ${interval === 'year' ? usd(yearlyCents) + '/yr' : usd(monthlyCents) + '/mo'}`}
            </button>
            <a href="/pricing#plans" className={styles.paywallAlt}>
              Or upgrade to Agency Max (Office included free) →
            </a>
          </div>
        </div>
      )}

      <div className={styles.commandGrid}>
        <div className={styles.deskColumn}>
          <div className={styles.columnHeader}>
            <div>
              <p className={styles.eyebrow}>STEP 01 // SELECT A SPECIALIST DESK</p>
              <h2 className={styles.columnTitle}>Seven Intelligence Desks</h2>
            </div>
            <span className={styles.columnMeta}>
              {presentation.readyCount} saved across team
            </span>
          </div>

          <div className={styles.deskList} role="list" aria-label="Specialist desks">
            {ROLES.map((role) => {
              const Icon = role.icon;
              const deskPres = deskPresentations[role.id];
              const badge = officeDeskLabelStatus(deskPres);
              const selected = assignmentRole === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  role="listitem"
                  className={`${styles.deskRow} ${selected ? styles.deskRowActive : ''}`}
                  aria-pressed={selected}
                  onClick={() => onRoleOpen(role.id)}
                >
                  <span className={styles.deskNum}>{role.number}</span>
                  <span className={styles.deskIcon} aria-hidden="true">
                    <Icon size={17} />
                  </span>
                  <span className={styles.deskInfo}>
                    <strong>{role.name}</strong>
                    <small>{role.copy}</small>
                  </span>
                  <span className={styles.deskRight}>
                    <span className={styles.deskBadge} data-tone={toneOfState(deskPres.analystState)}>
                      <span className={styles.dot} />
                      {badge.label}
                    </span>
                    {badge.count && <span className={styles.deskCount}>{badge.count}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          <div className={styles.deskSummaryBar}>
            <div>
              <span className={styles.eyebrow}>
                DESK {activeDesk.number} // {activeDesk.shortName.toUpperCase()}
              </span>
              <p>{activeDeskPres.analystDescription}</p>
            </div>
            {activeDeskPres.readyCount > 0 && (
              <button
                type="button"
                className={styles.summaryAction}
                onClick={() => onOpenWork(activeDeskPres.currentOrderId ?? undefined, activeDesk.id)}
              >
                Open saved {activeDesk.shortName} work <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>

        <div className={styles.assignColumn}>{assignmentPanel}</div>
      </div>
    </section>
  );
}
