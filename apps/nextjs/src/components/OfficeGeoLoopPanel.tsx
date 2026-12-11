'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Cpu,
  Gauge,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Timer,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import styles from './OfficeGeoLoopPanel.module.css';

type GeoOverview = {
  configured: boolean;
  cf_ai_configured?: boolean;
  active_locks: {
    context_id: string;
    target_url: string;
    target_query: string;
    vertical_slug: string;
    intent_class: string;
    arm_key?: string | null;
    locked_until: string;
    bge_m3_maxsim_pre?: number | null;
    bge_m3_maxsim_post?: number | null;
    bge_reranker_pre?: number | null;
    bge_reranker_post?: number | null;
  }[];
  recent_evals: {
    eval_id: string;
    arm_key: string;
    target_query: string;
    bge_m3_maxsim_pre?: number | null;
    bge_m3_maxsim_post?: number | null;
    bge_reranker_pre?: number | null;
    bge_reranker_post?: number | null;
    safety_veto: boolean;
    veto_reason?: string | null;
    passed_gate: boolean;
    evaluated_at: string;
  }[];
  recent_rewards: {
    reward_id: string;
    arm_key: string;
    target_query: string;
    did_aio_cite_lift?: number | null;
    organic_guardrail_breach: boolean;
    composite_reward?: number | null;
    finalized_at: string;
  }[];
  bandit_arms: {
    vertical_slug: string;
    intent_class: string;
    arm_key: string;
    observation_count: number;
    mean_empirical_rew: number;
    safety_breach_rate: number;
  }[];
  strategy_memory: {
    vertical_slug: string;
    intent_class: string;
    arm_key: string;
    edit_type: string;
    target_span: string;
    op_pattern: string;
    win_count: number;
    attempt_count: number;
    avg_composite_reward: number;
    avg_did_cite_lift: number;
  }[];
  arms_library: {
    arm_key: string;
    level: number;
    name: string;
    target_surface?: string | null;
  }[];
};

type EeatrReport = {
  experience: number;
  expertise: number;
  authoritativeness: number;
  trustworthiness: number;
  readability: number;
  overall_score: number;
  word_count: number;
  signals: Record<string, { name: string; score: number; max_score: number; explanation: string }[]>;
  suggestions: string[];
};

type DryRunEval = {
  arm_key: string;
  pre_maxsim: number;
  post_maxsim: number;
  maxsim_delta: number;
  pre_reranker: number;
  post_reranker: number;
  reranker_delta: number;
  eeatr_delta: number;
  eeatr_pre?: EeatrReport;
  eeatr_post?: EeatrReport;
  eeatr_deltas?: Record<string, number>;
  pre_word_count?: number;
  post_word_count?: number;
  truncation_ratio?: number;
  agent_prior?: number;
  passed_gate: boolean;
  safety_veto: boolean;
  veto_reason: string | null;
};

type LighthouseResponse = {
  query: string;
  comparison_table: {
    label: string;
    is_target: boolean;
    geo_cite_rate?: number | null;
    experience: number;
    expertise: number;
    authoritativeness: number;
    trustworthiness: number;
    readability: number;
    overall_score: number;
    word_count: number;
  }[];
  target_report: EeatrReport;
  rival_gaps: { dimension: string; target: number; top_rival: number; gap: number }[];
  deficit_priors: { arm_key: string; agent_prior: number }[];
};

type EvalResponse = {
  dry_run?: boolean;
  blocked_by_lock?: boolean;
  error?: string;
  locked_until?: string;
  context_id?: string;
  chosen_arm: string | null;
  score: number | null;
  passed: string[];
  vetoed: string[];
  veto_reasons?: Record<string, string>;
  evaluations?: DryRunEval[];
  cf_ai_configured?: boolean;
};

