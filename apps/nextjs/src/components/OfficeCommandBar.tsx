'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cpu,
  Loader2,
  Send,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { OfficeWorkOrder } from '@stakeout/core/officeTypes';
import { officeSpecialistLabel, type OfficeRole } from '@stakeout/core/officeSpecialistTypes';
import styles from './OfficeCommandBar.module.css';

type LogEntry = {
  id: string;
  role: 'system' | 'agent' | 'user' | 'geo';
  text: string;
  ts: string;
  action?: { label: string; run: () => void };
};

export type OfficeCommandBarProps = {
  selectedClient: string;
  activeOrder: OfficeWorkOrder | null;
  attentionCount: number;
  workerOnline: boolean;
  canAnalyze: boolean;
  selectedScanKeyword?: string;
  selectedScanBusiness?: string;
  onOpenRole: (role: OfficeRole) => void;
  onOpenNeedsYou: () => void;
  onOpenWork: (orderId?: string) => void;
  onOpenGeoLoop: () => void;
  onRefresh: () => void;
};

const nowTs = () =>
  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const ROLE_MATCHERS: { role: OfficeRole; test: RegExp; hint: string }[] = [
  { role: 'visibility', test: /\b(visibility|scan|grid|check visibility|5g)\b/i, hint: 'Visibility Analyst' },
  { role: 'gbp', test: /\b(gbp|google business|review|post|listing|q&a)\b/i, hint: 'GBP Specialist' },
  { role: 'ai-visibility', test: /\b(ai visibility|ai overview|aio|ai mode|citation|citations)\b/i, hint: 'AI Visibility Strategist' },
  { role: 'reporting', test: /\b(report|scorecard|pdf|client summary|exec)\b/i, hint: 'Reporting Specialist' },
  { role: 'maps-onebox', test: /\b(map|maps|onebox|local pack|spatial)\b/i, hint: 'Map & OneBox Specialist' },
  { role: 'conversion', test: /\b(conversion|ga4|cro|landing page|lead|call rate)\b/i, hint: 'Conversion Optimization' },
  { role: 'data-science', test: /\b(data science|data scientist|did|variance|anomaly|attribution)\b/i, hint: 'Data Scientist' },
];