const DEFAULT_ARMS = [
  { arm_key: 'l2_proof_of_presence', level: 2, name: 'L2 · Local proof-of-presence' },
  { arm_key: 'l2_direct_answer_blocks', level: 2, name: 'L2 · Direct-answer blocks' },
  { arm_key: 'l2_stats_quote_inject', level: 2, name: 'L2 · Stats + quotes injection' },
  { arm_key: 'l2_comparison_matrix', level: 2, name: 'L2 · Comparison matrix' },
  { arm_key: 'l1_gbp_service_sync', level: 1, name: 'L1 · GBP service descriptions + Q&A' },
  { arm_key: 'l1_review_resp_seed', level: 1, name: 'L1 · GBP review responses' },
  { arm_key: 'l1_local_schema_price', level: 1, name: 'L1 · Local schema + pricing blocks' },
];

const fmtNum = (n: number | null | undefined, signed = false) => {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  return `${signed && v > 0 ? '+' : ''}${v.toFixed(4)}`;
};

const daysRemaining = (iso: string) => {
  const diff = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diff)) return '—';
  if (diff <= 0) return 'Window closed · due';
  const days = Math.ceil(diff / 86_400_000);
  return `${days}d remaining`;
};

export default function OfficeGeoLoopPanel({
  canAnalyze,
  defaultQuery,
}: {
  canAnalyze: boolean;
  defaultQuery?: string;
}) {
  const [tab, setTab] = useState<'fast' | 'lighthouse' | 'locks' | 'bandit'>('fast');
  const [overview, setOverview] = useState<GeoOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Fast Loop form state
  const [targetUrl, setTargetUrl] = useState('');
  const [targetQuery, setTargetQuery] = useState(defaultQuery || '');
  const [vertical, setVertical] = useState('plumbing');
  const [intent, setIntent] = useState('emergency_service');
  const [armKey, setArmKey] = useState('l2_proof_of_presence');
  const [preText, setPreText] = useState('');
  const [postText, setPostText] = useState('');
  const [napPreserved, setNapPreserved] = useState(true);
  const [schemaPreserved, setSchemaPreserved] = useState(true);
  const [unverifiedClaims, setUnverifiedClaims] = useState(0);
  const [running, setRunning] = useState(false);
  const [evalError, setEvalError] = useState('');
  const [lastResult, setLastResult] = useState<EvalResponse | null>(null);

  // GEO Lighthouse Rival Compare state (0-token 5x20 EEAT-R)
  const [rivalLabel, setRivalLabel] = useState('Top Local Rival (#1 in 5G scan)');
  const [rivalText, setRivalText] = useState('');
  const [targetGeoPct, setTargetGeoPct] = useState('28');
  const [rivalGeoPct, setRivalGeoPct] = useState('72');
  const [lhLoading, setLhLoading] = useState(false);
  const [lhError, setLhError] = useState('');
  const [lhData, setLhData] = useState<LighthouseResponse | null>(null);
  const [lhDim, setLhDim] = useState<'experience' | 'expertise' | 'authoritativeness' | 'trustworthiness' | 'readability'>('trustworthiness');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/office/geo', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'GEO Control Loop unavailable.');
      setOverview(data as GeoOverview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GEO Control Loop unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (defaultQuery && !targetQuery) {
      setTargetQuery(defaultQuery);
    }
  }, [defaultQuery, targetQuery]);

  async function runEvaluate(dryRun: boolean) {
    if (!canAnalyze || running) return;
    if (!targetUrl.trim() || !targetQuery.trim() || !preText.trim() || !postText.trim()) {
      setEvalError('Enter target URL, target query, current text, and candidate rewrite first.');
      return;
    }
    setRunning(true);
    setEvalError('');
    try {
      const res = await fetch('/api/office/geo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'evaluate',
          target_url: targetUrl.trim(),
          target_query: targetQuery.trim(),
          vertical_slug: vertical,
          intent_class: intent,
          pre_text: preText,
          dry_run: dryRun,
          candidate_rewrites: [
            {
              arm_key: armKey,
              post_text: postText,
              nap_preserved: napPreserved,
              schema_preserved: schemaPreserved,
              unverified_claim_count: unverifiedClaims,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Fast Loop evaluation failed.');
      setLastResult(data as EvalResponse);
      if (!dryRun) void loadOverview();
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Fast Loop evaluation failed.');
    } finally {
      setRunning(false);
    }
  }

  async function runLighthouse() {
    if (!canAnalyze || lhLoading) return;
    if (!targetQuery.trim() || !preText.trim()) {
      setLhError('Enter a target local query and your current live page copy first.');
      return;
    }
    setLhLoading(true);
    setLhError('');
    try {
      const tRate = Number(targetGeoPct);
      const rRate = Number(rivalGeoPct);
      const res = await fetch('/api/office/geo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'lighthouse',
          query: targetQuery.trim(),
          target_label: targetUrl.trim() || 'Client Target Page',
          target_text: preText,
          target_geo_rate: Number.isFinite(tRate) ? tRate / 100 : null,
          competitors: rivalText.trim()
            ? [
                {
                  label: rivalLabel.trim() || 'Local Rival #1',
                  text: rivalText.trim(),
                  geo_cite_rate: Number.isFinite(rRate) ? rRate / 100 : null,
                },
              ]
            : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'GEO Lighthouse check failed.');
      setLhData(data as LighthouseResponse);
    } catch (err) {
      setLhError(err instanceof Error ? err.message : 'GEO Lighthouse check failed.');
    } finally {
      setLhLoading(false);
    }
  }

  const arms = overview?.arms_library?.length
    ? overview.arms_library.map((a) => ({ arm_key: a.arm_key, level: a.level, name: `L${a.level} · ${a.name}` }))
    : DEFAULT_ARMS;

  return (
    <section id="office-geo-loop" className={styles.panel} aria-labelledby="geo-control-loop-title">
      <div className={styles.header}>
        <div>
          <span className={styles.eyebrow}>
            <Cpu size={13} /> PROPRIETARY GEO INFRASTRUCTURE // FAST + 14-DAY SLOW LOOP
          </span>
          <h2 id="geo-control-loop-title">ColBERT Pre-Deploy Gate &amp; Multi-Armed Bandit</h2>
        </div>
        <div className={styles.headerRight}>
          <span className={styles.statusPill} data-tone={overview?.configured ? 'good' : 'neutral'}>
            {loading ? 'Checking…' : overview?.configured ? 'Railway API live' : 'Connecting service'}
          </span>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => void loadOverview()}
            disabled={loading}
            aria-label="Refresh GEO Control Loop"
          >
            <RefreshCw size={14} className={loading ? styles.spin : undefined} />
          </button>
        </div>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="GEO Control Loop views">
        <button type="button" role="tab" aria-selected={tab === 'fast'} onClick={() => setTab('fast')}>
          <Zap size={14} /> Fast Loop Scorer
        </button>
        <button type="button" role="tab" aria-selected={tab === 'lighthouse'} onClick={() => setTab('lighthouse')}>
          <Gauge size={14} /> GEO Lighthouse &amp; Rivals
        </button>
        <button type="button" role="tab" aria-selected={tab === 'locks'} onClick={() => setTab('locks')}>
          <Timer size={14} /> 14-Day Locks ({overview?.active_locks?.length ?? 0})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'bandit'} onClick={() => setTab('bandit')}>
          <Cpu size={14} /> Bandit &amp; Memory ({overview?.bandit_arms?.length ?? 0})
        </button>
      </div>

      {error && (
        <div className={styles.alert} role="alert">
          <TriangleAlert size={15} />
          <span>{error}</span>
        </div>
      )}

      {tab === 'fast' && (
        <div className={styles.body}>
          <p className={styles.intro}>
            Stress-test any page or GBP rewrite against your target local query using chunked late-interaction <strong>MaxSim (BGE-M3)</strong>, cross-encoder <strong>BGE Reranker</strong>, and hard Fidelity / NAP / Schema kill-gates before shipping.
          </p>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              <span>Target URL</span>
              <input
                type="url"
                placeholder="https://clientdomain.com/emergency-plumber-lakeland"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Target local query</span>
              <input
                type="text"
                placeholder="emergency plumber lakeland fl"
                value={targetQuery}
                onChange={(e) => setTargetQuery(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Vertical</span>
              <select value={vertical} onChange={(e) => setVertical(e.target.value)}>
                <option value="plumbing">Plumbing</option>
                <option value="hvac">HVAC</option>
                <option value="personal_injury">Personal Injury</option>
                <option value="roofing">Roofing</option>
                <option value="dental">Dental</option>
                <option value="general_local">General Local</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>Search intent</span>
              <select value={intent} onChange={(e) => setIntent(e.target.value)}>
                <option value="emergency_service">Emergency service</option>
                <option value="city_hub">City service hub</option>
                <option value="cost_estimate">Cost / pricing query</option>
                <option value="comparison">Repair vs. replace / comparison</option>
              </select>
            </label>
            <label className={`${styles.field} ${styles.fullSpan}`}>
              <span>Single intervention arm (1 arm per 14-day window)</span>
              <select value={armKey} onChange={(e) => setArmKey(e.target.value)}>
                {arms.map((a) => (
                  <option key={a.arm_key} value={a.arm_key}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>Current live copy (pre-edit)</span>
              <textarea
                rows={4}
                placeholder="Paste the existing section or GBP description…"
                value={preText}
                onChange={(e) => setPreText(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Candidate rewrite (post-edit)</span>
              <textarea
                rows={4}
                placeholder="Paste the proposed single-arm rewrite…"
                value={postText}
                onChange={(e) => setPostText(e.target.value)}
              />
            </label>
          </div>

          <div className={styles.checksRow}>
            <label className={styles.check}>
              <input type="checkbox" checked={napPreserved} onChange={(e) => setNapPreserved(e.target.checked)} />
              <span>NAP consistency preserved</span>
            </label>
            <label className={styles.check}>
              <input type="checkbox" checked={schemaPreserved} onChange={(e) => setSchemaPreserved(e.target.checked)} />
              <span>Existing JSON-LD schema preserved</span>
            </label>
            <label className={styles.inlineNum}>
              <span>Unverified claims:</span>
              <input
                type="number"
                min={0}
                max={20}
                value={unverifiedClaims}
                onChange={(e) => setUnverifiedClaims(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>

          {evalError && (
            <div className={styles.alert} role="alert">
              <TriangleAlert size={15} />
              <span>{evalError}</span>
            </div>
          )}

          <div className={styles.actionRow}>
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={!canAnalyze || running || !overview?.configured}
              onClick={() => void runEvaluate(true)}
            >
              {running ? <Loader2 size={15} className={styles.spin} /> : <Zap size={15} />}
              {!canAnalyze ? 'Unlock Office to run scorer' : 'Run ColBERT + Reranker Gate (Dry Run)'}
            </button>
            <button
              type="button"
              className={styles.btnQuiet}
              disabled={!canAnalyze || running || !overview?.configured}
              onClick={() => void runEvaluate(false)}
            >
              <LockKeyhole size={14} /> Score &amp; Lock 14-Day Intervention
            </button>
          </div>

          {lastResult && (
            <div className={styles.resultBox}>
              {lastResult.blocked_by_lock ? (
                <div className={styles.alert}>
                  <LockKeyhole size={15} />
                  <span>{lastResult.error || 'This URL already has an active 14-day attribution lock.'}</span>
                </div>
              ) : (
                <>
                  <div className={styles.resultHead}>
                    <span className={styles.eyebrow}>
                      {lastResult.dry_run ? 'FAST LOOP RESULT // DRY RUN (NO LOCK)' : 'LOCKED FOR 14-DAY SLOW LOOP'}
                    </span>
                    <span
                      className={styles.statusPill}
                      data-tone={lastResult.chosen_arm ? 'good' : 'bad'}
                    >
                      {lastResult.chosen_arm ? `PASSED · ${lastResult.chosen_arm}` : 'HARD VETOED'}
                    </span>
                  </div>
                  {lastResult.evaluations?.map((ev) => (
                    <div key={ev.arm_key}>
                      <div className={styles.evalMetrics}>
                        <div>
                          <span>Chunked MaxSim (BGE-M3)</span>
                          <strong>{fmtNum(ev.pre_maxsim)} → {fmtNum(ev.post_maxsim)}</strong>
                          <small data-pos={ev.maxsim_delta >= 0}>{fmtNum(ev.maxsim_delta, true)}</small>
                        </div>
                        <div>
                          <span>BGE Reranker</span>
                          <strong>{fmtNum(ev.pre_reranker)} → {fmtNum(ev.post_reranker)}</strong>
                          <small data-pos={ev.reranker_delta >= -0.04}>{fmtNum(ev.reranker_delta, true)}</small>
                        </div>
                        <div>
                          <span>Dual-UCB (Deficit Prior {ev.agent_prior !== undefined ? ev.agent_prior.toFixed(2) : '—'})</span>
                          <strong>{fmtNum(lastResult.score)}</strong>
                          <small data-pos={ev.passed_gate}>{ev.passed_gate ? 'Cleared all kill-gates' : `Veto: ${ev.veto_reason}`}</small>
                        </div>
                      </div>
                      {ev.eeatr_pre && ev.eeatr_post && (
                        <div className={styles.eeatrStrip}>
                          <div className={styles.eeatrHead}>
                            <span>5×20 EEAT-R DIFF (0 TOKENS) · {ev.eeatr_pre.overall_score.toFixed(1)} → {ev.eeatr_post.overall_score.toFixed(1)} / 100</span>
                            <small>
                              Words: {ev.pre_word_count ?? ev.eeatr_pre.word_count} → {ev.post_word_count ?? ev.eeatr_post.word_count}
                              {typeof ev.truncation_ratio === 'number' && ev.truncation_ratio > 0 ? ` (-${Math.round(ev.truncation_ratio * 100)}%)` : ' (preserved)'}
                            </small>
                          </div>
                          <div className={styles.eeatrGrid}>
                            {(['experience', 'expertise', 'authoritativeness', 'trustworthiness', 'readability'] as const).map((dim) => {
                              const before = ev.eeatr_pre![dim];
                              const after = ev.eeatr_post![dim];
                              const d = after - before;
                              return (
                                <div key={dim} className={styles.eeatrCell}>
                                  <span>{dim}</span>
                                  <strong>{before.toFixed(1)} → {after.toFixed(1)}</strong>
                                  <small data-pos={d >= 0}>{d >= 0 ? `+${d.toFixed(1)}` : d.toFixed(1)}</small>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {preText.trim() && postText.trim() && (
                    <div className={styles.diffGrid}>
                      <div className={styles.diffBefore}>
                        <span>BEFORE // CURRENT LIVE COPY</span>
                        <p>{preText}</p>
                      </div>
                      <div className={styles.diffAfter}>
                        <span>AFTER // PROPOSED SINGLE-ARM REWRITE</span>
                        <p>{postText}</p>
                      </div>
                    </div>
                  )}
                  {!lastResult.evaluations && (
                    <p className={styles.helper}>
                      {lastResult.chosen_arm
                        ? `Locked context ${lastResult.context_id} for 14 days on arm ${lastResult.chosen_arm} (Dual-UCB score ${fmtNum(lastResult.score)}).`
                        : `Vetoed: ${Object.values(lastResult.veto_reasons ?? {}).join(', ') || 'Failed safety gate'}`}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'lighthouse' && (
        <div className={styles.body}>
          <p className={styles.intro}>
            Run a deterministic <strong>0-token 5×20 EEAT-R (&ldquo;GEO Lighthouse&rdquo;)</strong> audit comparing your live page against a top local rival from your 5G scan, and compute per-page <strong>deficit-driven offline bandit priors</strong>.
          </p>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              <span>Target local query</span>
              <input
                type="text"
                placeholder="emergency plumber lakeland fl"
                value={targetQuery}
                onChange={(e) => setTargetQuery(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Rival label</span>
              <input
                type="text"
                placeholder="Top Local Rival (#1 in 5G scan)"
                value={rivalLabel}
                onChange={(e) => setRivalLabel(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Client 5G AI Citation Rate (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={targetGeoPct}
                onChange={(e) => setTargetGeoPct(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Rival 5G AI Citation Rate (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={rivalGeoPct}
                onChange={(e) => setRivalGeoPct(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Client target page copy</span>
              <textarea
                rows={4}
                placeholder="Paste your client's live page copy…"
                value={preText}
                onChange={(e) => setPreText(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Local rival page copy (optional)</span>
              <textarea
                rows={4}
                placeholder="Paste the top-cited rival's page copy to compare EEAT-R gaps…"
                value={rivalText}
                onChange={(e) => setRivalText(e.target.value)}
              />
            </label>
          </div>

          {lhError && (
            <div className={styles.alert} role="alert">
              <TriangleAlert size={15} />
              <span>{lhError}</span>
            </div>
          )}

          <div className={styles.actionRow}>
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={!canAnalyze || lhLoading || !overview?.configured}
              onClick={() => void runLighthouse()}
            >
              {lhLoading ? <Loader2 size={15} className={styles.spin} /> : <Gauge size={15} />}
              Run 5×20 GEO Lighthouse Audit (0 tokens)
            </button>
          </div>

          {lhData && (
            <div className={styles.resultBox}>
              <div className={styles.subSection}>
                <h3>Client vs. Local Rival EEAT-R &amp; 5G GEO Comparison</h3>
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>Page</th>
                        <th>Exp</th>
                        <th>Expt</th>
                        <th>Auth</th>
                        <th>Trust</th>
                        <th>Read</th>
                        <th>Total</th>
                        <th>5G GEO</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lhData.comparison_table.map((row) => (
                        <tr key={row.label}>
                          <td>
                            <strong>{row.label}</strong>
                            {row.is_target && <small className={styles.urlSmall}>Target · {row.word_count} words</small>}
                          </td>
                          <td className={styles.mono}>{row.experience.toFixed(1)}</td>
                          <td className={styles.mono}>{row.expertise.toFixed(1)}</td>
                          <td className={styles.mono}>{row.authoritativeness.toFixed(1)}</td>
                          <td className={styles.mono}>{row.trustworthiness.toFixed(1)}</td>
                          <td className={styles.mono}>{row.readability.toFixed(1)}</td>
                          <td className={styles.accentMono}>{row.overall_score.toFixed(1)}</td>
                          <td className={styles.mono}>
                            {row.geo_cite_rate !== null && row.geo_cite_rate !== undefined
                              ? `${Math.round(row.geo_cite_rate * 100)}%`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={styles.subSection}>
                <h3>Signal Breakdown (Target Page)</h3>
                <div className={styles.dimTabs}>
                  {(['experience', 'expertise', 'authoritativeness', 'trustworthiness', 'readability'] as const).map((dim) => (
                    <button
                      key={dim}
                      type="button"
                      aria-pressed={lhDim === dim}
                      onClick={() => setLhDim(dim)}
                    >
                      {dim} ({lhData.target_report[dim].toFixed(1)}/20)
                    </button>
                  ))}
                </div>
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>Signal</th>
                        <th>Score</th>
                        <th>Diagnostic</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(lhData.target_report.signals[lhDim] ?? []).map((sig) => (
                        <tr key={sig.name}>
                          <td><strong>{sig.name}</strong></td>
                          <td className={styles.accentMono}>{sig.score.toFixed(1)}/{sig.max_score.toFixed(0)}</td>
                          <td>{sig.explanation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={styles.subSection}>
                <h3>Top Deficit-Driven Offline Bandit Priors (μ̂<sub>agt</sub>)</h3>
                <div className={styles.priorChips}>
                  {lhData.deficit_priors.slice(0, 5).map((p) => (
                    <button
                      key={p.arm_key}
                      type="button"
                      className={styles.priorChip}
                      onClick={() => {
                        setArmKey(p.arm_key);
                        setTab('fast');
                      }}
                    >
                      <span>{p.arm_key}</span>
                      <strong>prior {p.agent_prior.toFixed(2)}</strong>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'locks' && (
        <div className={styles.body}>
          <div className={styles.subSection}>
            <h3>Active 14-Day Attribution Locks</h3>
            {!overview?.active_locks?.length ? (
              <p className={styles.empty}>No active 14-day locks yet. Run a live intervention to lock a URL or GBP listing for clean DiD attribution.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Target query / URL</th>
                      <th>Arm</th>
                      <th>Vertical</th>
                      <th>Window</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.active_locks.map((lock) => (
                      <tr key={lock.context_id}>
                        <td>
                          <strong>{lock.target_query}</strong>
                          <small className={styles.urlSmall}>{lock.target_url}</small>
                        </td>
                        <td className={styles.mono}>{lock.arm_key || '—'}</td>
                        <td className={styles.mono}>{lock.vertical_slug}/{lock.intent_class}</td>
                        <td className={styles.accentMono}>{daysRemaining(lock.locked_until)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className={styles.subSection}>
            <h3>Completed 14-Day Slow Loop DiD Rewards</h3>
            {!overview?.recent_rewards?.length ? (
              <p className={styles.empty}>Completed 14-day real-phone DiD outcomes will appear here automatically once a lock window closes.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Query</th>
                      <th>Arm</th>
                      <th>DiD Cite Lift</th>
                      <th>Composite</th>
                      <th>Guardrail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.recent_rewards.map((r) => (
                      <tr key={r.reward_id}>
                        <td>{r.target_query}</td>
                        <td className={styles.mono}>{r.arm_key}</td>
                        <td className={styles.mono}>{fmtNum(r.did_aio_cite_lift, true)}</td>
                        <td className={styles.accentMono}>{fmtNum(r.composite_reward, true)}</td>
                        <td>
                          <span className={styles.statusPill} data-tone={r.organic_guardrail_breach ? 'bad' : 'good'}>
                            {r.organic_guardrail_breach ? 'BREACH (>2 spots)' : 'Safe'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'bandit' && (
        <div className={styles.body}>
          <div className={styles.subSection}>
            <h3>Contextual Multi-Armed Bandit Policy State (Dual-UCB)</h3>
            {!overview?.bandit_arms?.length ? (
              <p className={styles.empty}>No finalized 14-day observations yet. Cold-start priors are active for all L1/L2/L3 arms.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Vertical / Intent</th>
                      <th>Arm</th>
                      <th>Pulls (n)</th>
                      <th>Mean DiD Reward</th>
                      <th>Breach Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.bandit_arms.map((b) => (
                      <tr key={`${b.vertical_slug}:${b.intent_class}:${b.arm_key}`}>
                        <td className={styles.mono}>{b.vertical_slug}/{b.intent_class}</td>
                        <td className={styles.mono}>{b.arm_key}</td>
                        <td className={styles.mono}>{b.observation_count}</td>
                        <td className={styles.accentMono}>{fmtNum(b.mean_empirical_rew, true)}</td>
                        <td className={styles.mono}>{(Number(b.safety_breach_rate) * 100).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className={styles.subSection}>
            <h3>Promoted Hierarchical Strategy Memory (Verified 5G Wins Only)</h3>
            {!overview?.strategy_memory?.length ? (
              <p className={styles.empty}>Winning atomic edit patterns are promoted here automatically once a 14-day window closes with positive DiD lift and zero guardrail breaches.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Arm / Span</th>
                      <th>Reusable Edit Pattern</th>
                      <th>Wins</th>
                      <th>Avg DiD Lift</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.strategy_memory.map((m, idx) => (
                      <tr key={`${m.arm_key}:${m.op_pattern}:${idx}`}>
                        <td className={styles.mono}>{m.arm_key} · {m.target_span}</td>
                        <td>{m.op_pattern}</td>
                        <td className={styles.mono}>{m.win_count}/{m.attempt_count}</td>
                        <td className={styles.accentMono}>{fmtNum(m.avg_did_cite_lift, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <p className={styles.footNote}>
            <ShieldCheck size={14} /> Single-arm 14-day isolation + hard organic guardrail (&gt;2-spot drop penalty) enforced in code on Railway.
          </p>
        </div>
      )}
    </section>
  );
}