export default function OfficeCommandBar({
  selectedClient,
  activeOrder,
  attentionCount,
  workerOnline,
  canAnalyze,
  selectedScanKeyword,
  selectedScanBusiness,
  onOpenRole,
  onOpenNeedsYou,
  onOpenWork,
  onOpenGeoLoop,
  onRefresh,
}: OfficeCommandBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 'boot-1',
      role: 'system',
      text: 'Stakeout Office Operator Console connected · 7 Specialist Desks + Fast-Loop BGE-M3 Gate + 14-Day DiD Control Loop ready.',
      ts: nowTs(),
    },
  ]);

  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (expanded && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [logs, expanded]);

  function pushLog(role: LogEntry['role'], text: string, action?: LogEntry['action']) {
    setLogs((prev) => [
      ...prev.slice(-24),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role,
        text,
        ts: nowTs(),
        action,
      },
    ]);
  }

  async function fetchGeoStatus() {
    setBusy(true);
    try {
      const res = await fetch('/api/office/geo', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'GEO service unreachable.');
      if (!data.configured) {
        pushLog('geo', 'GEO Control Loop service is not configured in this environment.');
        return;
      }
      const locks = Array.isArray(data.active_locks) ? data.active_locks.length : 0;
      const arms = Array.isArray(data.arms_library) ? data.arms_library.length : 0;
      const evals = Array.isArray(data.recent_evals) ? data.recent_evals.length : 0;
      const rewards = Array.isArray(data.recent_rewards) ? data.recent_rewards.length : 0;
      const cfLabel = data.cf_ai_configured ? 'Cloudflare Workers AI LIVE' : 'Dev scoring fallback (add CF_API_TOKEN for live BGE-M3)';
      pushLog(
        'geo',
        `GEO Control Loop online (${cfLabel}) · ${locks} active 14d DiD lock(s) · ${arms} arms loaded · ${evals} recent Fast-Loop evals · ${rewards} finalized 14d rewards.`,
        { label: 'Open GEO Loop', run: onOpenGeoLoop },
      );
    } catch (err) {
      pushLog('system', err instanceof Error ? err.message : 'Could not query GEO Control Loop.');
    } finally {
      setBusy(false);
    }
  }

  async function fetchBanditPlan(vertical = 'plumbing', intent = 'emergency_service') {
    if (!canAnalyze) {
      pushLog('system', 'Unlock Stakeout Office to query live Dual-UCB / LinUCB arm recommendations.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/office/geo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'planning',
          vertical_slug: vertical,
          intent_class: intent,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Bandit planning failed.');
      const topArms: { arm_key: string; ucb_score?: number; prior_mean?: number }[] = Array.isArray(data.ranked_arms)
        ? data.ranked_arms.slice(0, 3)
        : [];
      const memoryCount = Array.isArray(data.strategy_memory) ? data.strategy_memory.length : 0;
      if (topArms.length) {
        const formatted = topArms
          .map((a, idx) => `#${idx + 1} ${a.arm_key} (UCB ${Number(a.ucb_score ?? a.prior_mean ?? 0).toFixed(3)})`)
          .join(' · ');
        pushLog(
          'geo',
          `Bandit priors for ${vertical} × ${intent}: ${formatted} · ${memoryCount} promoted strategy memory pattern(s).`,
          { label: 'Score Candidate', run: onOpenGeoLoop },
        );
      } else {
        pushLog(
          'geo',
          `Loaded cold-start priors for ${vertical} × ${intent} (${memoryCount} memory patterns). Run a Fast-Loop evaluation to lock an isolated 14-day arm.`,
          { label: 'Open Fast Loop', run: onOpenGeoLoop },
        );
      }
    } catch (err) {
      pushLog('system', err instanceof Error ? err.message : 'Could not load bandit plan.');
    } finally {
      setBusy(false);
    }
  }

  async function triggerFinalizeDue() {
    if (!canAnalyze) {
      pushLog('system', 'Unlock Stakeout Office to run the 14-day slow-loop sweep.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/office/geo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'finalize_due' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Slow-loop sweep failed.');
      const due = Number(data.due_count ?? 0);
      const finalized = Array.isArray(data.finalized) ? data.finalized.length : 0;
      pushLog('geo', `14-day Slow-Loop DiD sweep complete: ${due} due window(s), ${finalized} finalized.`);
    } catch (err) {
      pushLog('system', err instanceof Error ? err.message : 'Slow-loop sweep error.');
    } finally {
      setBusy(false);
    }
  }

  async function runCommand(rawText: string) {
    const raw = rawText.trim();
    if (!raw || busy) return;

    pushLog('user', raw);
    setExpanded(true);
    const cmd = raw.toLowerCase();

    if (cmd === 'help' || cmd === '/help' || cmd === '?') {
      pushLog(
        'system',
        'Commands: "geo status" · "recommend arm [vertical] [intent]" · "score rewrite" · "needs you" · "check visibility" · "audit gbp" · "ai visibility" · "reporting" · "finalize due" · "refresh".',
      );
      return;
    }

    if (cmd.includes('refresh') || cmd === 'reload') {
      onRefresh();
      await fetchGeoStatus();
      return;
    }

    if (cmd.includes('finalize') || cmd.includes('slow loop sweep')) {
      await triggerFinalizeDue();
      return;
    }

    if (cmd.includes('status') || cmd.includes('locks') || cmd.includes('geo status')) {
      await fetchGeoStatus();
      return;
    }

    if (cmd.includes('recommend') || cmd.includes('plan') || cmd.includes('bandit') || cmd.includes('best arm')) {
      const verticalMatch = cmd.match(/\b(plumbing|hvac|personal_injury|roofing|dental|general_local)\b/);
      const intentMatch = cmd.match(/\b(emergency_service|city_hub|cost_estimate|comparison)\b/);
      await fetchBanditPlan(verticalMatch?.[1] ?? 'plumbing', intentMatch?.[1] ?? 'emergency_service');
      return;
    }

    if (cmd.includes('score') || cmd.includes('diff') || cmd.includes('fast loop') || cmd.includes('colbert') || cmd.includes('rerank')) {
      onOpenGeoLoop();
      pushLog(
        'geo',
        `Opened ColBERT MaxSim + BGE Reranker Fast-Loop Scorer${selectedScanKeyword ? ` pre-aligned for “${selectedScanKeyword}”` : ''}. Paste or tweak your candidate copy to test before locking.`,
      );
      return;
    }

    if (cmd.includes('needs you') || cmd.includes('approval') || cmd.includes('approve') || cmd.includes('queue')) {
      onOpenNeedsYou();
      pushLog(
        'agent',
        attentionCount > 0
          ? `Jumped to Needs You — ${attentionCount} item(s) waiting for your explicit review. Nothing auto-publishes without your click.`
          : 'Needs You is clear (0 items waiting). All active briefs and receipts remain available in Saved Work.',
      );
      return;
    }

    const matchedRole = ROLE_MATCHERS.find((m) => m.test.test(cmd));
    if (matchedRole) {
      onOpenRole(matchedRole.role);
      const clientLabel = selectedClient || selectedScanBusiness || 'your active client scope';
      pushLog(
        'agent',
        `Routed to ${matchedRole.hint} for ${clientLabel}. Deterministic briefs charge 0 extra phone sessions and 0 metered platform tokens.`,
        { label: `Open ${officeSpecialistLabel(matchedRole.role)}`, run: () => onOpenRole(matchedRole.role) },
      );
      return;
    }

    // Grounded fallback directive referencing live workspace state
    const scopeLabel = selectedClient || selectedScanBusiness || 'all connected clients';
    const orderContext = activeOrder ? `Active brief: ${activeOrder.targetBusiness} (${activeOrder.status}). ` : '';
    pushLog(
      'agent',
      `Logged operator directive for ${scopeLabel}: “${raw}”. ${orderContext}Worker is ${workerOnline ? 'online' : 'reconnecting'}. Use quick actions below to dispatch a specialist desk or score a rewrite in the Fast Loop.`,
      activeOrder ? { label: 'Inspect Active Brief', run: () => onOpenWork(activeOrder.id) } : { label: 'Open Fast Loop', run: onOpenGeoLoop },
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    const text = input;
    setInput('');
    void runCommand(text);
  }

  const latest = logs[logs.length - 1];

  return (
    <div className={styles.dock} role="region" aria-label="Stakeout Office Operator Command Bar">
      <div className={styles.inner}>
        {expanded && (
          <div className={styles.console}>
            <div className={styles.consoleHead}>
              <span className={styles.consoleTitle}>
                <Terminal size={13} /> OPERATOR ↔ AGENT CONSOLE
                {selectedClient ? <small>· {selectedClient}</small> : null}
              </span>
              <button
                type="button"
                className={styles.collapseBtn}
                onClick={() => setExpanded(false)}
              >
                Collapse <ChevronDown size={13} />
              </button>
            </div>
            <div ref={feedRef} className={styles.feed}>
              {logs.map((entry) => (
                <div key={entry.id} className={styles.logRow} data-role={entry.role}>
                  <span className={styles.logTag}>
                    {entry.role === 'user' ? 'YOU' : entry.role === 'geo' ? 'GEO LOOP' : entry.role === 'agent' ? 'AGENT' : 'SYS'}
                  </span>
                  <span className={styles.logTs}>{entry.ts}</span>
                  <span className={styles.logText}>{entry.text}</span>
                  {entry.action && (
                    <button
                      type="button"
                      className={styles.logAction}
                      onClick={entry.action.run}
                    >
                      {entry.action.label} →
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className={styles.statusStrip}>
          <button
            type="button"
            className={styles.latestBtn}
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            <Terminal size={13} className={styles.termIcon} />
            <span className={styles.tsSmall}>[{latest?.ts}]</span>
            <span className={styles.latestText}>{latest?.text}</span>
            {expanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>

          <div className={styles.quickChips}>
            <button type="button" disabled={busy} onClick={() => void runCommand('check visibility')}>
              <Sparkles size={11} /> Check Visibility
            </button>
            <button type="button" disabled={busy} onClick={() => void runCommand('geo status')}>
              <Cpu size={11} /> GEO Status &amp; Locks
            </button>
            <button type="button" disabled={busy} onClick={() => void runCommand('recommend arm')}>
              Recommend Arm
            </button>
            <button type="button" disabled={busy} onClick={() => void runCommand('needs you')}>
              Needs You {attentionCount > 0 ? `(${attentionCount})` : ''}
            </button>
          </div>
        </div>

        <form className={styles.form} onSubmit={handleSubmit}>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Talk to your agents (e.g. "geo status", "recommend arm plumbing", "audit gbp", "score rewrite", "needs you")…'
            aria-label="Command Stakeout Office agents"
            disabled={busy}
          />
          <button type="submit" className={styles.sendBtn} disabled={busy || !input.trim()}>
            {busy ? <Loader2 size={14} className={styles.spin} /> : <Send size={14} />}
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
